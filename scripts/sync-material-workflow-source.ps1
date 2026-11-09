param([string]$Plan = 'build-cache\source-sync-plan.json')
$ErrorActionPreference = 'Stop'
$stageRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$sourceRoot = (Resolve-Path -LiteralPath 'D:\Documents\ChatGPT\Twin exe').Path
if ($sourceRoot -ne 'D:\Documents\ChatGPT\Twin exe') { throw 'Unexpected source path' }
$entries = @(Get-Content -LiteralPath (Join-Path $stageRoot $Plan) -Raw -Encoding UTF8 | ConvertFrom-Json)
foreach ($entry in $entries) {
  $from = [IO.Path]::GetFullPath((Join-Path $stageRoot $entry.path))
  $to = [IO.Path]::GetFullPath((Join-Path $sourceRoot $entry.path))
  if (-not $from.StartsWith($stageRoot + '\', [StringComparison]::OrdinalIgnoreCase) -or -not $to.StartsWith($sourceRoot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Path outside reviewed roots' }
  if ((Get-FileHash -LiteralPath $from).Hash -ne $entry.staged) { throw ('Staged source changed: ' + $entry.path) }
  if ($entry.baseline) {
    if ((Get-FileHash -LiteralPath $to).Hash -ne $entry.baseline) { throw ('Maintained source changed: ' + $entry.path) }
  } elseif (Test-Path -LiteralPath $to) { throw ('New destination already exists: ' + $entry.path) }
}
$backup = Join-Path $stageRoot ('build-cache\source-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
foreach ($entry in $entries) {
  $from = Join-Path $stageRoot $entry.path
  $to = Join-Path $sourceRoot $entry.path
  if ($entry.baseline) {
    $saved = Join-Path $backup $entry.path
    New-Item -ItemType Directory -Path (Split-Path -Parent $saved) -Force | Out-Null
    Copy-Item -LiteralPath $to -Destination $saved
    if ((Get-FileHash -LiteralPath $saved).Hash -ne $entry.baseline) { throw 'Source backup mismatch' }
  }
  New-Item -ItemType Directory -Path (Split-Path -Parent $to) -Force | Out-Null
  Copy-Item -LiteralPath $from -Destination $to
  if ((Get-FileHash -LiteralPath $to).Hash -ne $entry.staged) { throw 'Source copy mismatch' }
}
Copy-Item -LiteralPath (Join-Path $stageRoot $Plan) -Destination (Join-Path $backup 'manifest.json')
@{ ok=$true; source=$sourceRoot; files=$entries.Count; backup=$backup; completedAt=(Get-Date).ToString('o') } | ConvertTo-Json | Tee-Object -FilePath (Join-Path $stageRoot 'build-cache\source-sync-report.json')
