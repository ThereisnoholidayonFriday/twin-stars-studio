$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$runtimeNode = Get-Command node -ErrorAction SilentlyContinue
if (-not $runtimeNode) { throw '请先安装 Node.js 22 或更新版本。' }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'node_modules\vite\bin\vite.js'))) {
    throw '首次运行前，请在本目录执行 pnpm install。'
}
Write-Host 'Twin Stars Studio: http://127.0.0.1:5173'
Write-Host '请保持此终端运行。Ctrl+C 可停止本地预览。'
& $runtimeNode.Source (Join-Path $PSScriptRoot 'node_modules\vite\bin\vite.js') --host 127.0.0.1 --port 5173
