/** A catalogue hint, never a product fact or an approval. Explicit roles win. */
export function inferMaterialRole(location) {
  for (const part of String(location || '').replace(/\\/g, '/').split('/').reverse()) {
    if (/图需|需求|设计任务|需求说明|\b(?:brief|requirements?)\b/i.test(part)) return 'requirements';
    if (/参考|竞品|灵感|情绪板|\b(?:reference|inspiration|moodboard)\b/i.test(part)) return 'reference';
    if (/培训|教程|\b(?:training|tutorial)\b/i.test(part)) return 'training';
    if (/产品|白底|实拍|原生|\b(?:product|packshot)\b/i.test(part)) return 'product';
  }
  return undefined;
}
