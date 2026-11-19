import { expect, it } from 'vitest';
import { hydrateWorkspaceValues } from './workspaceHydration';
import { createWorkspaceCodec } from './workspaceCodec';
const image = 'data:image/png;base64,' + 'A'.repeat(40000);
const url = 'twin-stars://studio/material-images/' + 'a'.repeat(64) + '.png';
it('persists one original at a time, deduplicates IDs, and preserves non-image text', async () => {
  let active = 0, peak = 0;
  const events: string[] = [];
  const values = await hydrateWorkspaceValues(['a', 'b', 'a', 'text'], {
    read: async id => { events.push('read:' + id); active++; peak = Math.max(peak, active); return id === 'text' ? 'exact document text' : image; },
    persist: async () => { await new Promise(resolve => setTimeout(resolve, 1)); active--; return url; },
    remember: async id => { events.push('saved:' + id); },
  });
  expect(peak).toBe(1); expect([...values]).toEqual([['a', url], ['b', url], ['text', 'exact document text']]);
  expect(events).toEqual(['read:a', 'saved:a', 'read:b', 'saved:b', 'read:text']);
});
it('resumes durable references after an interrupted migration without reading originals again', async () => {
  const saved = new Map<string, string>(); let fail = true; const reads: string[] = [];
  const adapter = {
    cached: async (id: string) => saved.get(id),
    read: async (id: string) => { reads.push(id); return image; },
    persist: async () => { if (saved.size && fail) throw Error('disk unavailable'); return url; },
    remember: async (id: string, value: string) => { saved.set(id, value); },
  };
  await expect(hydrateWorkspaceValues(['a', 'b'], adapter)).rejects.toThrow('disk unavailable');
  expect([...saved.keys()]).toEqual(['a']); fail = false;
  expect((await hydrateWorkspaceValues(['a', 'b'], adapter)).size).toBe(2);
  expect(reads).toEqual(['a', 'b', 'b']);
});
it('does not publish failed, missing or invalid references', async () => {
  let remembered = false;
  await expect(hydrateWorkspaceValues(['a'], { read: async () => image, persist: async () => 'https://wrong.invalid', remember: async () => { remembered = true; } })).rejects.toThrow('保存未确认');
  expect(remembered).toBe(false);
  await expect(hydrateWorkspaceValues(['missing'], { read: async () => undefined })).rejects.toThrow('缺失');
});
it('roundtrips portable browser values and saves compact desktop references without changing old snapshots', async () => {
  const original = { assets: [{ url: image }], note: 'x'.repeat(40000) };
  const codec = createWorkspaceCodec(), before = await codec.prepare(original); before.commit();
  const values = await hydrateWorkspaceValues(before.values.keys(), { read: async id => before.values.get(id) });
  expect(createWorkspaceCodec().restore(before.record, values)).toEqual(original);
  const compact = await hydrateWorkspaceValues(before.values.keys(), { read: async id => before.values.get(id), persist: async () => url });
  const loaded = codec.restore(before.record, compact) as typeof original;
  expect(loaded.assets[0].url).toBe(url);
  const after = await codec.prepare(loaded); after.commit();
  expect([...after.values.values()]).not.toContain(image);
  expect(createWorkspaceCodec().restore(before.record, before.values)).toEqual(original);
});
