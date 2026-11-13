import { expect, it } from 'vitest';
import { currentRunAssetStatus } from './projectCoordinator';
import type { Asset } from './types';
it('withdraws approval from superseded and newly unreviewed versions without touching unrelated images', () => {
  const asset = { id: 'skill-old', status: 'approved' } as Asset;
  const current = [{ attemptId: 'new', reviewed: false }];
  expect(currentRunAssetStatus(asset, current)).toBe('pending');
  expect(currentRunAssetStatus({ ...asset, id: 'skill-new' }, current)).toBe('pending');
  expect(currentRunAssetStatus({ ...asset, id: 'skill-new' }, [{ attemptId: 'new', reviewed: true }])).toBe('approved');
  expect(currentRunAssetStatus({ ...asset, id: 'user-image' }, current)).toBe('approved');
});
it('does not approve the old bytes after a current-attempt hash changes', () => {
  const asset = { id: 'skill-A', status: 'approved', runImage: { runId: 'R', attemptId: 'A', sha256: 'old' } } as Asset;
  expect(currentRunAssetStatus(asset, [{ attemptId: 'A', reviewed: true, sha256: 'new' }])).toBe('pending');
  expect(currentRunAssetStatus(asset, [{ attemptId: 'A', reviewed: true, sha256: 'old' }])).toBe('approved');
});
