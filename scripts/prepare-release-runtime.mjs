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
// CI installs PowerShell 7; avoid Windows PowerShell loading an incompatible Archive module.
execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command',
  "$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath 'build-cache/studio-runtime-v1.zip' -DestinationPath 'resources' -Force"], { stdio: 'inherit', windowsHide: true });
execFileSync(process.execPath, ['scripts/verify-skill-runtime.mjs'], { stdio: 'inherit' });
console.log('Pinned desktop runtime restored and verified.');
