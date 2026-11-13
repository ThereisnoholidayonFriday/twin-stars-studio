import type { Asset } from './types';

export type RunImage = { assetId: string; attemptId: string; sha256: string; reviewed?: boolean };
type Dependencies = {
  current: () => Asset[];
  load: (image: RunImage) => Promise<string>;
  dimensions: (url: string) => Promise<{ width: number; height: number }>;
  persist: (asset: Asset) => Promise<void>;
  hash: (url: string) => Promise<string>;
  valid?: (image: RunImage) => boolean;
};
export type ImageSyncError = { assetId: string; attemptId: string; message: string };

/** No generation capability: retries can only fetch/verify/commit the original attempt. */
export function createRunImageSync(runId: string, deps: Dependencies) {
  const staged = new Map<string, Asset>(), failures = new Map<string, ImageSyncError>();
  let active: Promise<ImageSyncError[]> | undefined;
  const key = (item: RunImage) => `${item.attemptId}:${item.sha256}`;
  async function sync(images: RunImage[]) {
    for (const item of images) {
      if (deps.valid && !deps.valid(item)) continue;
      const binding = key(item), assetId = `skill-${item.attemptId}`;
      const existing = deps.current().find(asset => asset.id === assetId);
      if (existing?.runImage?.runId === runId && existing.runImage.sha256 === item.sha256 && !staged.has(binding)) { failures.delete(binding); continue; }
      try {
        let asset = staged.get(binding);
        if (!asset) {
          if (!/^[a-f\d]{64}$/i.test(item.sha256 || '')) throw new Error('当前图片缺少有效哈希，等待后台核对');
          const url = await deps.load(item);
          if (await deps.hash(url) !== item.sha256.toLowerCase()) throw new Error('图片内容与当前版本哈希不一致，未保存');
          const size = await deps.dimensions(url);
          asset = { ...existing, id: assetId, name: existing?.name || item.assetId, url, ...size, version: existing?.version || 1, status: item.reviewed ? 'approved' : 'pending', origin: 'workbench', createdAt: existing?.createdAt || new Date().toISOString(), runImage: { runId, attemptId: item.attemptId, sha256: item.sha256 } };
          staged.set(binding, asset);
        }
        if (deps.valid && !deps.valid(item)) continue;
        await deps.persist(asset);
        staged.delete(binding); failures.delete(binding);
      } catch (cause) { failures.set(binding, { assetId: item.assetId, attemptId: item.attemptId, message: (cause as Error).message || String(cause) }); }
    }
    const currentKeys = new Set(images.map(key));
    for (const binding of failures.keys()) if (!currentKeys.has(binding)) failures.delete(binding);
    for (const binding of staged.keys()) if (!currentKeys.has(binding)) staged.delete(binding);
    return [...failures.values()];
  }
  return { sync(images: RunImage[]) { if (!active) active = sync(images).finally(() => { active = undefined; }); return active; } };
}

export async function imageDataSha256(url: string) {
  const match = /^data:image\/[^;,]+;base64,([\s\S]+)$/.exec(url);
  if (!match) throw new Error('后台图片不是可校验的原始图片数据');
  const bytes = Uint8Array.from(atob(match[1]), character => character.charCodeAt(0));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
