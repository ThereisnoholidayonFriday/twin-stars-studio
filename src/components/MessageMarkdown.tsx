import { Fragment, memo, type ReactNode } from 'react';
import './MessageMarkdown.css';

// A display-only Markdown subset. React escapes raw HTML; no embedded media or HTML executes.
function inline(text: string, depth = 0): ReactNode {
  if (depth > 4) return text;
  const pattern = /(`{1,3})([^`\n]+?)\1|\*\*([^\n]+?)\*\*|__([^\n]+?)__|\*([^*\n]+)\*|\[([^\[\]\n]+)\]\(([^\s)]+)\)/g;
  const output: ReactNode[] = []; let end = 0;
  for (const match of text.matchAll(pattern)) {
    output.push(text.slice(end, match.index)); const key = match.index;
    if (match[1]) output.push(<code key={key}>{match[2]}</code>);
    else if (match[3] || match[4]) output.push(<strong key={key}>{inline(match[3] || match[4], depth + 1)}</strong>);
    else if (match[5]) output.push(<em key={key}>{inline(match[5], depth + 1)}</em>);
    else if (/^https?:\/\//i.test(match[7])) output.push(<a key={key} href={match[7]} target="_blank" rel="noopener noreferrer">{match[6]}</a>);
    else output.push(match[0]);
    end = match.index + match[0].length;
  }
  output.push(text.slice(end)); return output;
}
function cells(line: string) {
  const row: string[] = []; let cell = '', code = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '\\' && line[i + 1] === '|') { cell += '|'; i++; }
    else if (char === '`') { code = !code; cell += char; }
    else if (char === '|' && !code) { row.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  row.push(cell.trim()); if (line.trim().startsWith('|')) row.shift(); if (line.trim().endsWith('|')) row.pop(); return row;
}
const tableRule = (line: string) => line.includes('|') && cells(line).every(cell => /^:?-{3,}:?$/.test(cell));
const listLine = /^(\s*)([-+*]|\d+[.)])\s+(.+)$/;
function blocks(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), output: ReactNode[] = [];
  let i = 0;
  const starts = (n: number) => /^(?:#{1,6}\s|```|~~~|>\s?)/.test(lines[n] || '') || listLine.test(lines[n] || '') || tableRule(lines[n + 1] || '');
  while (i < lines.length) {
    const line = lines[i], key = i;
    if (!line.trim()) { i++; continue; }
    const fence = /^(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      const body: string[] = []; i++;
      while (i < lines.length && !lines[i].startsWith(fence[1])) body.push(lines[i++]);
      if (i < lines.length) i++;
      output.push(<pre key={key}><code>{body.join('\n')}</code></pre>); continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (heading) { const Tag = `h${Math.min(heading[1].length + 1, 6)}` as 'h2'; output.push(<Tag key={key}>{inline(heading[2])}</Tag>); i++; continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { output.push(<hr key={key}/>); i++; continue; }
    if (line.includes('|') && tableRule(lines[i + 1] || '')) {
      const headers = cells(line), rows: string[][] = []; i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
      output.push(<div className="message-table-scroll" key={key} tabIndex={0} role="region" aria-label="回答表格"><table><thead><tr>{headers.map((cell, n) => <th scope="col" key={n}>{inline(cell)}</th>)}</tr></thead><tbody>{rows.map((row, n) => <tr key={n}>{headers.map((_, col) => <td key={col}>{inline(row[col] || '')}</td>)}</tr>)}</tbody></table></div>); continue;
    }
    const list = listLine.exec(line);
    if (list) {
      const ordered = /^\d/.test(list[2]), items: ReactNode[] = [];
      while (i < lines.length) {
        const item = listLine.exec(lines[i]); if (!item || /^\d/.test(item[2]) !== ordered) break;
        items.push(<li key={i} style={item[1].length ? { marginInlineStart: Math.min(item[1].length, 8) * 4 } : undefined}>{inline(item[3])}</li>); i++;
      }
      output.push(ordered ? <ol key={key} start={parseInt(list[2], 10)}>{items}</ol> : <ul key={key}>{items}</ul>); continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = []; while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
      output.push(<blockquote key={key}>{inline(quote.join('\n'))}</blockquote>); continue;
    }
    const paragraph = [line]; i++; while (i < lines.length && lines[i].trim() && !starts(i)) paragraph.push(lines[i++]);
    output.push(<p key={key}>{inline(paragraph.join('\n'))}</p>);
  }
  return output;
}
export default memo(function MessageMarkdown({ text }: { text: string }) {
  return <div className="message-markdown">{blocks(text).map((block, i) => <Fragment key={i}>{block}</Fragment>)}</div>;
});
