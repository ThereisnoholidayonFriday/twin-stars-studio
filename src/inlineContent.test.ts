import { expect, it } from 'vitest';
import { compileInline, decodeParts, encodePart, displayInline, type InlinePart } from './inlineContent';
it('retains image positions, stable IDs and repeated image numbering', () => {
  const parts: InlinePart[] = [{ type: 'image', id: 'a', label: '产品' }, { type: 'text', text: '换成' }, { type: 'image', id: 'b', label: '参考' }, { type: 'text', text: '，保留' }, { type: 'image', id: 'a', label: '产品' }];
  const raw = parts.map(encodePart).join(''), c = compileInline(raw);
  expect(decodeParts(raw)).toEqual(parts); expect(c.images).toEqual(['a', 'b']);
  expect(c.text).toBe('【图1：产品】换成【图2：参考】，保留【图1：产品】');
});
it('keeps member IDs and exact skill versions separate from user text', () => {
  const raw = [{ type: 'member', id: 'm2', label: '同名成员' }, { type: 'skill', id: 's1', label: '同名 Skill', version: 'v2' }, { type: 'text', text: '你好' }].map(p => encodePart(p as InlinePart)).join('');
  expect(compileInline(raw).text).toBe('你好'); expect(compileInline(raw).members[0]).toMatchObject({ id: 'm2' });
  expect(compileInline(raw).skills[0]).toMatchObject({ id: 's1', version: 'v2' });
  expect(displayInline('普通文本\n你好')).toBe('普通文本\n你好');
});
