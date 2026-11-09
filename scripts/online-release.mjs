import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { releaseRepository } from './release-policy.mjs';
export const ONLINE_LIMIT = 50_000_000;
export function onlineNames(version) {
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) throw Error('Invalid online installer version');
  const prefix = `Twin-Stars-Studio-${version}-x64`;
  return { offline: `${prefix}-Setup.exe`, online: `${prefix}-Online-Setup.exe` };
}
export function payloadUrl(version) {
  return `https://github.com/${releaseRepository}/releases/download/v${version}/${onlineNames(version).offline}`;
}
export async function artifactInfo(file) {
  const sha256 = createHash('sha256'), sha512 = createHash('sha512');
  for await (const chunk of createReadStream(file)) { sha256.update(chunk); sha512.update(chunk); }
  return { name: path.basename(file), size: (await stat(file)).size, sha256: sha256.digest('hex'), sha512: sha512.digest('base64') };
}
export function validateOnlineManifest(manifest, { version, offline, online }) {
  const names = onlineNames(version);
  if (manifest?.schemaVersion !== 1 || manifest.version !== version || manifest.payloadUrl !== payloadUrl(version) ||
      offline.name !== names.offline || online.name !== names.online || online.size <= 0 || online.size > ONLINE_LIMIT ||
      JSON.stringify(manifest.payload) !== JSON.stringify(offline) || JSON.stringify(manifest.installer) !== JSON.stringify(online))
    throw Error('联网安装包版本、下载地址、校验值或 50 MB 大小上限不一致，拒绝发布。');
}
