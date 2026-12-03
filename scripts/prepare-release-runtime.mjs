import { readFile, mkdir, stat } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';

const manifest = JSON.parse(await readFile('scripts/runtime-bundle.json', 'utf8'));
const archive = 'build-cache/studio-runtime-v1.zip';
const hashFile = async file => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};
await mkdir('build-cache', { recursive: true });
if (!await stat(archive).catch(() => null) || await hashFile(archive) !== manifest.sha256) {
  if (!process.env.GH_TOKEN) throw new Error('A repository read token is required to restore the pinned runtime.');
  const headers = { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' };
  const release = await fetch(`https://api.github.com/repos/${manifest.repository}/releases/tags/${manifest.tag}`, { headers });
  if (!release.ok) throw new Error(`Runtime release lookup failed: HTTP ${release.status}`);
  const asset = (await release.json()).assets.find(asset => asset.name === manifest.asset);
  if (!asset || asset.size !== manifest.size) throw new Error('Pinned runtime asset is missing or has changed.');
  const response = await fetch(`https://api.github.com/repos/${manifest.repository}/releases/assets/${asset.id}`, {
    headers: { ...headers, Accept: 'application/octet-stream' },
  });
  if (!response.ok || !response.body) throw new Error(`Runtime download failed: HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(archive));
}
if ((await stat(archive)).size !== manifest.size || await hashFile(archive) !== manifest.sha256)
  throw new Error('Runtime checksum mismatch; packaging stopped.');
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$runtimeRoot = [System.IO.Path]::GetFullPath('resources/runtime/libreoffice')
$runtimeArchive = [System.IO.Compression.ZipFile]::OpenRead([System.IO.Path]::GetFullPath('build-cache/studio-runtime-v1.zip'))
try {
  foreach ($entry in $runtimeArchive.Entries) {
    $relative = $entry.FullName.Replace('\\', '/')
    if (-not $relative.StartsWith('runtime/libreoffice/')) { continue }
    $destination = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($runtimeRoot, $relative.Substring('runtime/libreoffice/'.Length)))
    if ($destination -ne $runtimeRoot -and -not $destination.StartsWith($runtimeRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Runtime entry escaped its directory' }
    if ($entry.Name -eq '') { [System.IO.Directory]::CreateDirectory($destination) | Out-Null; continue }
    [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($destination)) | Out-Null
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $true)
  }
} finally { $runtimeArchive.Dispose() }`], { stdio: 'inherit', windowsHide: true });
if (!await stat('resources/runtime/libreoffice/program/soffice.exe').catch(()=>null)) throw new Error('Pinned Office reader missing');
console.log('Pinned Office reader restored and verified; only the Office reader is packaged.');
