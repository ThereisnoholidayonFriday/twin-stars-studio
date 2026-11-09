import { initializeCanvas, writePsd } from 'ag-psd';
import type { Psd } from 'ag-psd';
initializeCanvas((width, height) => new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement);
self.onmessage = (event: MessageEvent<{ document: Psd; psb: boolean }>) => {
  try {
    const buffer = writePsd(event.data.document, { psb: event.data.psb, noBackground: true });
    self.postMessage({ buffer }, { transfer: [buffer] });
  } catch (error) { self.postMessage({ error: (error as Error).message || '源文件编码失败。' }); }
};
