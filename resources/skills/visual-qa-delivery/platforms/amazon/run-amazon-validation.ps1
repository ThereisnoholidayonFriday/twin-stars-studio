param(
    [Parameter(Mandatory = $true)][string]$Plan,
    [Parameter(Mandatory = $true)][string]$Root,
    [string]$CopyLock,
    [string]$PromptPackage,
    [string]$ReportDirectory,
    [switch]$ContentOnly,
    [string]$PythonPath
)

$launchers = @()
if ($PythonPath) { $launchers += [pscustomobject]@{ File = $PythonPath; Prefix = @() } }
if ($env:HOME_VISUAL_PYTHON) { $launchers += [pscustomobject]@{ File = $env:HOME_VISUAL_PYTHON; Prefix = @() } }
$python = Get-Command python -ErrorAction SilentlyContinue
if ($python) { $launchers += [pscustomobject]@{ File = $python.Source; Prefix = @() } }
$py = Get-Command py -ErrorAction SilentlyContinue
if ($py) { $launchers += [pscustomobject]@{ File = $py.Source; Prefix = @('-3') } }
$localFallback = 'C:\Program Files\Autodesk\3ds Max 2027\Python\python.exe'
if (Test-Path -LiteralPath $localFallback) { $launchers += [pscustomobject]@{ File = $localFallback; Prefix = @() } }
$launcher = $launchers | Where-Object { Test-Path -LiteralPath $_.File } | Select-Object -First 1
if (-not $launcher) {
    Write-Error 'No usable Python interpreter. Set HOME_VISUAL_PYTHON or pass -PythonPath.'
    exit 2
}

if (-not $ReportDirectory) { $ReportDirectory = Join-Path $Root 'qa' }
New-Item -ItemType Directory -Path $ReportDirectory -Force | Out-Null

try {
    $planData = Get-Content -Raw -LiteralPath $Plan | ConvertFrom-Json
    $promptEnabled = [bool]($planData.prompt_generation.enabled)
} catch {
    Write-Error "Unable to read asset plan: $($_.Exception.Message)"
    exit 2
}

$contentReport = Join-Path $ReportDirectory 'amazon-content-report.json'
$contentArgs = @($launcher.Prefix) + @(
    (Join-Path $PSScriptRoot 'validate_amazon_content.py'),
    '--plan', $Plan, '--root', $Root,
    '--report', $contentReport
)
if ($CopyLock) { $contentArgs += @('--copy-lock', $CopyLock) }
& $launcher.File @contentArgs
$contentExit = $LASTEXITCODE
if (-not (Test-Path -LiteralPath $contentReport)) { exit 2 }

$promptExit = 0
$promptReport = Join-Path $ReportDirectory 'model-prompt-report.json'
if ($promptEnabled -and -not $PromptPackage) {
    @{status='fail'; failures=@(@{asset_id=$null; gate='missing_prompt_package'})} |
        ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $promptReport -Encoding utf8
    $promptExit = 1
} elseif ($PromptPackage) {
    $promptArgs = @($launcher.Prefix) + @(
        (Join-Path $PSScriptRoot 'validate_model_prompts.py'),
        '--plan', $Plan, '--prompt-package', $PromptPackage, '--root', $Root,
        '--report', $promptReport
    )
    if ($CopyLock) { $promptArgs += @('--copy-lock', $CopyLock) }
    & $launcher.File @promptArgs
    $promptExit = $LASTEXITCODE
    if (-not (Test-Path -LiteralPath $promptReport)) { exit 2 }
}

$deliveryExit = 0
if (-not $ContentOnly) {
    $deliveryReport = Join-Path $ReportDirectory 'fixed-delivery-report.json'
    $deliveryArgs = @($launcher.Prefix) + @(
        (Join-Path $PSScriptRoot 'validate_fixed_delivery.py'),
        '--plan', $Plan, '--root', $Root,
        '--report', $deliveryReport
    )
    & $launcher.File @deliveryArgs
    $deliveryExit = $LASTEXITCODE
    if (-not (Test-Path -LiteralPath $deliveryReport)) { exit 2 }
}

[pscustomobject]@{
    interpreter = $launcher.File
    content_exit = $contentExit
    prompt_exit = $promptExit
    delivery_exit = $deliveryExit
    content_only = [bool]$ContentOnly
} | ConvertTo-Json -Compress

if ($contentExit -ne 0 -or $promptExit -ne 0 -or $deliveryExit -ne 0) { exit 1 }
