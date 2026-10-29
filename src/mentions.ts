export type MentionQuery = { start: number; end: number; query: string };
export function mentionAt(text: string, caret: number): MentionQuery | null {
  const prefix = text.slice(0, caret),
    start = prefix.lastIndexOf("@");
  if (start < 0) return null;
  const query = prefix.slice(start + 1);
  if (/[\s@]/.test(query)) return null;
  return { start, end: caret, query };
}
export function insertMention(text: string, range: MentionQuery, name: string) {
  const replacement = `@${name} `;
  return {
    text: text.slice(0, range.start) + replacement + text.slice(range.end),
    caret: range.start + replacement.length,
  };
}
