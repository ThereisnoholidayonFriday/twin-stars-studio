import { expect, it } from 'vitest';
import { parseStructuredJSON, jsonRepairInstruction } from '../desktop/structured-json.cjs';

it('recovers the observed missing requirement closure without changing any value or role', () => {
  const source = '{"requirements":{"requirements":[{"id":"R1","diagnosis":{"alternative":"保留 10 ft，不改写 } ] \\\" 文案"}]},"copy_master":{"entries":[]},"_page":{"complete":true}}';
  const { value, repairs } = parseStructuredJSON(source);
  expect(value.requirements.requirements[0]).toEqual({ id: 'R1', diagnosis: { alternative: '保留 10 ft，不改写 } ] " 文案' } });
  expect(value.copy_master).toEqual({ entries: [] });
  expect(repairs).toEqual([{ offset: source.indexOf(']},'), inserted: '}' }]);
});

it('leaves valid JSON, strings and fences unchanged', () => {
  const value = { text: '[]{} \\"', nested: [{ empty: [] }], number: 2.6, authorized: false };
  expect(parseStructuredJSON('```json\n' + JSON.stringify(value) + '\n```')).toEqual({ value, repairs: [] });
});

it.each([
  '{"a":[{"text":"cut off', '{"a":[{"x":1}', '{"a":[{"x":}]}',
  '{"a":1}{"b":2}', '{"a":[{"x":1},]}', '{"a":[{"x":1]}}',
  '{"a":[{"x":1 "y":2}]}', '{"authorized":tru}',
])('rejects incomplete, ambiguous or value-changing repair: %s', text => {
  expect(() => parseStructuredJSON(text)).toThrow();
});

it('repairs the same requested roles and locates errors without repeating a 12k tail', () => {
  const result = jsonRepairInstruction('x'.repeat(40000), new SyntaxError('bad JSON at position 1800'));
  expect(result).toContain('全部顶层角色');
  expect(result).not.toContain('当前单个角色');
  expect(result.length).toBeLessThan(3000);
});
