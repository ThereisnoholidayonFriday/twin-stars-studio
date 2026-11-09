import { it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomic, read, hash, pendingWrites, retryPending } from '../desktop/service-storage.cjs';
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
  expect(await read(file)).toEqual({ n: 0 }); spy.mockRestore();
  await expect(atomic(file, { n: 2 })).rejects.toMatchObject({ category: 'storage', code: 'SAVE_PENDING' });
  expect(await pendingWrites(path.dirname(file))).toHaveLength(1);
  await retryPending(file); expect(await read(file)).toEqual({ n: 1 });
  await atomic(file, { n: 2 }); expect(await read(file)).toEqual({ n: 2 });
});
it('refuses to restore an old pending result over a newer external commit', async () => {
  const file = await target(); await atomic(file, { n: 0 });
  const spy = vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(Error('lock'), { code: 'EBUSY' }));
  await expect(atomic(file, { n: 1 })).rejects.toMatchObject({ recoverable: true }); spy.mockRestore();
  await fs.writeFile(file, JSON.stringify({ n: 99 }));
  await expect(retryPending(file)).rejects.toMatchObject({ code: 'SAVE_CONFLICT' });
  expect(await read(file)).toEqual({ n: 99 }); expect(await pendingWrites(path.dirname(file))).toHaveLength(1);
});
it('does not label a pre-write filesystem failure as application authorization', async () => {
  const file = await target(); vi.spyOn(fs, 'mkdir').mockRejectedValue(Object.assign(Error('private path'), { code: 'ENOSPC' }));
  await expect(atomic(file, { n: 1 })).rejects.toMatchObject({ category: 'storage', stage: 'prepare', recoverable: false, code: 'ENOSPC' });
});
it.each(['write', 'sync'])('removes only its incomplete recovery journal after journal %s fails, retaining original and result bytes', async stage => {
  const file = await target(); await atomic(file, { n: 0 });
  const open = fs.open.bind(fs);
  vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(Error('locked'), { code: 'EPERM' }));
  vi.spyOn(fs, 'open').mockImplementation(async (name, ...args) => {
    const handle = await open(name, ...args);
    if (name !== file + '.pending-write.json') return handle;
    return {
      writeFile: async bytes => { await handle.writeFile(stage === 'write' ? '{"version":' : bytes); if (stage === 'write') throw Object.assign(Error('disk full'), { code: 'ENOSPC' }); },
      sync: async () => { throw Object.assign(Error('sync failed'), { code: 'ENOSPC' }); },
      close: () => handle.close(),
    };
  });
  await expect(atomic(file, { n: 1 })).rejects.toMatchObject({ category: 'storage', recoverable: false });
  vi.restoreAllMocks();
  expect(await read(file)).toEqual({ n: 0 });
  expect(await pendingWrites(path.dirname(file))).toEqual([]);
  const retained = (await fs.readdir(path.dirname(file))).filter(name => name.endsWith('.tmp'));
  expect(retained).toHaveLength(1); expect(await read(path.join(path.dirname(file), retained[0]))).toEqual({ n: 1 });
  // Once storage works again, no corrupt journal prevents the safe write path.
  await atomic(file, { n: 2 }); expect(await read(file)).toEqual({ n: 2 });
});
it('does not remove a recovery journal claimed by another writer', async () => {
  const file = await target(); await atomic(file, { n: 0 });
  const other = file + '.other-writer.tmp', bytes = JSON.stringify({ n: 9 });
  await fs.writeFile(other, bytes);
  const record = { version: 1, temp: path.basename(other), baseHash: hash(await fs.readFile(file)), contentHash: hash(bytes), code: 'EPERM' };
  const open = fs.open.bind(fs);
  vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(Error('locked'), { code: 'EPERM' }));
  vi.spyOn(fs, 'open').mockImplementation(async (name, ...args) => {
    if (name === file + '.pending-write.json') { await fs.writeFile(name, JSON.stringify(record)); throw Object.assign(Error('already claimed'), { code: 'EEXIST' }); }
    return open(name, ...args);
  });
  await expect(atomic(file, { n: 1 })).rejects.toMatchObject({ recoverable: false });
  vi.restoreAllMocks();
  expect(await read(file + '.pending-write.json')).toEqual(record);
  expect(await read(file)).toEqual({ n: 0 });
  await retryPending(file); expect(await read(file)).toEqual({ n: 9 });
});
