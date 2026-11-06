param([string]$PreparedDirectory = 'build-cache\skill-shortcuts-0.1.54')
$ErrorActionPreference = 'Stop'
$workspace = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$installRoot = (Resolve-Path -LiteralPath 'E:\Twin Stars studio').Path
if ($installRoot -ne 'E:\Twin Stars studio') { throw 'Unexpected installation path' }
$executable = Join-Path $installRoot 'Twin Stars Studio.exe'
$archive = Join-Path $installRoot 'resources\app.asar'
$prepared = (Resolve-Path -LiteralPath (Join-Path $workspace $PreparedDirectory)).Path
if (-not $prepared.StartsWith($workspace + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Prepared files must be inside the workspace.' }
$source = Get-Content -LiteralPath (Join-Path $prepared 'source.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $source.originalAsarSha256) { throw 'Installed application changed since preparation; rebuild the patch first.' }
if ((Get-Item -LiteralPath $executable).VersionInfo.ProductVersion -ne ($source.installedVersion + '.0')) { throw 'Installed executable version changed.' }
$candidateReport = Get-Content -LiteralPath (Join-Path $prepared 'candidate-check\report.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $candidateReport.ok) { throw 'Candidate smoke test has not passed.' }
$quit = Start-Process -FilePath $executable -ArgumentList '--quit' -WindowStyle Hidden -PassThru
if (-not $quit.WaitForExit(20000)) { throw 'Quit request did not complete.' }
$deadline = (Get-Date).AddSeconds(25)
do {
  $running = @(Get-CimInstance Win32_Process -Filter "Name = 'Twin Stars Studio.exe'" | Where-Object { $_.ExecutablePath -eq $executable })
  if ($running.Count -eq 0) { break }
  Start-Sleep -Milliseconds 250
} while ((Get-Date) -lt $deadline)
if ($running.Count -ne 0) { throw 'Application is still running; no files have been changed.' }
$backup = Join-Path $workspace ('build-cache\skills-settings-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
Copy-Item -LiteralPath $archive -Destination (Join-Path $backup 'app.asar')
$profile = Join-Path $env:APPDATA 'Twin Stars Studio'
Copy-Item -LiteralPath $profile -Destination (Join-Path $backup 'profile') -Recurse
function Hash-Profile([string]$directory) {
  $hashes = @{}
  foreach ($file in Get-ChildItem -LiteralPath $directory -File -Recurse -Force) {
    $hashes[$file.FullName.Substring($directory.Length)] = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
  }
  return $hashes
}
$before = Hash-Profile $profile
$saved = Hash-Profile (Join-Path $backup 'profile')
if ($before.Count -ne $saved.Count) { throw 'Profile backup file count mismatch.' }
foreach ($key in $before.Keys) { if ($before[$key] -ne $saved[$key]) { throw 'Profile backup verification failed.' } }
$expected = (Get-FileHash -LiteralPath (Join-Path $prepared 'app.asar') -Algorithm SHA256).Hash
if ($expected -ne $source.asarSha256) { throw 'Prepared application changed after verification.' }
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $source.originalAsarSha256) { throw 'Installed application changed during backup.' }
Copy-Item -LiteralPath (Join-Path $prepared 'app.asar') -Destination ($archive + '.skills-update')
if ((Get-FileHash -LiteralPath ($archive + '.skills-update') -Algorithm SHA256).Hash -ne $expected) { throw 'Copied patch failed verification.' }
Move-Item -LiteralPath ($archive + '.skills-update') -Destination $archive -Force
$after = Hash-Profile $profile
if ($before.Count -ne $after.Count) { throw 'Profile changed unexpectedly during update.' }
foreach ($key in $before.Keys) { if ($before[$key] -ne $after[$key]) { throw 'Profile changed unexpectedly during update.' } }
$report = @{ ok=$true; version=$source.installedVersion; localBuild=$source.localBuild; installed=$executable; backup=$backup; profileFilesPreserved=$before.Count; asarSha256=$expected; completedAt=(Get-Date).ToString('o') }
$report | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $prepared 'installation-report.json') -Encoding UTF8
$report | ConvertTo-Json
