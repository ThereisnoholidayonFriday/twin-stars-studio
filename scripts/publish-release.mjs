import { readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const repository = "ThereisnoholidayonFriday/twin-stars-studio-releases";
const token = process.env.GH_TOKEN;
if (!token)
  throw new Error(
    "Missing RELEASE_TOKEN Actions secret. Set a fine-grained token for the public releases repository with Contents read/write permission.",
  );
const pkg = JSON.parse(await readFile("package.json", "utf8")),
  tag = `v${pkg.version}`;
const releaseNotes = (await readFile("docs/release-notes.md", "utf8")).trim();
if (!releaseNotes) throw new Error("Release notes must not be empty");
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
      name.endsWith(".exe") && name.includes(`-${pkg.version}-`) &&
    name.includes("Setup") &&
    !name.includes("__uninstaller"),
);
if (names.length !== 1)
  throw new Error("Expected exactly one Windows installer");
const installer = names[0];
const installerData = await readFile(`release/${installer}`);
await writeFile(
  "release/SHA256SUMS.txt",
  `${createHash("sha256").update(installerData).digest("hex")}  ${installer}\n`,
);
// Check all required assets before making a release visible to existing installs.
const files = [
  installer,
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
  release = await request(`${api}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      name: `Twin Stars Studio ${pkg.version}`,
      draft: true,
      prerelease: false,
      body: releaseNotes,
    }),
  });
} else throw new Error(`Cannot inspect release: HTTP ${lookup.status}`);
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
  body: JSON.stringify({ draft: false, make_latest: "true", body: releaseNotes }),
});
console.log(`Published https://github.com/${repository}/releases/tag/${tag}`);
