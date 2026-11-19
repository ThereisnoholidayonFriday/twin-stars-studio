import { explicitTaskIntent } from './projectTaskRouting';

export type EntryIntent = 'discussion' | 'single' | 'set' | 'canvas' | 'undecided';

/** Only the current request grants execution. Attachments and previous answers are evidence. */
export function classifyTaskEntry(text: string): EntryIntent {
  const request = text.trim();
  if (!request) return 'undecided';
  const explicit = explicitTaskIntent(request, 0);
  if (explicit === 'chat' || /(?:只|仅)(?:要|想|需|出)?(?:讨论|分析|方案|策划|提示词)|先.{0,8}(?:看|评估).{0,12}(?:可不可行|是否可行)/.test(request)) return 'discussion';
  if (/(?:打开|进入|新建|我要|自己).{0,12}(?:画布|拉节点)|\b(?:open|new)\s+canvas\b/i.test(request)) return 'canvas';
  if (/(?:做|制作|生成|设计|开始|启动|执行).{0,32}(?:整套|一套|全套|套图|详情页|完整流程|Max流程)|(?:做|制作|生成|设计).{0,16}(?:[2-9]|[1-9]\d+|[两三四五六七八九十几多]+)\s*张|(?:做|制作|生成|设计).{0,32}(?:主图).{0,12}(?:A\+|副图)|(?:整套|套图|全套).{0,16}(?:制作|生成|设计)/i.test(request)) return 'set';
  if (explicit || /(?:做|制作|生成|设计).{0,24}(?:横幅|banner)|(?:按|用).{0,20}(?:方案|这张).{0,12}(?:做|制作).{0,8}(?:第一张|一张)/i.test(request)) return 'single';
  return 'undecided';
}

export const entryLabels: Record<EntryIntent, string> = {
  discussion: '仅讨论', single: '单图制作', set: '整套制作', canvas: '自由画布', undecided: '选择任务方式',
};
