import type { CanvasNodeData } from './types';

export const isCanvasTextFile = (file: Pick<File, 'name' | 'type'>) =>
  /\.txt$/i.test(file.name) || file.type === 'text/plain';

/** Windows text files may use Unicode BOMs or the legacy Chinese code page. */
export function decodeCanvasText(bytes: Uint8Array): string {
  let encoding = 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    if (encoding !== 'utf-8') throw new Error('文本编码无效，请另存为 UTF-8 后导入。');
    return new TextDecoder('gb18030', { fatal: true }).decode(bytes);
  }
}

export async function readCanvasTextFile(file: File): Promise<CanvasNodeData> {
  if (file.size > 2 * 1024 * 1024) throw new Error(`${file.name} 超过 2 MB，请拆分文本后导入。`);
  const prompt = decodeCanvasText(new Uint8Array(await file.arrayBuffer()));
  if (!prompt.trim()) throw new Error(`${file.name} 没有文字内容。`);
  return { kind: 'prompt', label: file.name.replace(/\.txt$/i, '') || '文本', prompt };
}
