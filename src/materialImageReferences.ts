const localImage = /^twin-stars:\/\/studio\/material-images\/[a-f0-9]{64}\.(png|jpg|webp|gif|bmp|avif)$/;

/** Portable exports embed original bytes. Never export a machine-local reference
 * as though it could be opened on another computer. Resolve each image once. */
export async function embedLocalMaterialImages<T>(value: T): Promise<T> {
  const sources = new Map<string, string>(), objects = new WeakMap<object, unknown>();
  let total = 0;
  async function visit(item: unknown): Promise<unknown> {
    if (typeof item === 'string' && localImage.test(item)) {
      const saved = sources.get(item);
      if (saved) return saved;
      const response = await fetch(item, { credentials: 'omit', signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error('资料原图暂时无法读取，已停止导出。请检查本机资料后重试。');
      const declared = Number(response.headers.get('content-length'));
      if (declared > 128 * 1024 * 1024 - total) { await response.body?.cancel(); throw new Error('项目原图较大，请通过素材库分批导出。'); }
      const blob = await response.blob();
      total += blob.size;
      if (total > 128 * 1024 * 1024) throw new Error('项目原图较大，请通过素材库分批导出。');
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/avif'].includes(blob.type)) throw new Error('资料图片格式无效，未生成导出文件。');
      const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('资料图片读取失败，未生成导出文件。'));
        reader.readAsDataURL(blob);
      });
      sources.set(item, source); return source;
    }
    if (!item || typeof item !== 'object' || (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype)) return item;
    if (objects.has(item)) return objects.get(item);
    const result: Record<string, unknown> | unknown[] = Array.isArray(item) ? [] : {};
    objects.set(item, result);
    for (const [key, child] of Object.entries(item)) Object.defineProperty(result, key, { value: await visit(child), enumerable: true, writable: true, configurable: true });
    return result;
  }
  return await visit(value) as T;
}
