import type { Psd } from 'ag-psd';
/** Transfer pixels once; terminating the worker makes encoding immediately cancellable. */
export function encodePhotoshop(document: Psd, psb: boolean, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./photoshop.worker.ts', import.meta.url), { type: 'module' });
    const cleanup = () => { signal.removeEventListener('abort', abort); worker.terminate(); };
    const abort = () => { cleanup(); reject(new DOMException('已取消源文件导出，项目未改变。', 'AbortError')); };
    worker.onmessage = event => { cleanup(); event.data.error ? reject(Error(event.data.error)) : resolve(event.data.buffer); };
    worker.onerror = event => { cleanup(); reject(Error(event.message || '源文件编码进程异常。')); };
    signal.addEventListener('abort', abort, { once: true });
    const transfers = new Set<ArrayBuffer>();
    for (const layer of [document, ...(document.children || [])]) if (layer.imageData?.data.buffer instanceof ArrayBuffer) transfers.add(layer.imageData.data.buffer);
    try { worker.postMessage({ document, psb }, [...transfers]); }
    catch (error) { cleanup(); reject(error); }
  });
}
