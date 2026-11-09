import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { artifactInfo, onlineNames, payloadUrl, ONLINE_LIMIT, validateOnlineManifest } from './online-release.mjs';
const require = createRequire(import.meta.url), builderRequire = createRequire(require.resolve('electron-builder'));
const libRequire = createRequire(builderRequire.resolve('app-builder-lib'));
const { getMakeNsisPath, getNsisPluginsPath } = libRequire('./toolsets/windows.js');
const { nsisTemplatesDir } = libRequire('./targets/nsis/nsisUtil.js');
const { load } = createRequire(require.resolve('electron-updater'))('js-yaml');
const exec = promisify(execFile);
const escapeNsis = value => String(value).replaceAll('$', '$$').replaceAll('"', '$\\"');
export async function compileNsis(source, defines) {
  const compiler = await getMakeNsisPath();
  return exec(compiler.path, ['-V2', ...Object.entries(defines).map(([key, value]) => `-D${key}=${escapeNsis(value)}`), source], { env: { ...process.env, ...compiler.env }, windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
}
export async function buildOnlineInstaller({ directory = 'release', output = directory, version, payload, url, sandbox = false } = {}) {
  directory = path.resolve(directory); output = path.resolve(output);
  if (!version) version = load(await readFile(path.join(directory, 'latest.yml'), 'utf8')).version;
  const names = onlineNames(version);
  const offline = await artifactInfo(payload || path.join(directory, names.offline));
  const targetUrl = url || payloadUrl(version);
  if (url && (!sandbox || !/^http:\/\/127\.0\.0\.1:\d+\//.test(url))) throw Error('Only isolated sandbox builds may override the pinned release URL');
  await mkdir(output, { recursive: true });
  const installerPath = path.join(output, sandbox ? names.online.replace('-Online-', '-Sandbox-Online-') : names.online);
  await compileNsis(path.resolve('scripts/online-installer.nsi'), {
    OUT_FILE: installerPath, APP_ICON: path.resolve('public/twin-stars.ico'), APP_VERSION: version,
    NUMERIC_VERSION: version.split('-')[0], PAYLOAD_MB: (offline.size / 1_000_000).toFixed(1),
    PAYLOAD_URL: targetUrl, PAYLOAD_SHA512: Buffer.from(offline.sha512, 'base64').toString('hex').toUpperCase(),
    PLUGIN_DIR: path.join(await getNsisPluginsPath(), 'x86-unicode'), STDUTILS: path.join(nsisTemplatesDir, 'include/StdUtils.nsh'),
  });
  const installer = await artifactInfo(installerPath);
  if (installer.size > ONLINE_LIMIT) throw Error('Online installer exceeds 50 MB');
  const manifest = { schemaVersion: 1, version, payloadUrl: targetUrl, payload: offline, installer };
  if (!sandbox) validateOnlineManifest(manifest, { version, offline, online: installer });
  await writeFile(path.join(output, 'online-installer.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(JSON.stringify(await buildOnlineInstaller({ directory: process.argv[2] || 'release', output: process.argv[3] || process.argv[2] || 'release' }), null, 2));
}
