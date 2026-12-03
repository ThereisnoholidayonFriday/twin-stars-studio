/** Serialize writes and replace queued snapshots with the latest state. All
 * callers wait for durable completion; failed writes remain retryable. */
export function createLatestWriter<T>(write: (value: T) => Promise<void>) {
  type Waiter = { resolve: () => void; reject: (error: unknown) => void };
  let pending: { value: T; waiters: Waiter[] } | undefined;
  let running = false;
  let committed: { value: T } | undefined;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (pending) {
        const current = pending;
        pending = undefined;
        try {
          if (!committed || committed.value !== current.value) {
            await write(current.value);
            committed = { value: current.value };
          }
          current.waiters.forEach(({ resolve }) => resolve());
        } catch (error) {
          current.waiters.forEach(({ reject }) => reject(error));
        }
      }
    } finally {
      running = false;
    }
  }
  return (value: T) =>
    new Promise<void>((resolve, reject) => {
      if (pending) {
        pending.value = value;
        pending.waiters.push({ resolve, reject });
      } else {
        pending = { value, waiters: [{ resolve, reject }] };
      }
      void drain();
    });
}
