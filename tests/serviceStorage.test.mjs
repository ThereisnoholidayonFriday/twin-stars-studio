import { it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomic, read } from '../desktop/service-storage.cjs';
const dirs = [];
async function target() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atomic-')); dirs.push(dir); return path.join(dir, 'state.json'); }
afterEach(async () => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
it('serializes concurrent checkpoint writes in invocation order', async () => {
  const file = await target(); await Promise.all(Array.from({ length: 40 }, (_, n) => atomic(file, { n })));
  expect(await read(file)).toEqual({ n: 39 }); expect(await fs.readdir(path.dirname(file))).toEqual(['state.json']);
});
it('recovers a transient Windows lock without deleting the saved checkpoint', async () => {
  const file = await target(); await atomic(file, { n: 0 }); const rename = fs.rename.bind(fs);
  let calls = 0;
  vi.spyOn(fs, 'rename').mockImplementation(async (...args) => { if (++calls < 3) { expect(await read(file)).toEqual({ n: 0 }); throw Object.assign(Error('private path'), { code: 'EPERM' }); } return rename(...args); });
  await atomic(file, { n: 1 }); expect(calls).toBe(3); expect(await read(file)).toEqual({ n: 1 });
});
it('bounds permanent failures, hides paths, retains the old file and permits retry', async () => {
  const file = await target(); await atomic(file, { n: 0 });
  const spy = vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(Error('private path'), { code: 'EACCES' }));
  await expect(atomic(file, { n: 1 })).rejects.toThrow('原文件已保留'); expect(spy).toHaveBeenCalledTimes(6);
  expect(await read(file)).toEqual({ n: 0 }); spy.mockRestore(); await atomic(file, { n: 2 }); expect(await read(file)).toEqual({ n: 2 });
});
