// Shared by canvas, conversations and workflow calls. Waiting never resubmits a request.
type Entry = { signal?: AbortSignal; start: () => void; cancel: () => void };
type Queue = { active: number; limit: number; waiting: Entry[] };
const queues = new Map<string, Queue>();

export function acquireModelSlot(
  key: string,
  concurrency: number,
  signal?: AbortSignal,
): Promise<() => void> {
  signal?.throwIfAborted();
  const queue = queues.get(key) ?? { active: 0, limit: 1, waiting: [] };
  queue.limit = Number.isFinite(concurrency)
    ? Math.max(1, Math.min(8, Math.floor(concurrency)))
    : 1;
  queues.set(key, queue);
  return new Promise((resolve, reject) => {
    const drain = () => {
      while (queue.active < queue.limit && queue.waiting.length)
        queue.waiting.shift()!.start();
      if (!queue.active && !queue.waiting.length) queues.delete(key);
    };
    const entry: Entry = {
      signal,
      cancel: () => {
        queue.waiting = queue.waiting.filter((item) => item !== entry);
        signal?.removeEventListener("abort", entry.cancel);
        reject(signal?.reason ?? new DOMException("Stopped", "AbortError"));
        drain();
      },
      start: () => {
        signal?.removeEventListener("abort", entry.cancel);
        if (signal?.aborted) {
          entry.cancel();
          return;
        }
        queue.active++;
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          queue.active--;
          drain();
        });
      },
    };
    signal?.addEventListener("abort", entry.cancel, { once: true });
    queue.waiting.push(entry);
    drain();
  });
}
