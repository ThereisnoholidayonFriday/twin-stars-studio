import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
const active = new Map<string, Set<symbol>>();
const sessions = new Map<string, Set<symbol>>();
const listeners = new Set<() => void>();
export const ProjectSessionContext = createContext({ key: "", visible: true });
export const useProjectSessionVisibility = () =>
  useContext(ProjectSessionContext).visible;
export function useSessionBusy(key: string) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => !!sessions.get(key)?.size,
    () => false,
  );
}
const notify = () => {
  for (const listener of listeners) listener();
};
export function projectHasLocalActivity(id: string) {
  return !!active.get(id)?.size;
}
export function useProjectActivity(id: string, busy: boolean) {
  const { key } = useContext(ProjectSessionContext);
  // Suspense may hide a view and clean up its layout effects while another
  // page loads. Passive lifetime tracking keeps the running session retained.
  useEffect(() => {
    if (!busy) return;
    const token = Symbol();
    const tokens = active.get(id) || new Set<symbol>();
    tokens.add(token);
    active.set(id, tokens);
    if (key) {
      const running = sessions.get(key) || new Set<symbol>();
      running.add(token);
      sessions.set(key, running);
      notify();
    }
    return () => {
      tokens.delete(token);
      if (!tokens.size) active.delete(id);
      if (key) {
        const running = sessions.get(key);
        running?.delete(token);
        if (!running?.size) sessions.delete(key);
        notify();
      }
    };
  }, [id, busy, key]);
}
