import type { DocumentAsset } from './types';

const readable = /\.(txt|md|csv|json|ya?ml)$/i;
export const supportedDocument = /\.(txt|md|csv|json|ya?ml|docx|xlsx|pptx|pdf|xmind)$/i;
export type DocumentLocation = { label?: string; text?: string; locator?: string; content?: string; offset?: number; end?: number };
export function documentLocations(content: string, locations: DocumentLocation[] = []) {
  return locations.map(location => ({ label: location.label || location.locator || '', text: location.text || location.content || (location.offset !== undefined ? content.slice(location.offset, location.end) : '') }));
}

export async function readDocumentContent(document: DocumentAsset, blob: Blob): Promise<DocumentAsset> {
  const bytes = await blob.arrayBuffer();
  const version = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  try {
    if (readable.test(document.name)) {
      const data = new Uint8Array(bytes);
      const content = new TextDecoder(data[0] === 255 && data[1] === 254 ? 'utf-16le' : 'utf-8').decode(data);
      return { ...document, content, status: 'parsed', reading: { state: 'ready', version, warnings: [], locations: [] } };
    }
    const bridge = window.studioDesktop?.services;
    if (!bridge) return { ...document, reading: { state: 'unavailable', version, warnings: [], locations: [], error: '原件已保存。请在桌面版读取正文，或粘贴原文继续整理。' } };
    const sourceData = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
    });
    const response = await bridge.call('materials.readDocument', { name: document.name, sourceData });
    if (!response.ok) throw new Error(response.error || '文档读取失败');
    const result = response.data as { content: string; warnings: string[]; locations: { label?: string; text?: string; locator?: string; content?: string; offset?: number; end?: number }[]; images: { name: string; source: string; width: number; height: number }[] };
    return { ...document, content: result.content, status: result.content?.trim() ? 'parsed' : 'attached', reading: {
      state: 'ready', version, warnings: result.warnings || [], images: result.images || [],
      locations: documentLocations(result.content, result.locations),
    } };
  } catch (error) {
    return { ...document, reading: { state: 'failed', version, warnings: [], locations: [], error: error instanceof Error ? error.message : '读取失败，请重试' } };
  }
}
