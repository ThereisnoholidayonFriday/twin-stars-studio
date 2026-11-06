// Synthetic storage acceptance only. No application mount, credentials or models.
const DB = 'twin-stars-studio-qa-storage-performance';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const ensure = (condition, message) => { if (!condition) throw new Error(message); };
const bytes = new TextEncoder();
const checks = [], measurements = [], longTasks = [], writes = [];
let storage, current, expectedInitial, expectedRecovery, expectedUpdate;
const digestCache = new Map();
new PerformanceObserver(list => {
  longTasks.push(...list.getEntries().map(entry => ({ start: entry.startTime, duration: entry.duration })));
}).observe({ type: 'longtask' });
const nativePut = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (value, key) {
  const start = performance.now();
  const result = nativePut.apply(this, arguments);
  writes.push({ store: this.name, key: String(key ?? ''), durationMs: performance.now() - start,
    characters: typeof value === 'string' ? value.length : undefined });
  return result;
};
async function measured(name, action) {
  await pause(60);
  const start = performance.now(), firstWrite = writes.length;
  const result = await action();
  const end = performance.now();
  await pause(60);
  measurements.push({ name, durationMs: end - start, writes: writes.slice(firstWrite),
    longTasks: longTasks.filter(entry => entry.start + entry.duration > start && entry.start < end).map(entry => entry.duration) });
  return result;
}
function database(version) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, version);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('workspace')) request.result.createObjectStore('workspace');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Fixture database upgrade blocked'));
  });
}
async function digest(value) {
  if (!digestCache.has(value)) digestCache.set(value, crypto.subtle.digest('SHA-256', bytes.encode(value)).then(result =>
    [...new Uint8Array(result)].map(n => n.toString(16).padStart(2, '0')).join('')));
  return digestCache.get(value);
}
async function signature(value) {
  const visiting = new WeakMap();
  async function project(item) {
    if (typeof item === 'string' && item.length >= 32768) return { chars: item.length, sha256: await digest(item) };
    if (!item || typeof item !== 'object') return item;
    if (visiting.has(item)) return visiting.get(item);
    const output = Array.isArray(item) ? [] : {};
    visiting.set(item, output);
    for (const key of Object.keys(item)) output[key] = await project(item[key]);
    return output;
  }
  return digest(JSON.stringify(await project(value)));
}
function fixture() {
  const payloads = Array.from({ length: 4 }, (_, i) =>
    'data:image/png;base64,' + String.fromCharCode(65 + i).repeat(8 * 1024 * 1024) + '==');
  const assets = Array.from({ length: 16 }, (_, i) => ({ id: 'asset-' + i, name: '合成验收图片 ' + i,
    url: payloads[i % 4], width: 4096, height: 4096, version: 1, status: 'source', origin: 'import', createdAt: '2026-11-06T00:00:00Z' }));
  const nodes = assets.map((asset, i) => ({ id: 'node-' + i, type: 'studio', position: { x: i * 400, y: 0 },
    data: { kind: 'image', label: asset.name, assetId: asset.id, url: asset.url, width: asset.width, height: asset.height } }));
  const viewport = { x: 0, y: 0, zoom: 1 }, edges = [];
  const project = { id: 'storage-fixture', name: '大图片存储隔离验收', category: 'quick', mode: 'canvas', kind: 'canvas', projectSchema: 2,
    assets, nodes, edges, viewport, activeCanvasId: 'root', canvases: [{ id: 'root', name: '默认画布', nodes, edges, viewport }],
    documents: [{ id: 'document', name: '合成长资料.txt', type: 'text/plain', size: 131072, status: 'parsed', content: '完整保存中文资料。'.repeat(8192) }],
    messages: [{ id: 'message', role: 'user', text: '保留全部原图与图内引用', time: '2026-11-06T00:00:00Z',
      requestPrompt: JSON.stringify({ content: '图像引用：', image: payloads[0] }) }], tasks: [], requirements: [],
  };
  const state = { version: 1, projects: [project], models: [], personas: [], sharedAssets: [], view: 'canvas', activeMode: 'canvas',
    activeProjectId: project.id, lastProjectByMode: { canvas: project.id } };
  // Count actual repeated string slots once per shared object, as structured clone does.
  const visited = new WeakSet(); let largeStringCharacters = 0, largeStringSlots = 0;
  function count(item) {
    if (typeof item === 'string' && item.length >= 32768) { largeStringCharacters += item.length; largeStringSlots++; }
    else if (item && typeof item === 'object' && !visited.has(item)) { visited.add(item); Object.values(item).forEach(count); }
  }
  count(state);
  return { state, largeStringCharacters, largeStringSlots, uniqueLargeStrings: 6 };
}
async function inspect() {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['workspace', 'workspace-values'], 'readonly');
    let state, keys;
    const get = transaction.objectStore('workspace').get('state'); get.onsuccess = () => { state = get.result; };
    const getKeys = transaction.objectStore('workspace-values').getAllKeys(); getKeys.onsuccess = () => { keys = getKeys.result; };
    transaction.oncomplete = () => { const version = db.version; db.close(); resolve({ version, storageFormat: state?.storageFormat,
      metadataCharacters: JSON.stringify(state).length, valueCount: keys.length, valueKeys: keys.map(String).sort() }); };
    transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error); };
  });
}
function withViewport(state, index) {
  const viewport = { x: index * 11, y: index * -7, zoom: 0.6 + index / 100 };
  return { ...state, projects: state.projects.map(project => ({ ...project, viewport,
    canvases: project.canvases.map((canvas, position) => position === 0 ? { ...canvas, viewport } : canvas) })) };
}
const qa = window.storagePerformance = {
  checks, measurements,
  async seedLegacy() {
    const generated = fixture(); current = generated.state;
    ensure(generated.largeStringCharacters >= 200 * 1024 * 1024, 'Fixture must contain >= 200 MiB of repeated large strings');
    expectedInitial = await signature(current);
    const db = await database(1);
    await measured('legacy-v1-write', () => new Promise((resolve, reject) => {
      const transaction = db.transaction('workspace', 'readwrite');
      transaction.objectStore('workspace').put(current, 'state');
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error); };
    }));
    checks.push('Synthetic legacy database v1 written before importing new storage');
    return { largeStringCharacters: generated.largeStringCharacters, largeStringSlots: generated.largeStringSlots,
      uniqueLargeStrings: generated.uniqueLargeStrings, expectedInitial };
  },
  async migrate() {
    storage = await import('/src/storage.ts');
    current = await measured('legacy-v1-load', () => storage.loadWorkspace());
    ensure(await signature(current) === expectedInitial, 'Legacy load changed content');
    await measured('first-externalized-save', () => storage.saveWorkspace(current));
    const stats = await inspect();
    ensure(stats.version === 2 && stats.storageFormat === 2, 'Expected schema/envelope version 2');
    ensure(stats.valueCount === 6, 'Repeated images / embedded prompt / long document were not correctly deduplicated: ' + stats.valueCount);
    ensure(stats.metadataCharacters < 1024 * 1024, 'Metadata still contains a large payload');
    ensure(await signature(await storage.loadWorkspace()) === expectedInitial, 'Externalized load changed content');
    checks.push('v1 migration, exact full-content round trip, six unique large values and lightweight metadata');
    return stats;
  },
  async viewportSaves() {
    const before = await inspect(), start = writes.length;
    for (let i = 1; i <= 20; i++) {
      current = withViewport(current, i);
      await measured('viewport-save-' + i, () => storage.saveWorkspace(current));
    }
    const after = await inspect(), recent = writes.slice(start);
    ensure(recent.filter(write => write.store === 'workspace-values').length === 0, 'Viewport-only saves rewrote large values');
    ensure(recent.filter(write => write.store === 'workspace').length === 20, 'Viewport snapshots were not durably saved');
    ensure(JSON.stringify(before.valueKeys) === JSON.stringify(after.valueKeys), 'Viewport saves changed value records');
    expectedRecovery = await signature(current);
    checks.push('20 immutable viewport saves write metadata only; no large-value rewrites');
    return after;
  },
  async backups() {
    await storage.backupWorkspaceForRecovery();
    // Remove all current image / prompt / document references. Backups must retain their values.
    current = { ...current, projects: current.projects.map(project => ({ ...project, assets: [], nodes: [], messages: [], documents: [],
      canvases: project.canvases.map(canvas => ({ ...canvas, nodes: [] })) })) };
    await storage.saveWorkspace(current);
    const recovery = await storage.loadWorkspaceBackup('recovery-backup');
    ensure(await signature(recovery) === expectedRecovery, 'Recovery backup lost detached values');
    current = withViewport(recovery, 42);
    expectedUpdate = await signature(current);
    const flush = event => storage.saveWorkspace(current).then(event.detail.resolve, event.detail.reject);
    window.addEventListener('studio:flush-workspace', flush);
    try { await storage.backupWorkspaceBeforeUpdate(); }
    finally { window.removeEventListener('studio:flush-workspace', flush); }
    ensure(await signature(await storage.loadWorkspaceBackup('update-backup')) === expectedUpdate, 'Update backup changed content');
    checks.push('Recovery survives removing live references; update flush and backup preserve complete values');
    return { expectedRecovery, expectedUpdate, stats: await inspect() };
  },
  async mutableRoundTrip() {
    const restored = await storage.loadWorkspace(), start = writes.length;
    restored.projects[0].name += ' · 原地修改验收';
    await storage.saveWorkspace(restored);
    ensure((await storage.loadWorkspace()).projects[0].name === restored.projects[0].name, 'Loaded object edit was omitted from save');
    ensure(!writes.slice(start).some(write => write.store === 'workspace-values'), 'Small loaded-object edit rewrote large values');
    current = restored; expectedRecovery = await signature(current);
    checks.push('In-place small-field edit after load persists without rewriting large values');
  },
  async transactionAbort() {
    const prior = await signature(current), stats = await inspect();
    const candidate = { ...current, projects: current.projects.map(project => ({ ...project,
      documents: [...project.documents, { id: 'abort-fixture', name: '事务重试资料.txt', type: 'text/plain', status: 'parsed',
        content: '事务重试后必须完整保留：' + 'Z'.repeat(2 * 1024 * 1024), size: 2 * 1024 * 1024 }] })) };
    const originalPut = IDBObjectStore.prototype.put;
    let injected = false, rejected = false;
    IDBObjectStore.prototype.put = function (value, key) {
      const result = originalPut.apply(this, arguments);
      if (!injected && this.name === 'workspace' && key === 'state') { injected = true; this.transaction.abort(); }
      return result;
    };
    try { await storage.saveWorkspace(candidate); }
    catch { rejected = true; }
    finally { IDBObjectStore.prototype.put = originalPut; }
    ensure(injected && rejected, 'Real transaction abort did not reject save');
    ensure(await signature(await storage.loadWorkspace()) === prior, 'Aborted save changed prior state');
    ensure(JSON.stringify((await inspect()).valueKeys) === JSON.stringify(stats.valueKeys), 'Aborted transaction leaked new value records');
    await storage.saveWorkspace(candidate);
    ensure(await signature(await storage.loadWorkspace()) === await signature(candidate), 'Identical-object retry has missing or stale values');
    ensure((await inspect()).valueCount === stats.valueCount + 1, 'Successful retry did not commit exactly one new large value');
    current = candidate; expectedRecovery = await signature(current);
    checks.push('Real transaction abort preserves prior state and values; identical-object retry commits all new content');
  },
  async afterReload(expected) {
    storage = await import('/src/storage.ts');
    current = await measured('cold-reload-v2', () => storage.loadWorkspace());
    ensure(await signature(current) === expected.expectedUpdate, 'Reload lost current state');
    ensure(await signature(await storage.loadWorkspaceBackup('recovery-backup')) === expected.expectedRecovery, 'Reload lost recovery backup');
    ensure(await signature(await storage.loadWorkspaceBackup('update-backup')) === expected.expectedUpdate, 'Reload lost update backup');
    const before = await inspect(), start = writes.length;
    current = withViewport(current, 43);
    await measured('first-viewport-save-after-reload', () => storage.saveWorkspace(current));
    ensure(!writes.slice(start).some(write => write.store === 'workspace-values'), 'Reload did not seed known value references');
    ensure(JSON.stringify((await inspect()).valueKeys) === JSON.stringify(before.valueKeys), 'Reload caused duplicate large values');
    checks.push('Fresh module reload hydrates current state and both backups; first save reuses existing large values');
    return { checks, measurements, stats: await inspect() };
  },
  snapshot() { return { checks, measurements }; },
};
