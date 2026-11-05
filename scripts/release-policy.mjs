import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const releaseRepository = 'ThereisnoholidayonFriday/twin-stars-studio-releases';
export function validateRelease(version, notes, ref = '') {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw new Error('发布版本必须是正式版本号，例如 0.1.45。');
  if (!notes.trim() || !/^\s*[-*] +\S.+/m.test(notes))
    throw new Error('请在 docs/release-notes.md 中逐项填写本次更新内容。');
  if (ref.startsWith('refs/tags/') && ref !== `refs/tags/v${version}`)
    throw new Error('发布标签必须与 package.json 的版本号一致。');
  return `v${version}`;
}
export function assertNewerVersion(version, previous) {
  const a = version.replace(/^v/, '').split('.').map(Number);
  const b = previous.replace(/^v/, '').split('.').map(Number);
  if (a.length !== 3 || b.length !== 3 || [...a, ...b].some(n => !Number.isSafeInteger(n) || n < 0))
    throw new Error('无法比较发布版本号。');
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return;
    if (a[i] < b[i]) break;
  }
  throw new Error(`新版本 ${version} 必须高于已发布版本 ${previous}。`);
}
export async function readRelease() {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const notes = (await readFile('docs/release-notes.md', 'utf8')).trim();
  return { version, notes, tag: validateRelease(version, notes, process.env.GITHUB_REF) };
}
export function validateManifest(manifest, { version, notes, installer, data }) {
  const sha512 = createHash('sha512').update(data).digest('base64');
  const entry = manifest?.files?.find(file => file.url === installer);
  if (manifest?.version !== version || manifest?.path !== installer ||
      manifest?.sha512 !== sha512 || entry?.sha512 !== sha512 ||
      entry?.size !== data.length || typeof manifest?.releaseNotes !== 'string' ||
      manifest.releaseNotes.trim() !== notes.trim())
    throw new Error('更新清单的版本、安装包、校验值或更新说明不一致，拒绝发布。');
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { tag } = await readRelease();
  console.log(`Validated release ${tag}`);
}
