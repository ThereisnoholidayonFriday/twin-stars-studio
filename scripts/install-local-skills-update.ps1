$ErrorActionPreference = 'Stop'
$workspace = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$installRoot = (Resolve-Path -LiteralPath 'E:\Twin Stars studio').Path
if ($installRoot -ne 'E:\Twin Stars studio') { throw 'Unexpected installation path.' }
$executable = Join-Path $installRoot 'Twin Stars Studio.exe'
$backupRoot = Join-Path $workspace 'build-cache\local-update-0.1.44-backup'
$backupInfo = Get-Content -LiteralPath (Join-Path $backupRoot 'backup-info.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ((Get-Item -LiteralPath $executable).VersionInfo.ProductVersion -ne '0.1.43.0') { throw 'Installed version changed; update must be reviewed again.' }
if ((Get-FileHash -LiteralPath (Join-Path $installRoot 'resources\app.asar') -Algorithm SHA256).Hash -ne $backupInfo.OriginalAsarHash) { throw 'Installed source changed since backup.' }
if (Get-CimInstance Win32_Process -Filter "Name = 'Twin Stars Studio.exe'" | Where-Object { $_.ExecutablePath -eq $executable }) { throw 'Application reopened; close it before updating.' }
$profile = $backupInfo.Profile
function Profile-Hashes([string]$directory) {
  $result = @{}
  foreach ($file in Get-ChildItem -LiteralPath $directory -File -Recurse -Force) {
    $result[$file.FullName.Substring($directory.Length)] = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
  }
  return $result
}
$before = Profile-Hashes $profile
$saved = Profile-Hashes (Join-Path $backupRoot 'profile')
if ($before.Count -ne $saved.Count) { throw 'Profile changed since backup.' }
foreach ($key in $before.Keys) { if ($saved[$key] -ne $before[$key]) { throw 'Profile changed since backup.' } }
$installer = Join-Path $workspace 'release\local-skills-0.1.44\Twin-Stars-Studio-0.1.44-x64-Setup.exe'
$installerHash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
Write-Output 'Installing merged 0.1.44 in the existing application directory.'
$process = Start-Process -FilePath $installer -ArgumentList ('/S /D=' + $installRoot) -WindowStyle Hidden -PassThru
$process.WaitForExit()
if ($process.ExitCode -ne 0) { throw ('Installer failed: ' + $process.ExitCode) }
if ((Get-Item -LiteralPath $executable).VersionInfo.ProductVersion -ne '0.1.44.0') { throw 'Installed version did not update.' }
$after = Profile-Hashes $profile
if ($before.Count -ne $after.Count) { throw 'Installer unexpectedly changed the profile.' }
foreach ($key in $before.Keys) { if ($after[$key] -ne $before[$key]) { throw 'Installer unexpectedly changed a profile file.' } }
Write-Output ('Original profile preserved: ' + $before.Count + ' files verified.')
Push-Location $workspace
try {
  node scripts/verify-skill-package.mjs $installRoot 0.1.44
  if ($LASTEXITCODE -ne 0) { throw 'Installed source verification failed.' }
} finally { Pop-Location }
$output = Join-Path $workspace 'build-cache\local-update-0.1.44-check'
foreach ($test in @(@{Flag='--verify-skill-runtime';Name='runtime';Report='runtime-report.json'}, @{Flag='--smoke-test';Name='desktop';Report='report.json'})) {
  $testOutput = Join-Path $output $test.Name
  $check = Start-Process -FilePath $executable -ArgumentList @($test.Flag, ('--smoke-output="' + $testOutput + '"')) -WindowStyle Hidden -PassThru
  $check.WaitForExit()
  if ($check.ExitCode -ne 0) { throw ('Installed verification failed: ' + $test.Name) }
  $report = Get-Content -LiteralPath (Join-Path $testOutput $test.Report) -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not $report.ok) { throw ('Installed verification failed: ' + $test.Name) }
  Write-Output ($test.Name + ' verification passed.')
}
$result = @{ok=$true;version='0.1.44';installed=$executable;backup=$backupRoot;profileFilesPreserved=$before.Count;installerSha256=$installerHash;completedAt=(Get-Date).ToString('o')}
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $output 'update-report.json') -Encoding UTF8
$result | ConvertTo-Json
