/** Resolve local project images before they cross the model bridge. */
export async function prepareModelImages(
  references: { url: string; name: string }[],
  signal: AbortSignal,
) {
  if (references.length > 16)
    throw new Error("一次最多引用 16 张图片，请减少连接图片后重试。");
  signal.throwIfAborted();
  return Promise.all(
    references.map(async (asset) => {
      if (/^(data:|https?:)/.test(asset.url)) return asset.url;
      const response = await fetch(asset.url, { signal });
      if (!response.ok) throw new Error(`无法读取引用图片：${asset.name}`);
      const blob = await response.blob();
      if (blob.size > 8 * 1024 * 1024)
        throw new Error(`引用图片超过 8 MB：${asset.name}`);
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new Error(`无法读取引用图片：${asset.name}`));
        reader.readAsDataURL(blob);
      });
      signal.throwIfAborted();
      return url;
    }),
  );
}
