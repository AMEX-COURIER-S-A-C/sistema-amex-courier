param(
    [switch]$RunNow
)

$ErrorActionPreference = "Stop"
$baseDir = Split-Path -Parent $PSScriptRoot
$envLocalPath = Join-Path $baseDir ".env.local"
$envValues = @{}

if (-not (Test-Path -LiteralPath $envLocalPath)) {
    throw "No se encontró .env.local."
}

foreach ($line in Get-Content -LiteralPath $envLocalPath) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
        $v = $matches[2].Trim()
        if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        $envValues[$matches[1]] = $v
    }
}

$vpsHost = if ($envValues.VPS_HOST) { $envValues.VPS_HOST } else { "2.25.89.222" }
$vpsUser = if ($envValues.VPS_USER) { $envValues.VPS_USER } else { "root" }
$vpsPort = if ($envValues.VPS_SSH_PORT) { [int]$envValues.VPS_SSH_PORT } else { 22 }
$vpsPassword = if ($envValues.VPS_ROOT_PASSWORD) { $envValues.VPS_ROOT_PASSWORD } else { $env:VPS_ROOT_PASSWORD }

$scriptPath = Join-Path $PSScriptRoot "vps-governance-nightly.py"
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
$deployId = [guid]::NewGuid().ToString("N")
$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("amex-gov-{0}" -f $deployId)
$localEnv = Join-Path $tempDir ".env"
$localService = Join-Path $tempDir "amex-governance.service"
$localTimer = Join-Path $tempDir "amex-governance.timer"
$askPass = Join-Path ([System.IO.Path]::GetTempPath()) ("amex-gov-askpass-{0}.cmd" -f $deployId)
$remoteStage = "/tmp/amex-gov-$deployId"

try {
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    Copy-Item -LiteralPath $scriptPath -Destination (Join-Path $tempDir "vps-governance-nightly.py") -Force

    $envLines = @(
        "SUPABASE_URL=$($envValues.SUPABASE_URL)",
        "SUPABASE_SERVICE_ROLE_KEY=$($envValues.SUPABASE_SERVICE_ROLE_KEY)",
        "CLOUDFLARE_R2_ACCOUNT_ID=$($envValues.CLOUDFLARE_R2_ACCOUNT_ID)",
        "CLOUDFLARE_R2_ACCESS_KEY_ID=$($envValues.CLOUDFLARE_R2_ACCESS_KEY_ID)",
        "CLOUDFLARE_R2_SECRET_ACCESS_KEY=$($envValues.CLOUDFLARE_R2_SECRET_ACCESS_KEY)",
        "CLOUDFLARE_R2_BUCKET_NAME=$($envValues.CLOUDFLARE_R2_BUCKET_NAME)",
        "CLOUDFLARE_R2_ROOT_FOLDER=$($envValues.CLOUDFLARE_R2_ROOT_FOLDER)",
        "BACKUP_RETENTION_DAYS=30",
        "AUDIT_HOT_DAYS=60"
    )
    [System.IO.File]::WriteAllText($localEnv, ($envLines -join "`n") + "`n", $utf8NoBom)

    $serviceUnit = @"
[Unit]
Description=AMEX Courier Nightly DB Backup & Cold Audit Archiver to R2
After=network-online.target

[Service]
Type=oneshot
User=root
WorkingDirectory=/opt/amex-governance
EnvironmentFile=/opt/amex-governance/.env
ExecStart=/usr/bin/python3 /opt/amex-governance/vps-governance-nightly.py
Nice=15
IOSchedulingClass=idle
MemoryMax=300M
"@
    [System.IO.File]::WriteAllText($localService, $serviceUnit.Replace("`r`n", "`n"), $utf8NoBom)

    $timerUnit = @"
[Unit]
Description=Run AMEX DB Backup & Audit Archive nightly at 03:15 AM America/Lima (08:15 UTC)

[Timer]
OnCalendar=*-*-* 08:15:00 UTC
Persistent=true
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
"@
    [System.IO.File]::WriteAllText($localTimer, $timerUnit.Replace("`r`n", "`n"), $utf8NoBom)

    "@echo off`r`npowershell.exe -NoProfile -NonInteractive -Command ""[Console]::Write(`$env:AMEC_SSH_ASKPASS_SECRET)""" | Set-Content -LiteralPath $askPass -Encoding ASCII
    $env:AMEC_SSH_ASKPASS_SECRET = $vpsPassword
    $env:SSH_ASKPASS = $askPass
    $env:SSH_ASKPASS_REQUIRE = "force"
    $env:DISPLAY = "1"

    $sshPath = (Get-Command ssh.exe -ErrorAction Stop).Source
    $scpPath = (Get-Command scp.exe -ErrorAction Stop).Source
    $sshOpts = @("-p", [string]$vpsPort, "-o", "StrictHostKeyChecking=accept-new", "-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no")
    $scpOpts = @("-P", [string]$vpsPort, "-o", "StrictHostKeyChecking=accept-new", "-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no", "-r")

    Write-Host "Desplegando Backup Nocturno + Archivador R2 en $vpsHost..."
    & $scpPath @scpOpts $tempDir ("{0}@{1}:{2}" -f $vpsUser, $vpsHost, $remoteStage)
    if ($LASTEXITCODE -ne 0) { throw "Falló SCP al VPS." }

    $runCmd = if ($RunNow) { "systemctl start amex-governance.service && journalctl -u amex-governance.service -n 20 --no-pager" } else { "systemctl list-timers amex-governance.timer --no-pager" }
    $remoteLines = @(
        "set -euo pipefail",
        "trap 'rm -rf $remoteStage' EXIT",
        "mkdir -p /opt/amex-governance",
        "cp $remoteStage/vps-governance-nightly.py /opt/amex-governance/vps-governance-nightly.py",
        "chmod 750 /opt/amex-governance/vps-governance-nightly.py",
        "cp $remoteStage/.env /opt/amex-governance/.env",
        "chmod 600 /opt/amex-governance/.env",
        "cp $remoteStage/amex-governance.service /etc/systemd/system/amex-governance.service",
        "cp $remoteStage/amex-governance.timer /etc/systemd/system/amex-governance.timer",
        "python3 -m py_compile /opt/amex-governance/vps-governance-nightly.py",
        "systemctl daemon-reload",
        "systemctl enable --now amex-governance.timer",
        $runCmd
    )
    $b64 = [Convert]::ToBase64String($utf8NoBom.GetBytes(($remoteLines -join "`n")))
    & $sshPath @sshOpts ("{0}@{1}" -f $vpsUser, $vpsHost) ("echo '{0}' | base64 -d | bash" -f $b64)
    if ($LASTEXITCODE -ne 0) { throw "Falló activación del timer de gobernanza en VPS." }
    Write-Host "Backup Nocturno + Archivador Frío R2 instalados y activos en el VPS."
} finally {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $askPass -Force -ErrorAction SilentlyContinue
    Remove-Item Env:AMEC_SSH_ASKPASS_SECRET -ErrorAction SilentlyContinue
}
