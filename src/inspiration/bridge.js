const context = new URLSearchParams(location.search);
const scope = `${context.get('project')}:${context.get('session')}`;
const pending = new Map();
const writes = new Set();
let initialStorage = {};
let flushScene = async () => {};
export function installFlush(callback) { flushScene = callback; parent.postMessage({ type: 'twin-canvas-ready' }, location.origin); return () => { flushScene = async () => {}; }; }
window.addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== location.origin) return;
  const reply = event.data;
  if (reply?.type === 'twin-canvas-flush') {
    flushScene().then(async () => { while(writes.size) await Promise.all([...writes]); }).then(() => parent.postMessage({ type: 'twin-canvas-flushed', id: reply.id }, location.origin)).catch(error => parent.postMessage({ type: 'twin-canvas-flushed', id: reply.id, error: error.message }, location.origin));
    return;
  }
  if (reply?.type !== 'twin-canvas-result') return;
  const request = pending.get(reply.id);
  if (!request) return;
  pending.delete(reply.id);
  reply.error ? request.reject(new Error(reply.error)) : request.resolve(reply.data);
});
const rpc = (command, args = {}) => {
  const promise = new Promise((resolve, reject) => {
  const id = crypto.randomUUID();
  pending.set(id, { resolve, reject });
  parent.postMessage({ type: 'twin-canvas', id, command, args }, location.origin);
  });
  if (['storage.set','save_canvas_scene','save_project_asset','backup_canvas_project'].includes(command)) {
    writes.add(promise); promise.finally(() => writes.delete(promise)).catch(() => {});
  }
  return promise;
};
export const storage = {
  getItem(key) { return initialStorage[key] ?? null; },
  setItem(key, value) {
    initialStorage[key] = String(value);
    void rpc('storage.set', { key, value: String(value) }).catch((error) => {
      console.error('画布记录未保存', error);
      window.dispatchEvent(new CustomEvent('twin-canvas-save-error', { detail: error.message }));
    });
  },
  removeItem(key) { delete initialStorage[key]; void rpc('storage.set', { key, value: null }).catch(console.error); },
};
export async function initialize() {
  if (parent === window || !context.get('project') || !context.get('session')) throw new Error('请从项目的新建对话打开灵感画布');
  initialStorage = await rpc('storage.get');
}
export function canvasAccount() { return { id: 'twin-stars', name: context.get('name') || '设计师' }; }
export function openStudioSettings() { parent.postMessage({ type: 'twin-canvas-settings' }, location.origin); }
function downloadData(data, name, mime) {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime || 'application/json' }) : data;
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function invoke(command, args = {}) {
  if (command === 'export_canvas_project') {
    const data = await rpc('portable_canvas_project', args);
    downloadData(data, `${args.projectName || '灵感画布'}.prompt-canvas.json`);
    return { path: '所选下载位置' };
  }
  if (command === 'open_external_url') { window.open(args.url, '_blank', 'noopener'); return; }
  if (command === 'save_generation_original') {
    const data = await rpc('save_generation_original', args);
    if (!data.browserDownload) return data;
    const raw = atob(data.dataUrl.split(',')[1]), bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    downloadData(new Blob([bytes], { type: 'image/png' }), `Twin-Stars-${Date.now()}.png`);
    return { path: '所选下载位置' };
  }
  if (command === 'export_skills') {
    const data = await rpc(command, args); downloadData(JSON.stringify(data), 'Twin-Stars-skills.json'); return { path: '所选下载位置' };
  }
  try { return await rpc(command, args); }
  catch (error) { if (command === 'save_canvas_scene' || command === 'save_project_asset') window.dispatchEvent(new CustomEvent('twin-canvas-save-error', { detail: error.message })); throw error; }
}
export const getCurrentWebview = () => ({ onDragDropEvent: async () => () => {} });
export const getCurrentWindow = () => ({ minimize: async () => {}, toggleMaximize: async () => {}, close: async () => {} });
export const check = async () => null;
