import { describe, expect, it } from 'vitest';
import { createWorkspaceCodec, workspaceValueIds } from './workspaceCodec';
const original = 'data:image/png;base64,' + 'A'.repeat(100_000);
describe('workspace disk representation', () => {
  it('persists in-place edits after both commit and hydration', async () => {
    const codec = createWorkspaceCodec(), state = { child: { name: 'before', image: original } };
    const first = await codec.prepare(state); first.commit();
    state.child.name = 'after';
    const second = await codec.prepare(state); second.commit();
    expect(second.pending.size).toBe(0);
    const loaded = codec.restore(second.record, first.pending) as typeof state;
    expect(loaded.child.name).toBe('after');
    loaded.child.name = 'after reload';
    const third = await codec.prepare(loaded);
    expect(createWorkspaceCodec().restore(third.record, first.pending)).toEqual(loaded);
  });
  it('stores repeated original bytes once and writes only metadata on movement', async () => {
    const codec = createWorkspaceCodec();
    const asset = { id: 'asset', url: original }, nodes = [{ data: { url: original }, position: { x: 0, y: 0 } }];
    const state = { version: 1, assets: [asset], nodes, canvases: [{ nodes }] };
    const first = await codec.prepare(state);
    expect(first.pending.size).toBe(1);
    expect(JSON.stringify(first.record).length).toBeLessThan(1000);
    first.commit();
    const moved = { ...state, viewport: { x: 20, y: 30, zoom: 0.5 } };
    const next = await codec.prepare(moved);
    expect(next.pending.size).toBe(0);
    const restored = createWorkspaceCodec().restore(structuredClone(next.record), first.pending) as typeof moved;
    expect(restored).toEqual(moved);
    expect(restored.nodes).toBe(restored.canvases[0].nodes);
    expect(restored.assets[0].url).toBe(original);
  });
  it('retries aborted snapshots without dangling cached references', async () => {
    const codec = createWorkspaceCodec(), child = { image: original };
    const failed = await codec.prepare({ child });
    const failedIds = workspaceValueIds(failed.record);
    failed.abort();
    const retry = await codec.prepare({ child, changed: true });
    expect(retry.pending.size).toBe(1);
    expect([...workspaceValueIds(retry.record)].some(id => failedIds.has(id))).toBe(false);
    expect(createWorkspaceCodec().restore(retry.record, retry.pending)).toEqual({ child, changed: true });
  });
  it('reuses committed values after loading and keeps backups independent', async () => {
    const originalCodec = createWorkspaceCodec(), first = await originalCodec.prepare({ image: original });
    first.commit();
    const codec = createWorkspaceCodec(), loaded = codec.restore(first.record, first.pending) as object;
    const next = await codec.prepare({ ...loaded, viewport: { x: 5 } });
    expect(next.pending.size).toBe(0);
    next.commit();
    const removed = await codec.prepare({ image: null });
    removed.commit();
    expect(createWorkspaceCodec().restore(first.record, first.pending)).toEqual({ image: original });
  });
  it('escapes literal marker objects and preserves cycles, undefined and binary values', async () => {
    const state: Record<string, unknown> = {
      literal: { __twin_stars_storage__: 'value', id: 'not-a-reference', text: original },
      nested: { __twin_stars_storage__: 'literal', entries: { foo: original } },
      empty: undefined, date: new Date('2026-11-06'), bytes: new Uint8Array([1, 2]),
    };
    state.self = state;
    const prepared = await createWorkspaceCodec().prepare(state);
    const restored = createWorkspaceCodec().restore(structuredClone(prepared.record), prepared.pending) as typeof state;
    expect(restored).toEqual(state);
    expect(restored.self).toBe(restored);
    expect(Object.hasOwn(restored, 'empty')).toBe(true);
  });
  it('fails closed on missing values and unknown formats', async () => {
    const codec = createWorkspaceCodec(), prepared = await codec.prepare({ image: original });
    expect(() => codec.restore(prepared.record, new Map())).toThrow('记录缺失');
    expect(() => codec.restore({ ...prepared.record, storageFormat: 3 } as never, prepared.pending)).toThrow('存储版本');
  });
  it('exports the full original state without internal references', async () => {
    const state = { url: original, prompt: '长提示词'.repeat(20_000) };
    const prepared = await createWorkspaceCodec().prepare(state);
    const loaded = createWorkspaceCodec().restore(prepared.record, prepared.pending);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(state));
    expect(JSON.stringify(loaded)).not.toContain('__twin_stars_storage__');
  });
});
