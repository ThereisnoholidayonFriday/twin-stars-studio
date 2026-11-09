param([string]$Directory = 'build-cache/audit-fixes-smoke')
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path -LiteralPath $Directory).Path
foreach ($format in @('psd', 'psb')) {
    Copy-Item -LiteralPath (Join-Path $taskRoot ('fixture.' + $format)) -Destination (Join-Path $taskRoot ('photoshop-edited.' + $format))
}
$taskJsRoot = $taskRoot.Replace('\', '/').Replace("'", "\'")
$taskScript = @"
(function () {
  var root = '$taskJsRoot', previousDialogs = app.displayDialogs, previousDocument = app.documents.length ? app.activeDocument : null;
  var current = null;
  try {
    app.displayDialogs = DialogModes.NO;
    var formats = ['psd', 'psb'];
    for (var i = 0; i < formats.length; i++) {
      var file = new File(root + '/photoshop-edited.' + formats[i]);
      current = app.open(file);
      if (current.width.as('px') !== 1024 || current.height.as('px') !== 1024) throw Error('Dimensions changed');
      var textLayer = current.artLayers.getByName('Editable text');
      var original = current.artLayers.getByName('Hidden original');
      if (textLayer.kind !== LayerKind.TEXT || textLayer.textItem.contents !== 'Editable text') throw Error('Text not editable');
      if (original.visible) throw Error('Hidden original lost');
      textLayer.textItem.contents = 'Edited in Photoshop';
      original.visible = true;
      current.save(); current.close(SaveOptions.DONOTSAVECHANGES); current = null;
      current = app.open(file);
      if (current.artLayers.getByName('Editable text').textItem.contents !== 'Edited in Photoshop') throw Error('Text did not survive save');
      if (!current.artLayers.getByName('Hidden original').visible) throw Error('Visibility did not survive save');
      current.close(SaveOptions.DONOTSAVECHANGES); current = null;
    }
    var report = new File(root + '/photoshop-verification.json'); report.encoding = 'UTF8'; report.open('w');
    report.write('{"ok":true,"formats":["PSD","PSB"],"textEditable":true,"hiddenOriginal":true,"reopenAfterEdit":true,"photoshopVersion":"' + app.version + '"}'); report.close();
    return 'PASS';
  } finally {
    if (current) current.close(SaveOptions.DONOTSAVECHANGES);
    app.displayDialogs = previousDialogs;
    if (previousDocument) try { app.activeDocument = previousDocument; } catch (_) {}
  }
})();
"@
$taskScriptPath = Join-Path $taskRoot 'photoshop-verify.jsx'
[IO.File]::WriteAllText($taskScriptPath, $taskScript, [Text.UTF8Encoding]::new($false))
$taskWorker = Start-Job -ArgumentList $taskScriptPath -ScriptBlock {
    param($scriptPath)
    $ErrorActionPreference = 'Stop'
    $taskApp = $null
    for ($attempt = 0; $attempt -lt 6; $attempt++) {
        try {
            $taskApp = New-Object -ComObject Photoshop.Application
            $null = $taskApp.Version
            break
        } catch {
            if ($_.Exception.HResult -ne -2147417846 -or $attempt -eq 5) { throw }
            Start-Sleep -Milliseconds 1000
        }
    }
    $taskApp.DoJavaScriptFile($scriptPath)
}
try {
    $taskDone = Wait-Job -Job $taskWorker -Timeout 90
    if (!$taskDone) { Stop-Job $taskWorker; throw 'Photoshop COM timed out. Do not repeat automatically; inspect the test report first.' }
    Receive-Job -Job $taskWorker -ErrorAction Stop
    Get-Content -LiteralPath (Join-Path $taskRoot 'photoshop-verification.json') -Raw
} finally { Remove-Job -Job $taskWorker -Force }
