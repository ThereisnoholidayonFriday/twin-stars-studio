/** Read one saved value at a time. Desktop images become durable local URLs;
 * the original IndexedDB values remain untouched for recovery/older snapshots. */
export async function hydrateWorkspaceValues(ids: Iterable<string>, storage: {
  read(id: string): Promise<unknown>;
  cached?(id: string): Promise<string | undefined>;
  persist?(source: string): Promise<string>;
  remember?(id: string, source: string): Promise<void>;
}) {
  const values = new Map<string, string>();
  let retainedChars = 0;
  for (const id of new Set(ids)) {
    let value = await storage.cached?.(id);
    if (!value) {
      const original = await storage.read(id);
      if (typeof original !== 'string') throw new Error('本地图片或资料记录缺失，已停止加载以保护原项目。');
      if (storage.persist && /^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(original.slice(0, 100))) {
        value = await storage.persist(original);
        if (!/^twin-stars:\/\/studio\/material-images\/[a-f0-9]{64}\.(png|jpg|webp|gif|bmp|avif)$/.test(value)) throw new Error('原图保存未确认，已停止恢复。原资料仍然保留。');
        await storage.remember?.(id, value);
      } else value = original;
    }
    retainedChars += value.length;
    // Stop before exhausting a renderer even in a browser/older desktop without
    // the disk bridge. Never silently truncate or clear the saved workspace.
    if (retainedChars > 256 * 1024 * 1024) throw new Error('工作区资料过大，已停止一次性加载以保护原项目。请使用支持本地图片存储的新版客户端恢复，原资料尚未更改。');
    values.set(id, value);
  }
  return values;
}
