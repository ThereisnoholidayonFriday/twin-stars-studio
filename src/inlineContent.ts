export type InlinePart = { type: 'text'; text: string } | { type: 'image' | 'member' | 'skill'; id: string; label: string; version?: string; url?: string; modelId?: string };
export function isInlineParts(value: unknown): value is InlinePart[] {
  return Array.isArray(value) && value.every(p => p && typeof p === 'object' && (p.type === 'text'
    ? typeof p.text === 'string'
    : ['image', 'member', 'skill'].includes(p.type) && typeof p.id === 'string' && typeof p.label === 'string' && ['version', 'url', 'modelId'].every(key => p[key] === undefined || typeof p[key] === 'string')));
}
export function inlineText(parts: InlinePart[]) {
  const images: string[] = [];
  return parts.map(p => p.type === 'text' ? p.text : p.type === 'image' ? `【图${(images.includes(p.id) ? images.indexOf(p.id) : images.push(p.id) - 1) + 1}：${p.label}】` : p.type === 'member' ? `@${p.label} ` : `$${p.label} `).join('');
}
export const inlineImages = (parts: InlinePart[]) => [...new Set(parts.flatMap(p => p.type === 'image' ? [p.id] : []))];
export function encodePart(part: InlinePart) { return part.type === 'text' ? part.text : '\uFFF9' + encodeURIComponent(JSON.stringify({ ...part, url: undefined })) + '\uFFFB'; }
export function decodeParts(raw: string): InlinePart[] {
  return raw.split(/(\uFFF9[^\uFFFB]*\uFFFB)/g).filter(Boolean).map(text => {
    if (text.startsWith('\uFFF9')) {
      try { const p = JSON.parse(decodeURIComponent(text.slice(1, -1))); if (['image', 'member', 'skill'].includes(p.type) && typeof p.id === 'string' && typeof p.label === 'string') return p as InlinePart; } catch { /* Preserve malformed text. */ }
    }
    return { type: 'text', text };
  });
}
export const displayInline = (raw: string) => inlineText(decodeParts(raw));
export function compileInline(raw: string) {
  const parts = decodeParts(raw);
  return { parts, text: inlineText(parts.filter(p => p.type !== 'skill' && p.type !== 'member')), images: inlineImages(parts), members: parts.filter(p => p.type === 'member'), skills: parts.filter(p => p.type === 'skill') };
}
