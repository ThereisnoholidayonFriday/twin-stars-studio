import { flushSync } from 'react-dom';
/** Commit React state before asking the workspace owner for a durable save acknowledgement. */
export function commitWorkspaceChange(change: () => void, target: EventTarget = window, timeoutMs = 30000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(); };
    const timer = setTimeout(() => finish(new Error('项目保存尚未确认，上传恢复记录已保留，请稍后重试。')), timeoutMs);
    try {
      flushSync(change);
      target.dispatchEvent(new CustomEvent('studio:flush-workspace', { detail: { resolve: () => finish(), reject: (error: unknown) => finish(error || new Error('项目保存失败，上传恢复记录已保留。')) } }));
    } catch (error) { finish(error); }
  });
}
