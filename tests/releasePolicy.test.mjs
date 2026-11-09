import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { assertNewerVersion, validateRelease, validateManifest } from '../scripts/release-policy.mjs';
const require = createRequire(import.meta.url);
const { load } = createRequire(require.resolve('electron-updater'))('js-yaml');

describe('explicit release policy', () => {
  it('rejects stale manifests, mismatched notes and corrupt installers before publication', () => {
    const data = Buffer.from('test installer');
    const sha512 = createHash('sha512').update(data).digest('base64');
    const expected = { data, version: '0.1.45', notes: '- 修复保存', installer: 'Studio-0.1.45-Setup.exe' };
    const manifest = { version: expected.version, releaseNotes: expected.notes, path: expected.installer, sha512,
      files: [{ url: expected.installer, size: data.length, sha512 }] };
    expect(() => validateManifest(manifest, expected)).not.toThrow();
    for (const patch of [{ version: '0.1.44' }, { releaseNotes: '- 旧版本内容' }, { path: 'wrong.exe' },
      { sha512: 'bad' }, { files: [] }, { files: [{ ...manifest.files[0], size: 1 }] }])
      expect(() => validateManifest({ ...manifest, ...patch }, expected)).toThrow();
    expect(() => validateManifest(manifest, { ...expected, data: Buffer.from('corrupt') })).toThrow();
  });
  it('requires a stable version, change list, and matching tag', () => {
    expect(validateRelease('0.1.45', '- 修复保存问题', 'refs/tags/v0.1.45')).toBe('v0.1.45');
    for (const v of ['1.2.3-beta.1', 'bad', '01.2.3'])
      expect(() => validateRelease(v, '- 更新内容')).toThrow();
    expect(() => validateRelease('1.2.3', '   ')).toThrow();
    expect(() => validateRelease('1.2.3', '更新说明')).toThrow();
    expect(() => validateRelease('1.2.3', '- 修复保存', 'refs/tags/v1.2.4')).toThrow();
  });
  it('blocks duplicate and decreasing versions', () => {
    expect(() => assertNewerVersion('0.1.45', 'v0.1.44')).not.toThrow();
    expect(() => assertNewerVersion('0.2.0', 'v0.1.100')).not.toThrow();
    expect(() => assertNewerVersion('0.1.44', 'v0.1.44')).toThrow();
    expect(() => assertNewerVersion('0.1.44', 'v0.2.0')).toThrow();
    expect(() => assertNewerVersion('0.1.44', 'unknown')).toThrow();
  });
  it('ordinary pushes cannot publish and manual dispatch requires confirmation', () => {
    const workflow = load(readFileSync('.github/workflows/windows-release.yml', 'utf8'));
    expect(workflow.on.push.branches).toBeUndefined();
    expect(workflow.on.push.tags).toEqual(['v*']);
    expect(workflow.on.workflow_dispatch.inputs.confirm_release.default).toBe(false);
    expect(workflow.jobs.release.if).toContain('inputs.confirm_release == true');
    const publish = workflow.jobs.release.steps.find(step => step.run === 'node scripts/publish-release.mjs');
    expect(publish.env.RELEASE_APPROVED).toBe('true');
    const steps = workflow.jobs.release.steps;
    const archive = steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
    expect(archive['continue-on-error']).toBe(true);
    for (const step of steps.filter(step => step !== archive))
      expect(step['continue-on-error']).not.toBe(true);
    expect(steps.indexOf(archive)).toBeLessThan(steps.indexOf(publish));
  });
  it('refuses local push and publish commands before any side effects without explicit confirmation', () => {
    expect(() => execFileSync(process.execPath, ['scripts/push-release.mjs'], { stdio: 'pipe' })).toThrow();
    expect(() => execFileSync(process.execPath, ['scripts/publish-release.mjs'], {
      env: { ...process.env, RELEASE_APPROVED: '' }, stdio: 'pipe',
    })).toThrow();
  });
});
