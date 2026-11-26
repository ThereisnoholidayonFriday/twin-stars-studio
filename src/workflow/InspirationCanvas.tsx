import { useLayoutEffect, useRef } from 'react';
import { api } from './api';
let activeFrame: HTMLIFrameElement | null = null;
const readyFrames = new WeakSet<HTMLIFrameElement>();
let activeFlush: { frame: HTMLIFrameElement; promise: Promise<void> } | null = null;
const flushes = new Map<string, { frame: HTMLIFrameElement; resolve: () => void; reject: (error: Error) => void }>();
export async function flushCurrentCanvas() {
  if (!activeFrame?.contentWindow) return;
  const element = activeFrame;
  if (activeFlush?.frame === element) return activeFlush.promise;
  const target = element.contentWindow!, id = crypto.randomUUID();
  const promise = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { flushes.delete(id); reject(new Error('画布尚未保存完成，请稍后重试切换')); }, 10000);
    flushes.set(id, { frame: element, resolve: () => { clearTimeout(timer); resolve(); }, reject: error => { clearTimeout(timer); reject(error); } });
    if (readyFrames.has(element)) target.postMessage({ type: 'twin-canvas-flush', id }, location.origin);
  });
  activeFlush = { frame: element, promise };
  try { await promise; } finally { if (activeFlush?.promise === promise) activeFlush = null; }
}
export default function InspirationCanvas({ projectId, sessionId, name, settings }: { projectId: string; sessionId: string; name: string; settings: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useLayoutEffect(() => {
    const element = frame.current;
    activeFrame = element;
    const listener = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== location.origin) return;
      if (event.data?.type === 'twin-canvas-ready' && element) {
        readyFrames.add(element);
        for (const [id, pending] of flushes) if (pending.frame === element)
          element.contentWindow?.postMessage({ type: 'twin-canvas-flush', id }, location.origin);
        return;
      }
      if (event.data?.type === 'twin-canvas-flushed') { const pending = flushes.get(event.data.id); flushes.delete(event.data.id); event.data.error ? pending?.reject(new Error(event.data.error)) : pending?.resolve(); return; }
      if (event.data?.type === 'twin-canvas-settings') { settingsRef.current(); return; }
      if (event.data?.type !== 'twin-canvas' || typeof event.data.id !== 'string') return;
      const { id, command, args } = event.data;
      const source = event.source as Window;
      try {
        const data = await api.call('canvas.invoke', { projectId, sessionId, command, args });
        source.postMessage({ type: 'twin-canvas-result', id, data }, location.origin);
      } catch (error) {
        source.postMessage({ type: 'twin-canvas-result', id, error: (error as Error).message }, location.origin);
      }
    };
    window.addEventListener('message', listener);
    return () => {
      if (activeFrame === element) activeFrame = null;
      if (element) readyFrames.delete(element);
      for (const [id, pending] of flushes) if (pending.frame === element) { flushes.delete(id); pending.reject(new Error('画布已关闭，请重新打开后保存')); }
      window.removeEventListener('message', listener);
    };
  }, [projectId, sessionId]);
  return <iframe ref={frame} className="inspiration-frame" title="灵感画布" src={`inspiration.html?${new URLSearchParams({ project: projectId, session: sessionId, name })}`} />;
}
