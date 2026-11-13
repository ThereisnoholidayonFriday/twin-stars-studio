import { useEffect, useState } from 'react';
import { studioCall } from './studioServices';

export type RunSnapshot = { run?: any; error: string; receivedAt: number };
type Listener = (snapshot: RunSnapshot) => void;
type Entry = { snapshot: RunSnapshot; listeners: Set<Listener>; timer?: ReturnType<typeof setInterval>; pending?: Promise<void>; dirty: boolean; revision: number };
const empty: RunSnapshot = { error: '', receivedAt: 0 };

/** One in-flight read and one fallback timer per run, shared by every UI surface. */
export function createRunSubscriptions(fetchRun: (id: string) => Promise<any>, observe: (listener: (event: { id?: string }) => void) => (() => void) | undefined, interval = 5000) {
  const entries = new Map<string, Entry>();
  let unobserve: (() => void) | undefined;
  function emit(entry: Entry) { entry.listeners.forEach(listener => listener(entry.snapshot)); }
  async function refresh(id: string, entry: Entry): Promise<void> {
    if (entry.pending) { entry.dirty = true; return entry.pending; }
    const revision = entry.revision;
    entry.pending = (async () => {
      try {
        const run = await fetchRun(id);
        if (entries.get(id) === entry && revision === entry.revision) { entry.snapshot = { run, error: '', receivedAt: Date.now() }; emit(entry); }
      } catch (cause) {
        if (entries.get(id) === entry && revision === entry.revision) { entry.snapshot = { ...entry.snapshot, error: (cause as Error).message || String(cause) }; emit(entry); }
      } finally {
        entry.pending = undefined;
        if (entry.dirty && entries.get(id) === entry && entry.listeners.size) { entry.dirty = false; void refresh(id, entry); }
      }
    })();
    return entry.pending;
  }
  const invalidate = (id: string) => { const entry = entries.get(id); if (entry) void refresh(id, entry); };
  return {
    subscribe(id: string, listener: Listener) {
      let entry = entries.get(id);
      if (!entry) { entry = { snapshot: empty, listeners: new Set(), dirty: false, revision: 0 }; entries.set(id, entry); }
      entry.listeners.add(listener); listener(entry.snapshot);
      if (!unobserve) unobserve = observe(event => { if (event.id) invalidate(event.id); });
      if (!entry.timer) { const current = entry; entry.timer = setInterval(() => { if (!current.pending) void refresh(id, current); }, interval); void refresh(id, current); }
      return () => {
        entry!.listeners.delete(listener);
        if (!entry!.listeners.size) { clearInterval(entry!.timer); entries.delete(id); }
        if (!entries.size) { unobserve?.(); unobserve = undefined; }
      };
    },
    invalidate,
    actionVersion(id: string) { return entries.get(id)?.revision || 0; },
    beginAction(id: string) { const entry = entries.get(id); if (!entry) return 0; entry.revision++; return entry.revision; },
    publish(id: string, run: any) {
      const entry = entries.get(id); if (!entry || !run || run.id !== id) return;
      entry.revision++; entry.snapshot = { run, error: '', receivedAt: Date.now() }; emit(entry);
      if (entry.pending) entry.dirty = true;
    },
  };
}

export const runSubscriptions = createRunSubscriptions(id => studioCall('runs.get', { id }), listener => typeof window === 'undefined' ? undefined : window.studioDesktop?.services?.onEvent(listener));
export function useRunSubscription(id?: string) {
  const [state, setState] = useState<{ id?: string; snapshot: RunSnapshot }>({ id, snapshot: empty });
  useEffect(() => id ? runSubscriptions.subscribe(id, snapshot => setState({ id, snapshot })) : undefined, [id]);
  return state.id === id ? state.snapshot : empty;
}
