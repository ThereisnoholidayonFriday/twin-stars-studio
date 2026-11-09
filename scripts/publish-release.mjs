import { readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from 'node:module';
import { readRelease, assertNewerVersion, releaseRepository, validateManifest } from './release-policy.mjs';
import { artifactInfo, onlineNames, validateOnlineManifest } from './online-release.mjs';
const requireUpdater = createRequire(import.meta.resolve('electron-updater'));
const { load } = requireUpdater('js-yaml');
const repository = releaseRepository;
if (process.env.RELEASE_APPROVED !== 'true')
  throw new Error('发布未获明确触发；请使用 release:push 或确认手动发布工作流。');
const token = process.env.GH_TOKEN;
if (!token)
  throw new Error(
    "Missing RELEASE_TOKEN Actions secret. Set a fine-grained token for the public releases repository with Contents read/write permission.",
  );
const { version, tag, notes: releaseNotes } = await readRelease();
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};
const api = `https://api.github.com/repos/${repository}`;
async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...headers, ...options.headers },
  });
  if (!response.ok)
    throw new Error(`GitHub release request failed: HTTP ${response.status}`);
  return response.status === 204 ? null : response.json();
}
const names = (await readdir("release")).filter(
  (name) =>
      name.endsWith(".exe") && name.includes(`-${version}-`) &&
    name.includes("Setup") &&
    !name.includes("__uninstaller"),
);
const expectedNames = onlineNames(version);
if (names.length !== 2 || !names.includes(expectedNames.offline) || !names.includes(expectedNames.online))
  throw new Error("Expected the exact offline and online Windows installers");
const installer = expectedNames.offline;
const installerData = await readFile(`release/${installer}`);
const manifest = load(await readFile('release/latest.yml', 'utf8'));
validateManifest(manifest, { version, notes: releaseNotes, installer, data: installerData });
const offlineInfo = await artifactInfo(`release/${installer}`), onlineInfo = await artifactInfo(`release/${expectedNames.online}`);
const onlineManifest = JSON.parse(await readFile('release/online-installer.json', 'utf8'));
validateOnlineManifest(onlineManifest, { version, offline: offlineInfo, online: onlineInfo });
const downloadRoot = `https://github.com/${repository}/releases/download/${tag}`;
const releaseBody = `## 安装方式\n\n- [联网安装包（${(onlineInfo.size / 1_000_000).toFixed(2)} MB）](${downloadRoot}/${onlineInfo.name})：安装时下载约 ${(offlineInfo.size / 1_000_000).toFixed(1)} MB 完整程序，校验后安装。\n- [完整离线安装包](${downloadRoot}/${installer})：适合离线安装或网络受限环境。\n\n两者安装相同版本，全部功能保留。联网安装器减小首次下载的文件，不减少完整下载量或安装占用。\n\n## 本次更新\n\n${releaseNotes}`;
await writeFile(
  "release/SHA256SUMS.txt",
  `${createHash("sha256").update(installerData).digest("hex")}  ${installer}\n${onlineInfo.sha256}  ${onlineInfo.name}\n`,
);
// Check all required assets before making a release visible to existing installs.
const files = [
  installer,
  expectedNames.online,
  'online-installer.json',
  `${installer}.blockmap`,
  "latest.yml",
  "SHA256SUMS.txt",
];
for (const name of files) await readFile(`release/${name}`);
const lookup = await fetch(`${api}/releases/tags/${tag}`, { headers });
let release;
if (lookup.ok) {
  release = await lookup.json();
  if (!release.draft) {
    console.log(`${tag} is already published; immutable release retained.`);
    process.exit(0);
  }
} else if (lookup.status === 404) {
  release = null;
} else throw new Error(`Cannot inspect release: HTTP ${lookup.status}`);
const latest = await fetch(`${api}/releases/latest`, { headers });
if (latest.ok) assertNewerVersion(version, (await latest.json()).tag_name);
else if (latest.status !== 404) throw new Error(`Cannot inspect latest release: HTTP ${latest.status}`);
if (!release) {
  release = await request(`${api}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      name: `Twin Stars Studio ${version}`,
      draft: true,
      prerelease: false,
      body: releaseBody,
    }),
  });
}
for (const name of files) {
  const existing = release.assets?.find((asset) => asset.name === name);
  if (existing)
    await request(`${api}/releases/assets/${existing.id}`, {
      method: "DELETE",
    });
  const body =
    name === installer ? installerData : await readFile(`release/${name}`);
  await request(
    `https://uploads.github.com/repos/${repository}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body,
    },
  );
}
await request(`${api}/releases/${release.id}`, {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ draft: false, make_latest: "true", body: releaseBody }),
});
console.log(`Published https://github.com/${repository}/releases/tag/${tag}`);
