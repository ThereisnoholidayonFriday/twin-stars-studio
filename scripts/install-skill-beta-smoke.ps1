param([string]$Installer = 'release/skill-beta-final/Twin-Stars-Studio-Skills-0.1.28-beta.1-x64-Setup.exe')
$ErrorActionPreference = 'Stop'
$workspace = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$installerPath = (Resolve-Path -LiteralPath (Join-Path $workspace $Installer)).Path
if (-not $installerPath.StartsWith((Join-Path $workspace 'release') + '\', [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($installerPath) -notlike 'Twin-Stars-Studio-Skills-*-Setup.exe') { throw 'Expected an isolated skills beta installer in this workspace.' }
$testRoot = Join-Path $workspace ('build-cache\installed-skill-beta-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
if (Test-Path -LiteralPath $testRoot) { throw 'Test directory already exists.' }
$null = New-Item -ItemType Directory -Path $testRoot
$installRoot = Join-Path $testRoot 'app'
function Await-OwnedProcess($process, [int]$timeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($timeoutSeconds)
  while (-not $process.WaitForExit(30000)) {
    if ((Get-Date) -gt $deadline) { $process.Kill(); throw 'Test process timed out.' }
    Write-Output 'Isolated installer/runtime verification is still running.'
  }
  $process.Refresh()
  if ($process.ExitCode -ne 0) { throw ('Test process failed: ' + $process.ExitCode) }
}
Write-Output ('Installing isolated beta into ' + $installRoot)
# NSIS requires /D last; its value consumes the remainder, including spaces.
$installProcess = Start-Process -FilePath $installerPath -ArgumentList ('/S /D=' + $installRoot) -WindowStyle Hidden -PassThru
Await-OwnedProcess $installProcess 600
$executable = Join-Path $installRoot 'Twin Stars Studio.exe'
if (-not (Test-Path -LiteralPath $executable)) { throw 'Installed executable is missing.' }
foreach ($test in @(@{ Flag = '--verify-skill-runtime'; Name = 'runtime'; Report = 'runtime-report.json' }, @{ Flag = '--smoke-test'; Name = 'desktop'; Report = 'report.json' })) {
  $testOutput = Join-Path $testRoot $test.Name
  $arguments = @($test.Flag, ('--smoke-output="' + $testOutput + '"'))
  $process = Start-Process -FilePath $executable -ArgumentList $arguments -WindowStyle Hidden -PassThru
  Await-OwnedProcess $process 600
  $report = Get-Content -LiteralPath (Join-Path $testOutput $test.Report) -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not $report.ok) { throw ('Installed ' + $test.Name + ' verification failed.') }
  Write-Output ($test.Name + ' passed')
}
$result = @{ ok = $true; installer = $installerPath; sha256 = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash; installedExecutable = $executable; reports = $testRoot; completedAt = (Get-Date).ToString('o') }
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $workspace 'build-cache\installed-skill-beta-report.json') -Encoding UTF8
$result | ConvertTo-Json
