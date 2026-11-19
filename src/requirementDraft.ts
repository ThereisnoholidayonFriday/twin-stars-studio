import type { DocumentAsset, Requirement } from './types';
import { uid } from './utils';

export type RequirementSplit = 'document' | 'lines';

function sourceReference(document: DocumentAsset, text: string, line: number) {
  const verbatim = (document.content || '').replace(/\r\n/g, '\n').includes(text);
  const labels = document.reading?.locations.filter(location => location.text.trim() && (text.includes(location.text.trim()) || location.text.includes(text))).map(location => location.label).filter(Boolean).join('；');
  return { documentId: document.id, version: documentVersion(document), location: `${labels || `正文第 ${line} 行`}${verbatim ? '' : '（用户编辑稿，非逐字引用）'}`, quote: verbatim ? text : '' };
}

export function documentVersion(document: DocumentAsset) {
  let hash = 2166136261;
  for (const char of document.content || '') hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return document.folderSource?.version || document.reading?.version || `text:${document.size}:${(hash >>> 0).toString(16)}`;
}

/** A document stays together unless it contains explicit image headings. Blank lines are not image boundaries. */
export function draftRequirements(text: string, options: { mode: RequirementSplit; language: string; resolution: string; document?: DocumentAsset }): Requirement[] {
  const lines = text.split(/\r?\n/);
  const groups: { text: string; line: number }[] = [];
  if (options.mode === 'lines') {
    lines.forEach((line, index) => { if (line.trim()) groups.push({ text: line.trim(), line: index + 1 }); });
  } else {
    let buffer: string[] = [], start = 1;
    const flush = () => { if (buffer.join('\n').trim()) groups.push({ text: buffer.join('\n').trim(), line: start }); buffer = []; };
    lines.forEach((line, index) => {
      // Numbered pictures and Markdown headings are explicit boundaries; body paragraphs remain attached.
      const heading = /^\s*(?:#{1,6}\s+(?:图|第|主图|副图|场景|细节)|(?:第\s*)?(?:图|图片|图位)\s*[一二三四五六七八九十\d]+|第\s*[一二三四五六七八九十\d]+\s*张)/.test(line);
      if (heading && buffer.some(value => value.trim())) { flush(); start = index + 1; }
      buffer.push(line);
    });
    flush();
  }
  if (groups.length > 200) throw new Error(`整理得到 ${groups.length} 个图位，每批最多 200 个。请分批，原文完整保留。`);
  return groups.map((group, index) => ({
    id: uid('req'), title: `${String(index + 1).padStart(2, '0')} / ${group.text.split('\n')[0].replace(/^#+\s*/, '').slice(0, 32)}`,
    copy: '', description: group.text, size: 'auto', language: options.language, resolution: options.resolution, confirmed: false,
    ...(options.document ? { sources: [sourceReference(options.document, group.text, group.line)] } : {}),
  }));
}

export function mergeRequirements(rows: Requirement[], ids: string[]) {
  const selected = rows.filter(row => ids.includes(row.id));
  if (selected.length < 2) return rows;
  const first = selected[0];
  return rows.flatMap(row => row.id === first.id ? [{ ...first,
    description: selected.map(item => item.description).filter(Boolean).join('\n\n'),
    copy: selected.map(item => item.copy).filter(Boolean).join('\n'),
    sources: selected.flatMap(item => item.sources || []), confirmed: false,
  }] : ids.includes(row.id) ? [] : [row]);
}
