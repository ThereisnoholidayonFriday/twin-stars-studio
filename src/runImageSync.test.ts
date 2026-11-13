import { expect, it, vi } from 'vitest';
import { createRunImageSync, imageDataSha256, type RunImage } from './runImageSync';
import type { Asset } from './types';
const image = (id: string, revision = 'a'): RunImage => ({ assetId: id, attemptId: `attempt-${id}`, sha256: revision.repeat(64) });
function fixture() {
  let assets: Asset[] = [];
  const events: string[] = [];
  const deps = {
    current: () => assets,
    load: vi.fn(async (item: RunImage) => { events.push('load:' + item.assetId); return item.sha256; }),
    dimensions: vi.fn(async () => ({ width: 1200, height: 1200 })),
    hash: vi.fn(async (url: string) => url),
    persist: vi.fn(async (asset: Asset) => { events.push('save:' + asset.name); assets = [...assets.filter(old => old.id !== asset.id), asset]; }),
  };
  return { deps, events, sync: createRunImageSync('R', deps) };
}
it('durably saves A before reading B, isolates B read failure, and still saves C', async () => {
  const { deps, sync, events } = fixture(); deps.load.mockImplementation(async item => { events.push('load:' + item.assetId); if (item.assetId === 'B') throw new Error('unreadable'); return item.sha256; });
  const errors = await sync.sync(['A', 'B', 'C'].map(id => image(id)));
  expect(events).toEqual(['load:A', 'save:A', 'load:B', 'load:C', 'save:C']);
  expect(errors).toEqual([{ assetId: 'B', attemptId: 'attempt-B', message: 'unreadable' }]);
  deps.load.mockImplementation(async item => item.sha256);
  expect(await sync.sync(['A', 'B', 'C'].map(id => image(id)))).toEqual([]);
  expect(deps.load.mock.calls.map(([item]) => item.assetId)).toEqual(['A', 'B', 'C', 'B']);
  expect(deps.current()).toHaveLength(3);
});

it('write failure retries only the staged save without fetching or generating again', async () => {
  const { deps, sync } = fixture(); const save = deps.persist.getMockImplementation()!;
  deps.persist.mockImplementationOnce(async () => { throw new Error('disk full'); }).mockImplementation(save);
  expect(await sync.sync([image('A'), image('C')])).toHaveLength(1);
  expect(deps.current().map(asset => asset.name)).toEqual(['C']);
  expect(await sync.sync([image('A'), image('C')])).toEqual([]);
  expect(deps.load).toHaveBeenCalledTimes(2); expect(deps.persist).toHaveBeenCalledTimes(3);
});

it('rejects hash mismatch and only replaces same-attempt content when the new binding verifies', async () => {
  const { deps, sync } = fixture(); await sync.sync([image('A')]);
  deps.hash.mockResolvedValueOnce('c'.repeat(64));
  expect(await sync.sync([image('A', 'b')])).toHaveLength(1);
  expect(deps.current()[0].runImage?.sha256).toBe('a'.repeat(64));
  expect(await sync.sync([image('A', 'b')])).toEqual([]);
  expect(deps.current()).toHaveLength(1); expect(deps.current()[0].runImage?.sha256).toBe('b'.repeat(64));
});

it('waits for each durable commit, and concurrent callers do not duplicate reads', async () => {
  const { deps, sync } = fixture(); let commit!: () => void;
  const save = deps.persist.getMockImplementation()!;
  deps.persist.mockImplementationOnce(async asset => { await new Promise<void>(resolve => { commit = resolve; }); await save(asset); });
  const first = sync.sync([image('A'), image('B')]); const second = sync.sync([image('A'), image('B')]);
  await vi.waitFor(() => expect(commit).toBeTypeOf('function'));
  expect(deps.load).toHaveBeenCalledTimes(1); commit(); await Promise.all([first, second]);
  expect(deps.load).toHaveBeenCalledTimes(2); expect(deps.current()).toHaveLength(2);
});

it('hashes original image bytes without fetching remote data', async () => {
  expect(await imageDataSha256('data:image/png;base64,aGVsbG8=')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  await expect(imageDataSha256('https://example.test/a.png')).rejects.toThrow('原始图片');
});
