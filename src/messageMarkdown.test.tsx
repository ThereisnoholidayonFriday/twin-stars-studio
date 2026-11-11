import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import MessageMarkdown from './components/MessageMarkdown';
const render = (text: string) => renderToStaticMarkup(<MessageMarkdown text={text}/>);
it('renders the reported planning reply as headings, emphasis, a table and a list', () => {
  const html = render('### 先定主线\n\n以 **明亮户外场景** 为主线。\n\n| 方向 | 方案 |\n| --- | --- |\n| A | 庭院 |\n| B | 泳池 |\n\n1. 先定01首图\n2. 再推进02—09');
  expect(html).toContain('<h4>先定主线</h4>'); expect(html).toContain('<strong>明亮户外场景</strong>');
  expect(html).toContain('<th scope="col">方向</th>'); expect(html).toContain('<td>泳池</td>'); expect(html).toContain('<li>再推进02—09</li>');
  expect(html).not.toContain('###'); expect(html).not.toContain('**');
});
it('displays raw HTML and unsafe URL schemes as text without executing or loading media', () => {
  const html = render('<img src="https://invalid.test/pixel" onerror="alert(1)">\n\n[危险](javascript:alert) [文件](file:///private) [来源](https://example.com/source)');
  expect(html).not.toContain('<img'); expect(html).not.toContain('href="javascript:'); expect(html).not.toContain('href="file:'); expect(html).toContain('&lt;img');
  expect(html).toContain('href="https://example.com/source"'); expect(html).toContain('rel="noopener noreferrer"');
});
it('keeps literal code, incomplete streaming text and escaped table pipes readable', () => {
  expect(render('```html\n<h1>**literal**</h1>\n```')).toContain('&lt;h1&gt;**literal**&lt;/h1&gt;');
  expect(render('**未完成')).toContain('**未完成');
  const table = render('| 文案 | 操作 |\n| --- | --- |\n| A\\|B | `C|D` |');
  expect(table).toContain('<td>A|B</td>'); expect(table).toContain('<code>C|D</code>');
});
it('handles long malformed inline markers without recursive parsing', () => {
  const text = '['.repeat(20000) + '\n' + '`'.repeat(20000);
  expect(render(text).length).toBeGreaterThan(20000);
});
