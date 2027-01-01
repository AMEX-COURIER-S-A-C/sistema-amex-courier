param(
    [switch]$SkipPipInstall
)

$ErrorActionPreference = "Stop"
$baseDir = Split-Path -Parent $PSScriptRoot
$envLocalPath = Join-Path $baseDir ".env.local"
$engineDir = Join-Path $baseDir "manifest-engine"
$envValues = @{}

if (-not (Test-Path -LiteralPath $envLocalPath)) {
    throw "No se encontró .env.local; se necesitan las credenciales de conexión al VPS y claves API."
}

foreach ($line in Get-Content -LiteralPath $envLocalPath) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
        $name = $matches[1]
        $value = $matches[2].Trim()
        if (($value.StartsWith('"') -and $value.EndsWith('"')) -or
            ($value.StartsWith("'") -and $value.EndsWith("'"))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        $envValues[$name] = $value
    }
}

$vpsHost = if ($envValues.VPS_HOST) { $envValues.VPS_HOST } else { "2.25.89.222" }
$vpsUser = if ($envValues.VPS_USER) { $envValues.VPS_USER } else { "root" }
$vpsPort = if ($envValues.VPS_SSH_PORT) { [int]$envValues.VPS_SSH_PORT } else { 22 }
$vpsPassword = if ($envValues.VPS_ROOT_PASSWORD) { $envValues.VPS_ROOT_PASSWORD } else { $env:VPS_ROOT_PASSWORD }
$sshKeyPath = $envValues.VPS_SSH_KEY_PATH

# Clave compartida X-Engine-Key: usa MANIFEST_ENGINE_API_KEY si existe, o la deriva con HMAC-SHA256
# de CLOUDFLARE_R2_SECRET_ACCESS_KEY (idéntico a lib/manifiestos-tib/vpsEngine.ts) sin copiar el secreto R2 al VPS.
$engineApiKey = $envValues.MANIFEST_ENGINE_API_KEY
if (-not $engineApiKey -and $envValues.CLOUDFLARE_R2_SECRET_ACCESS_KEY) {
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    $hmac.Key = [System.Text.Encoding]::UTF8.GetBytes($envValues.CLOUDFLARE_R2_SECRET_ACCESS_KEY)
    $hashBytes = $hmac.ComputeHash([System.Text.Encoding]::UTF8.GetBytes("amex-manifest-engine-v3"))
    $engineApiKey = ([System.BitConverter]::ToString($hashBytes)).Replace("-", "").ToLowerInvariant()
    $hmac.Dispose()
}

if (-not $engineApiKey) {
    throw "No se pudo determinar MANIFEST_ENGINE_API_KEY (configúrala en .env.local o asegura CLOUDFLARE_R2_SECRET_ACCESS_KEY)."
}

$openaiKey = $envValues.OPENAI_API_KEY
$openaiModel = if ($envValues.OPENAI_MANIFEST_MODEL) { $envValues.OPENAI_MANIFEST_MODEL } else { "gpt-6.1-terra" }
$openaiTier = if ($envValues.OPENAI_SERVICE_TIER) { $envValues.OPENAI_SERVICE_TIER } else { "auto" }
$openaiReasoning = if ($envValues.OPENAI_REASONING_EFFORT) { $envValues.OPENAI_REASONING_EFFORT } else { "low" }
$geminiKey = $envValues.GEMINI_API_KEY
$geminiModel = if ($envValues.GEMINI_MANIFEST_MODEL) { $envValues.GEMINI_MANIFEST_MODEL } else { "gemini-3.8-flash" }

$filesToDeploy = @(
    "config.py",
    "preprocessor.py",
    "omr_detector.py",
    "parser.py",
    "local_ocr.py",
    "ai_rescue.py",
    "reconciler.py",
    "main.py",
    "requirements.txt"
)

foreach ($fname in $filesToDeploy) {
    $fullPath = Join-Path $engineDir $fname
    if (-not (Test-Path -LiteralPath $fullPath)) {
        throw "Falta archivo requerido del motor v3: $fullPath"
    }
}

$sshPath = (Get-Command ssh.exe -ErrorAction Stop).Source
$scpPath = (Get-Command scp.exe -ErrorAction Stop).Source
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
$deployId = [guid]::NewGuid().ToString("N")
$tempRoot = [System.IO.Path]::GetTempPath()
$localStageDir = Join-Path $tempRoot ("amex-ocr-stage-{0}" -f $deployId)
$localEnvFile = Join-Path $localStageDir ".env"
$localUnitFile = Join-Path $localStageDir "amex-ocr.service"
$askPassPath = $null
$savedAskPass = $env:SSH_ASKPASS
$savedAskPassRequire = $env:SSH_ASKPASS_REQUIRE
$savedDisplay = $env:DISPLAY
$savedSecret = $env:AMEC_SSH_ASKPASS_SECRET

$remoteStageDir = "/tmp/amex-ocr-deploy-{0}" -f $deployId

try {
    New-Item -ItemType Directory -Path $localStageDir -Force | Out-Null

    foreach ($fname in $filesToDeploy) {
        Copy-Item -LiteralPath (Join-Path $engineDir $fname) -Destination (Join-Path $localStageDir $fname) -Force
    }

    $envLines = @(
        "PORT=8000",
        "MANIFEST_ENGINE_API_KEY=$engineApiKey",
        "OPENAI_API_KEY=$openaiKey",
        "OPENAI_MANIFEST_MODEL=$openaiModel",
        "OPENAI_SERVICE_TIER=$openaiTier",
        "OPENAI_REASONING_EFFORT=$openaiReasoning",
        "GEMINI_API_KEY=$geminiKey",
        "GEMINI_MANIFEST_MODEL=$geminiModel",
        "OCR_RENDER_DPI=200",
        "OCR_USE_CLS=false",
        "OCR_THREADS=1",
        "OCR_DET_MODEL_PATH=/opt/amex-ocr/models/ch_PP-OCRv5_det_mobile.onnx",
        "OCR_REC_MODEL_PATH=/opt/amex-ocr/models/latin_PP-OCRv5_rec_mobile.onnx",
        "AI_RESCUE_DPI=210",
        "MAX_CONCURRENT_JOBS=1",
        "MAX_AI_RESCUE_PAGES_PER_JOB=8",
        "OMP_NUM_THREADS=1",
        "OPENBLAS_NUM_THREADS=1",
        "MALLOC_ARENA_MAX=2"
    )
    [System.IO.File]::WriteAllText($localEnvFile, ($envLines -join "`n") + "`n", $utf8NoBom)

    $systemdUnit = @"
[Unit]
Description=AMEX TIB Hybrid Manifest Engine v3 (RapidOCR + Multi-IA Rescue)
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/amex-ocr
EnvironmentFile=/opt/amex-ocr/.env
ExecStart=/opt/amex-ocr/venv/bin/python3 /opt/amex-ocr/main.py
Restart=always
RestartSec=5
Nice=10
MemoryHigh=950M
MemoryMax=1400M
CPUQuota=85%

[Install]
WantedBy=multi-user.target
"@
    [System.IO.File]::WriteAllText($localUnitFile, $systemdUnit.Replace("`r`n", "`n"), $utf8NoBom)

    $sshArgs = @("-p", [string]$vpsPort, "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")
    $scpArgs = @("-P", [string]$vpsPort, "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15", "-r")

    if ($sshKeyPath -and (Test-Path -LiteralPath $sshKeyPath)) {
        $sshArgs += @("-i", $sshKeyPath, "-o", "IdentitiesOnly=yes")
        $scpArgs += @("-i", $sshKeyPath, "-o", "IdentitiesOnly=yes")
    } elseif ($vpsPassword) {
        $askPassPath = Join-Path $tempRoot ("amex-ocr-askpass-{0}.cmd" -f $deployId)
        $askPassContent = @'
@echo off
powershell.exe -NoProfile -NonInteractive -Command "[Console]::Write($env:AMEC_SSH_ASKPASS_SECRET)"
'@
        [System.IO.File]::WriteAllText($askPassPath, $askPassContent, [System.Text.Encoding]::ASCII)
        $env:AMEC_SSH_ASKPASS_SECRET = $vpsPassword
        $env:SSH_ASKPASS = $askPassPath
        $env:SSH_ASKPASS_REQUIRE = "force"
        $env:DISPLAY = "1"
        $sshArgs += @("-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no")
        $scpArgs += @("-o", "PreferredAuthentications=password", "-o", "PubkeyAuthentication=no")
    } else {
        throw "No existe una clave SSH válida ni una contraseña VPS configurada."
    }

    Write-Host "Subiendo AMEX Manifest Engine v3 al VPS ($vpsHost)..."
    & $scpPath @scpArgs $localStageDir ("{0}@{1}:{2}" -f $vpsUser, $vpsHost, $remoteStageDir)
    if ($LASTEXITCODE -ne 0) { throw "Falló la copia de archivos del motor OCR al VPS." }

    $pipStep = if ($SkipPipInstall) {
        "echo '[Deploy] Omitiendo pip install (--SkipPipInstall)'"
    } else {
        "/opt/amex-ocr/venv/bin/pip install --no-cache-dir --upgrade-strategy only-if-needed -r /opt/amex-ocr/requirements.txt && /opt/amex-ocr/venv/bin/pip uninstall -y opencv-python >/dev/null 2>&1 || true && /opt/amex-ocr/venv/bin/pip install --no-cache-dir --force-reinstall --no-deps opencv-python-headless"
    }

    $remoteLines = @(
        "set -euo pipefail",
        "trap 'rm -rf $remoteStageDir' EXIT",
        'mkdir -p /opt/amex-ocr /opt/amex-ocr/models',
        'MS_BASE=https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/master',
        'if [ ! -f /opt/amex-ocr/models/ch_PP-OCRv5_det_mobile.onnx ]; then curl -fsSL "$MS_BASE/onnx/PP-OCRv5/det/ch_PP-OCRv5_det_mobile.onnx" -o /opt/amex-ocr/models/ch_PP-OCRv5_det_mobile.onnx; fi',
        'if [ ! -f /opt/amex-ocr/models/latin_PP-OCRv5_rec_mobile.onnx ]; then curl -fsSL "$MS_BASE/onnx/PP-OCRv5/rec/latin_PP-OCRv5_rec_mobile.onnx" -o /opt/amex-ocr/models/latin_PP-OCRv5_rec_mobile.onnx; fi',
        "if [ -f /opt/amex-ocr/server.py ] && [ ! -f /opt/amex-ocr/server.py.v2.bak ]; then cp /opt/amex-ocr/server.py /opt/amex-ocr/server.py.v2.bak; fi",
        "cp $remoteStageDir/*.py $remoteStageDir/requirements.txt /opt/amex-ocr/",
        "cp $remoteStageDir/.env /opt/amex-ocr/.env",
        "chmod 600 /opt/amex-ocr/.env",
        "cp $remoteStageDir/amex-ocr.service /etc/systemd/system/amex-ocr.service",
        "chmod 644 /etc/systemd/system/amex-ocr.service",
        $pipStep,
        "/opt/amex-ocr/venv/bin/python3 -m py_compile /opt/amex-ocr/config.py /opt/amex-ocr/preprocessor.py /opt/amex-ocr/omr_detector.py /opt/amex-ocr/parser.py /opt/amex-ocr/local_ocr.py /opt/amex-ocr/ai_rescue.py /opt/amex-ocr/reconciler.py /opt/amex-ocr/main.py",
        "systemctl daemon-reload",
        "systemctl enable amex-ocr",
        "systemctl restart amex-ocr",
        "for i in 1 2 3 4 5 6 7 8 9 10; do if curl -fsS http://127.0.0.1:8000/health; then echo ''; exit 0; fi; sleep 1; done",
        "echo 'amex-ocr did not respond to /health within 10s' >&2; exit 1"
    )
    $remoteScript = $remoteLines -join "`n"
    $remoteCommandB64 = [Convert]::ToBase64String($utf8NoBom.GetBytes($remoteScript))
    & $sshPath @sshArgs ("{0}@{1}" -f $vpsUser, $vpsHost) ("echo '{0}' | base64 -d | bash" -f $remoteCommandB64)
    if ($LASTEXITCODE -ne 0) { throw "Falló la instalación o reinicio de amex-ocr.service en el VPS." }
    Write-Host "AMEX Manifest Engine v3 desplegado y verificado en $vpsHost."
} finally {
    Remove-Item -LiteralPath $localStageDir -Recurse -Force -ErrorAction SilentlyContinue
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
