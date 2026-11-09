import { it, expect } from 'vitest';
import { validateOnlineManifest, payloadUrl, onlineNames, ONLINE_LIMIT } from '../scripts/online-release.mjs';
const version = '1.2.3', names = onlineNames(version);
const offline = { name: names.offline, size: 620000000, sha256: 'payload-hash', sha512: 'payload-sha512' };
const online = { name: names.online, size: 323391, sha256: 'bootstrap-hash', sha512: 'bootstrap-sha512' };
const manifest = { schemaVersion: 1, version, payloadUrl: payloadUrl(version), payload: offline, installer: online };
it('binds a sub-50 MB bootstrap to its exact versioned public payload', () => {
  expect(() => validateOnlineManifest(manifest, { version, offline, online })).not.toThrow();
  expect(payloadUrl(version)).toBe('https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/download/v1.2.3/Twin-Stars-Studio-1.2.3-x64-Setup.exe');
});
it('rejects stale, redirected, corrupt, mismatched and oversized online artifacts', () => {
  for (const patch of [{ version: '1.2.2' }, { payloadUrl: 'http://127.0.0.1/payload' }, { payload: { ...offline, sha512: 'corrupt' } }, { installer: { ...online, sha256: 'corrupt' } }])
    expect(() => validateOnlineManifest({ ...manifest, ...patch }, { version, offline, online })).toThrow();
  const tooBig = { ...online, size: ONLINE_LIMIT + 1 };
  expect(() => validateOnlineManifest({ ...manifest, installer: tooBig }, { version, offline, online: tooBig })).toThrow();
  expect(() => onlineNames('../escape')).toThrow();
});
