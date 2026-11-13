import { afterEach, expect, it, vi } from 'vitest';
import { createRunSubscriptions } from './runSubscription';
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
afterEach(() => vi.useRealTimers());

it('coalesces four consumers and in-flight invalidations; clears communication errors on success', async () => {
  vi.useFakeTimers(); const reads = [deferred<any>(), deferred<any>(), deferred<any>()];
  const fetch = vi.fn().mockImplementation(() => reads[fetch.mock.calls.length - 1].promise);
  let event!: (event: { id?: string }) => void; const unobserve = vi.fn();
  const registry = createRunSubscriptions(fetch, listener => { event = listener; return unobserve; });
  const snapshots: any[] = [], stops = Array.from({ length: 4 }, () => registry.subscribe('R', value => snapshots.push(value)));
  expect(fetch).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 30; i++) event({ id: 'R' });
  await vi.advanceTimersByTimeAsync(10000); expect(fetch).toHaveBeenCalledTimes(1);
  reads[0].reject(new Error('offline')); await vi.advanceTimersByTimeAsync(0);
  expect(snapshots.at(-1).error).toBe('offline'); expect(fetch).toHaveBeenCalledTimes(2);
  reads[1].resolve({ id: 'R', status: 'paused', failure: { kind: 'validation' } }); await vi.advanceTimersByTimeAsync(0);
  expect(snapshots.at(-1).error).toBe(''); expect(snapshots.at(-1).run.failure.kind).toBe('validation');
  await vi.advanceTimersByTimeAsync(5000); expect(fetch).toHaveBeenCalledTimes(3);
  stops.forEach(stop => stop()); reads[2].resolve({ id: 'R', status: 'running' }); await vi.advanceTimersByTimeAsync(10000);
  expect(fetch).toHaveBeenCalledTimes(3); expect(unobserve).toHaveBeenCalledTimes(1);
});

it('does not overwrite a control result with an older read and isolates run invalidation', async () => {
  vi.useFakeTimers(); const old = deferred<any>(), fresh = deferred<any>();
  const fetch = vi.fn().mockImplementationOnce(() => old.promise).mockImplementationOnce(() => Promise.resolve({ id: 'B' })).mockImplementationOnce(() => fresh.promise);
  const registry = createRunSubscriptions(fetch, () => undefined); const seen: any[] = [];
  const stopA = registry.subscribe('A', value => seen.push(value)); const stopB = registry.subscribe('B', () => {});
  registry.publish('A', { id: 'A', status: 'paused' }); old.resolve({ id: 'A', status: 'running' });
  await vi.advanceTimersByTimeAsync(0); expect(seen.at(-1).run.status).toBe('paused'); expect(fetch.mock.calls.filter(([id]) => id === 'B')).toHaveLength(1);
  fresh.resolve({ id: 'A', status: 'paused', workerActive: false }); await vi.advanceTimersByTimeAsync(0);
  expect(seen.at(-1).run.workerActive).toBe(false); stopA(); stopB();
});

it('remount reads fresh and never reuses a stopped project snapshot', async () => {
  const fetch = vi.fn().mockResolvedValue({ id: 'A' }), registry = createRunSubscriptions(fetch, () => undefined);
  const a = registry.subscribe('A', () => {}); await Promise.resolve(); a();
  const b = registry.subscribe('A', () => {}); await Promise.resolve(); expect(fetch).toHaveBeenCalledTimes(2); b();
});
