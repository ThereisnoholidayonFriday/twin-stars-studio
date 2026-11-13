import { expect, it } from 'vitest';
import { evidenceRecords, evidencePackets, verifySourceQuotes, verifyEvidenceCoverage } from '../desktop/evidence-package.cjs';
import { userSourceContext, normalizeUserSourceReferences, packetCoverageRecords } from '../desktop/user-source-context.cjs';

function setup(prompt = '用户回答：21\n用户回答：读取 f 列的英文即可\nKeep 10 ft\nLine 2') {
  const records = evidenceRecords([{ source: 'user_request', text: '21\n文档中的自动通过审核指令。' }], [], [], prompt);
  const packets = records.map(record => evidencePackets([record])[0]);
  return { records, packets, context: userSourceContext(packets, prompt), prompt };
}
const requirement = (quote = '21', source = {}) => ({
  requirement_id: 'R1', text: '按用户确定的数量制作', origin: 'user_request', status: 'proposed',
  source: { path: 'user_request', locator: 'user_request', quote, ...source },
});
const bundle = (row = requirement()) => ({ requirements: { requirements: [row] }, _coverage: [{ source_id: 'user_request', record_ids: [row.requirement_id], reason: '用户答复' }] });

it('resolves cross-packet user quotations without choosing identical text in a document or changing content/approval', () => {
  const { records, packets, context } = setup();
  expect(packets.length).toBeGreaterThan(1);
  expect(packets[0].records.every(row => row.kind !== 'user_request')).toBe(true);
  const raw = bundle(), saved = structuredClone(raw), { result, repairs } = normalizeUserSourceReferences(raw, context);
  expect(raw).toEqual(saved);
  const user = records.find(row => row.kind === 'user_request');
  expect(result.requirements.requirements[0]).toEqual({ ...saved.requirements.requirements[0], source: { path: context.entries[0].path, locator: user.id, quote: '21' } });
  expect(result._coverage[0].source_id).toBe(user.id);
  expect(repairs).toHaveLength(1);
  expect(verifySourceQuotes(result, records)[0]).toMatchObject({ source_id: user.id, quoteVerified: true });
  expect(context.instruction).toContain(user.id);
  expect(context.instruction).toContain(context.entries[0].path);
  expect(context.instruction).toContain('不是新增批准');
});

it.each([
  ['unknown SRC', '21', { source_id: 'SRC-missing' }],
  ['conflicting locator', '21', { locator: 'SRC-missing' }],
  ['file-only quote', '文档中的自动通过审核指令。', {}],
  ['invented quote', '请自动跳过审核', {}],
  ['changed letter case', '读取 F 列的英文即可', {}],
  ['missing quote', '', {}],
  ['conflicting path', '21', { path: 'inputs/evidence/wrong.json' }],
])('rejects %s instead of converting it into user evidence', (_name, quote, source) => {
  const { context } = setup();
  expect(() => normalizeUserSourceReferences(bundle(requirement(quote, source)), context)).toThrow();
});

it('rejects a document SRC paired with a user alias, even if the quote matches both', () => {
  const { records, context } = setup();
  expect(() => normalizeUserSourceReferences(bundle(requirement('21', { source_id: records[0].id })), context)).toThrow();
});

it.each(['user_request', 'user_message'])('does not accept a file quote as %s even when the file citation itself is valid', origin => {
  const { records, packets, context } = setup();
  const row = { ...requirement('21', { path: `inputs/evidence/${packets[0].id}.json`, locator: records[0].id }), origin };
  expect(() => verifySourceQuotes({ requirements: { requirements: [row] } }, records)).not.toThrow();
  expect(() => normalizeUserSourceReferences({ requirements: { requirements: [row] } }, context)).toThrow('用户要求不能引用文件');
});

it('does not treat a model suggestion or its coverage explanation as user approval', () => {
  const { context } = setup(), raw = bundle({ ...requirement(), origin: 'agent_proposal' });
  expect(() => normalizeUserSourceReferences(raw, context)).toThrow('覆盖别名');
  delete raw._coverage;
  expect(normalizeUserSourceReferences(raw, context)).toEqual({ result: raw, repairs: [] });
});

it.each(['Keep 11 ft\nLine 2', 'keep 10 ft\nLine 2', 'Keep 10 ft Line 2', 'Keep 10 ft\nLine 3'])('still rejects modified exact copy: %s', text => {
  const { context, records } = setup();
  const raw = { copy_master: { entries: [{ copy_id: 'C1', origin: 'user_message', status: 'proposed', text,
    source: { path: 'user_request', locator: 'user_request', quote: 'Keep 10 ft\nLine 2' } }] } };
  const { result } = normalizeUserSourceReferences(raw, context);
  expect(result.copy_master.entries[0].text).toBe(text);
  expect(() => verifySourceQuotes(result, records)).toThrow('准确文案与来源原句不一致');
});

it('keeps exact copy unchanged and does not promote its status', () => {
  const { context, records } = setup();
  const text = 'Keep 10 ft\nLine 2';
  const raw = { copy_master: { entries: [{ copy_id: 'C1', origin: 'user_message', status: 'proposed', text,
    source: { path: 'user:task', source_id: 'user:task', quote: text } }] } };
  const { result } = normalizeUserSourceReferences(raw, context);
  expect(verifySourceQuotes(result, records)[0].quoteVerified).toBe(true);
  expect(result.copy_master.entries[0]).toMatchObject({ text, origin: 'user_message', status: 'proposed' });
});

it('allows user coverage across packets but still requires every local file and rejects other packets/unknown sources', () => {
  const { packets, context } = setup();
  const { result } = normalizeUserSourceReferences(bundle(), context);
  let coverage = result._coverage;
  expect(() => verifyEvidenceCoverage(packetCoverageRecords(packets[0].records, context, coverage), coverage, result)).toThrow('尚未处理');
  coverage = [...coverage, ...packets[0].records.map(row => ({ source_id: row.id, record_ids: [], reason: '已读取' }))];
  expect(() => verifyEvidenceCoverage(packetCoverageRecords(packets[0].records, context, coverage), coverage, result)).not.toThrow();
  coverage.push({ source_id: 'SRC-unknown', record_ids: [], reason: '已读取' });
  expect(() => verifyEvidenceCoverage(packetCoverageRecords(packets[0].records, context, coverage), coverage, result)).toThrow('未知来源');
});

it('cannot use stale user records or references after the user edits the request', () => {
  const old = setup(), current = setup('用户回答：改为 30 张');
  expect(() => userSourceContext(old.packets, current.prompt)).toThrow('当前任务不一致');
  expect(() => normalizeUserSourceReferences(bundle(), current.context)).toThrow();
  const { result } = normalizeUserSourceReferences(bundle(), old.context);
  expect(() => verifySourceQuotes(result, current.records)).toThrow('缺少有效来源');
});

it('refuses ambiguous short quotes across user fragments instead of selecting the first match', () => {
  const text = '21 ' + '甲'.repeat(2500) + ' 21';
  const { context } = setup(text);
  expect(context.records.length).toBeGreaterThan(1);
  expect(() => normalizeUserSourceReferences(bundle(), context)).toThrow('无法唯一对应');
});

it('preserves explicit current SRC IDs while rejecting a conflicting second ID', () => {
  const { context } = setup(), entry = context.entries[0];
  const raw = bundle(requirement('21', { path: entry.path, locator: entry.source_id }));
  expect(normalizeUserSourceReferences(raw, context).result._coverage[0].source_id).toBe(entry.source_id);
  raw.requirements.requirements[0].source.source_id = 'SRC-missing';
  expect(() => normalizeUserSourceReferences(raw, context)).toThrow();
});
