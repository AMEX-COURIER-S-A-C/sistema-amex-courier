param(
    [string]$VpsHost = "2.25.89.222"
)

$ErrorActionPreference = "Stop"
$baseDir = Split-Path -Parent $PSScriptRoot
$envLocalPath = Join-Path $baseDir ".env.local"
$workerFile = Join-Path $baseDir "worker\tib-mirror-daemon.mjs"

if (-not (Test-Path -LiteralPath $workerFile)) {
    throw "No se encontró $workerFile"
}

$config = @{}
if (Test-Path -LiteralPath $envLocalPath) {
    foreach ($line in Get-Content -LiteralPath $envLocalPath) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
            $value = $matches[2].Trim()
            if (($value.StartsWith('"') -and $value.EndsWith('"')) -or
                ($value.StartsWith("'") -and $value.EndsWith("'"))) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            $config[$matches[1]] = $value
        }
    }
}

$vpsHostFinal = if ($config.VPS_HOST) { $config.VPS_HOST } else { $VpsHost }
$vpsUser = if ($config.VPS_USER) { $config.VPS_USER } else { "root" }
$vpsPort = if ($config.VPS_SSH_PORT) { [int]$config.VPS_SSH_PORT } else { 22 }
$vpsPassword = if ($config.VPS_ROOT_PASSWORD) { $config.VPS_ROOT_PASSWORD } else { $env:VPS_ROOT_PASSWORD }
$sshKeyPath = $config.VPS_SSH_KEY_PATH

$sshPath = (Get-Command ssh.exe -ErrorAction Stop).Source
$scpPath = (Get-Command scp.exe -ErrorAction Stop).Source
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
$deployId = [guid]::NewGuid().ToString("N")
$tempRoot = [System.IO.Path]::GetTempPath()
$askPassPath = $null
$savedAskPass = $env:SSH_ASKPASS
$savedAskPassRequire = $env:SSH_ASKPASS_REQUIRE
$savedDisplay = $env:DISPLAY
$savedSecret = $env:AMEC_SSH_ASKPASS_SECRET
$remoteStage = "/opt/amex-tib-mirror/tib-mirror-daemon.mjs.next.$deployId"
$localSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $workerFile).Hash.ToLower()

try {
    $sshArgs = @("-p", [string]$vpsPort, "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")
    $scpArgs = @("-P", [string]$vpsPort, "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")

    if ($sshKeyPath -and (Test-Path -LiteralPath $sshKeyPath)) {
        $sshArgs += @("-i", $sshKeyPath, "-o", "IdentitiesOnly=yes")
        $scpArgs += @("-i", $sshKeyPath, "-o", "IdentitiesOnly=yes")
    } elseif ($vpsPassword) {
        $askPassPath = Join-Path $tempRoot ("amex-mirror-askpass-$deployId.cmd")
        @(
            "@echo off",
            'powershell.exe -NoProfile -NonInteractive -Command "[Console]::Write($env:AMEC_SSH_ASKPASS_SECRET)"'
        ) | Set-Content -LiteralPath $askPassPath -Encoding ASCII
        $env:AMEC_SSH_ASKPASS_SECRET = $vpsPassword
        $env:SSH_ASKPASS = $askPassPath
        $env:SSH_ASKPASS_REQUIRE = "force"
        $env:DISPLAY = "1"
        $sshArgs += @("-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no")
        $scpArgs += @("-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no")
    } else {
        throw "No existe una clave SSH válida ni una contraseña VPS configurada."
    }

    Write-Host "1. Subiendo tib-mirror-daemon.mjs en staging (SIN tocar /opt/amex-tib-mirror/.env ni recrear el contenedor)..."
    & $scpPath @scpArgs $workerFile "${vpsUser}@${vpsHostFinal}:${remoteStage}"
    if ($LASTEXITCODE -ne 0) { throw "Falló la subida de tib-mirror-daemon.mjs." }

    $remoteScript = @"
set -euo pipefail
TARGET="/opt/amex-tib-mirror/tib-mirror-daemon.mjs"
STAGE="$remoteStage"
BACKUP="/opt/amex-tib-mirror/tib-mirror-daemon.mjs.bak_`$(date -u +%Y%m%d_%H%M%S)"
trap 'rm -f "`$STAGE"' EXIT

if [ ! -f "/opt/amex-tib-mirror/.env" ]; then
  echo "ERROR: No existe /opt/amex-tib-mirror/.env en el VPS" >&2
  exit 1
fi

REMOTE_SHA=`$(sha256sum "`$STAGE" | awk '{print `$1}')
if [ "`$REMOTE_SHA" != "$localSha" ]; then
  echo "ERROR: SHA-256 no coincide (`$REMOTE_SHA != $localSha)" >&2
  exit 1
fi

echo "2. Validando sintaxis en el contenedor existente..."
cp -f "`$TARGET" "`$BACKUP"
mv -f "`$STAGE" "`$TARGET"
if ! docker exec amex-tib-mirror node --check /app/tib-mirror-daemon.mjs; then
  echo "ERROR: node --check falló; restaurando respaldo `$BACKUP" >&2
  mv -f "`$BACKUP" "`$TARGET"
  exit 1
fi

echo "3. Reiniciando contenedor amex-tib-mirror (preservando .env y node_modules)..."
docker restart amex-tib-mirror >/dev/null
sleep 6

echo "4. Verificando estado y logs..."
STATE=`$(docker inspect amex-tib-mirror --format '{{.State.Running}}')
if [ "`$STATE" != "true" ]; then
  echo "ERROR: amex-tib-mirror no quedó en ejecución; restaurando respaldo `$BACKUP" >&2
  mv -f "`$BACKUP" "`$TARGET"
  docker restart amex-tib-mirror >/dev/null
  exit 1
fi
echo "BACKUP=`$BACKUP"
echo "LIVE_SHA256=`$(sha256sum "`$TARGET" | awk '{print `$1}')"
docker ps --filter name=amex-tib-mirror --format '{{.Names}}|{{.Status}}'
echo "--- LOGS ---"
docker logs --tail 25 amex-tib-mirror
"@
    $b64 = [Convert]::ToBase64String($utf8NoBom.GetBytes($remoteScript.Replace("`r`n", "`n")))
    & $sshPath @sshArgs "${vpsUser}@${vpsHostFinal}" "echo '$b64' | base64 -d | bash"
    if ($LASTEXITCODE -ne 0) { throw "Falló el despliegue seguro de amex-tib-mirror." }
    Write-Host "Despliegue completado de forma segura; .env y contenedor preservados."
} finally {
    if ($askPassPath) { Remove-Item -LiteralPath $askPassPath -Force -ErrorAction SilentlyContinue }
    foreach ($item in @(
        @{ Name = "SSH_ASKPASS"; Value = $savedAskPass },
        @{ Name = "SSH_ASKPASS_REQUIRE"; Value = $savedAskPassRequire },
        @{ Name = "DISPLAY"; Value = $savedDisplay },
        @{ Name = "AMEC_SSH_ASKPASS_SECRET"; Value = $savedSecret }
    )) {
        if ($null -eq $item.Value) {
            Remove-Item -Path ("Env:{0}" -f $item.Name) -ErrorAction SilentlyContinue
        } else {
            Set-Item -Path ("Env:{0}" -f $item.Name) -Value $item.Value
        }
    }
}
