param(
    [Parameter(Mandatory=$true)][string]$JobDirectory,
    [int]$TimeoutSeconds = 120
)
$ErrorActionPreference = 'Stop'
$taskJobRoot = (Resolve-Path -LiteralPath $JobDirectory).Path
$taskScript = Join-Path $taskJobRoot 'assemble.jsx'
if (!(Test-Path -LiteralPath $taskScript -PathType Leaf) -or !(Test-Path -LiteralPath (Join-Path $taskJobRoot 'job.json'))) {
    throw 'Expected a compiler-generated job directory containing assemble.jsx and job.json'
}
$taskJobData = Get-Content -LiteralPath (Join-Path $taskJobRoot 'job.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ((Get-FileHash -LiteralPath $taskScript -Algorithm SHA256).Hash.ToLowerInvariant() -ne $taskJobData.script_sha256) {
    throw 'Compiled script hash mismatch; rebuild a fresh job rather than executing modified code'
}
# A separate background PowerShell job bounds COM hangs without terminating Photoshop.
$taskWorker = Start-Job -ArgumentList $taskScript -ScriptBlock {
    param($taskScriptPath)
    $ErrorActionPreference = 'Stop'
    $taskPsType = [type]::GetTypeFromProgID('Photoshop.Application')
    if ($null -eq $taskPsType) { throw 'Photoshop COM not registered; no configuration changes made' }
    $taskPsApp = [Activator]::CreateInstance($taskPsType)
    $null = $taskPsApp.DoJavaScriptFile($taskScriptPath)
    [pscustomobject]@{ Version = $taskPsApp.Version; Script = $taskScriptPath }
}
try {
    $taskDone = Wait-Job -Job $taskWorker -Timeout $TimeoutSeconds
    if ($null -eq $taskDone) {
        Stop-Job -Job $taskWorker
        throw 'Photoshop response timed out. It may still be running: inspect files/app before retrying; do not replay this job blindly.'
    }
    Receive-Job -Job $taskWorker -ErrorAction Stop
    $taskFailure = Join-Path $taskJobRoot 'verification-failed.txt'
    if (Test-Path -LiteralPath $taskFailure) { throw (Get-Content -LiteralPath $taskFailure -Raw -Encoding UTF8) }
    $taskReport = Join-Path $taskJobRoot 'verification.txt'
    if (!(Test-Path -LiteralPath $taskReport)) { throw 'Photoshop did not return a successful verification report' }
    $taskProof = Get-Content -LiteralPath (Join-Path $taskJobRoot 'verification.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($taskProof.status -ne 'pass' -or $taskProof.job_id -ne $taskJobData.job_id) { throw 'Photoshop verification does not match the compiled job' }
    Get-Content -LiteralPath $taskReport -Encoding UTF8
} finally {
    Remove-Job -Job $taskWorker -Force
}
