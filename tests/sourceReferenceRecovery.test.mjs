import { expect, it } from 'vitest';
import { evidenceRecords, evidencePackets, verifySourceQuotes, verifyEvidenceCoverage } from '../desktop/evidence-package.cjs';
import { userSourceContext, packetCoverageRecords } from '../desktop/user-source-context.cjs';
import { restoreParserAnnotations, recoverSourcePage } from '../desktop/source-reference-recovery.cjs';

const marker = '[内嵌图片，见同名单元格的图片引用]', misquote = '[内嵌图片，见同单元格的图片引用]';
function fixture() {
  const prefix = 'A1: 产品信息\n', line = 'A10: 02 | 尺寸1600×1600 | G10: ' + marker;
  const prompt = '用户回答：读取 f 列的英文即可\n用户回答：近圆';
  const records = evidenceRecords([{ relativePath: '需求.xlsx', source: '需求.xlsx', sourceId: 'original', fileSha256: 'a'.repeat(64), sourceStart: 0,
    text: prefix + line, locations: [{ label: '工作表 图片需求表 · G10', offset: prefix.length + line.indexOf('G10:'), end: prefix.length + line.length }] }], [], [], prompt);
  const packets = records.map(row => evidencePackets([row])[0]), context = userSourceContext(packets, prompt), original = records[0];
  const response = { requirements: { requirements: [{ requirement_id: 'R1', text: '产品伞型以用户回答为准，保留产品结构', origin: 'user_request', status: 'proposed',
    source: { path: `inputs/evidence/${packets[0].id}.json`, locator: original.id, quote: line.replace(marker, misquote) } }] },
    _coverage: [{ source_id: original.id, record_ids: ['R1'], reason: '文件要求' }, { source_id: 'user_request', record_ids: ['R1'], reason: '用户回答' }], _page: { complete: true, next: '' } };
  return { records, packets, context, response, original, line, binding: { input: 'fixture-v1', page: 0 } };
}
const ranges = prompt => ({ source_patches: JSON.parse(prompt.split('待修复条目JSON:')[1].split('\n修复条目结束。')[0]).map(item => {
  const source = item.allowedSources[0], start = source.text.indexOf('近圆');
  return { role: 'requirements', id: item.id, source_id: source.source_id, start, end: start + 2 };
}) });
function harness(data, reply = async prompt => JSON.stringify(ranges(prompt))) {
  let saved, calls = 0, reservations = 0;
  return { get saved() { return saved; }, get calls() { return calls; }, get reservations() { return reservations; },
    run: (overrides = {}) => recoverSourcePage({ ...data, pending: saved && JSON.parse(JSON.stringify(saved)), persist: async state => { saved = structuredClone(state); },
      reserve: async () => { reservations++; }, request: async prompt => { calls++; return reply(prompt); }, ...overrides }) };
}

it('restores only the known parser marker at its unique original cell with an audit and no mutation', () => {
  const data = fixture(), before = structuredClone(data.response);
  const result = restoreParserAnnotations(data.response, data.packets);
  expect(result.repairs).toHaveLength(1);
  expect(result.repairs[0]).toMatchObject({ rule: 'xlsx-dispimg-marker', source_id: data.original.id, before: data.response.requirements.requirements[0].source.quote, after: data.line, locations: [{ label: '工作表 图片需求表 · G10' }] });
  expect(result.result.requirements.requirements[0].source.quote).toBe(data.line);
  expect(result.result.requirements.requirements[0].text).toBe(before.requirements.requirements[0].text);
  expect(data.response).toEqual(before);
});

it.each(['number', 'newline', 'missing-metadata', 'wrong-path', 'conflicting-id', 'wrong-kind', 'duplicate-position'])('does not locally restore when %s breaks the strict conditions', variation => {
  const data = fixture(), row = data.response.requirements.requirements[0];
  if (variation === 'number') row.source.quote = row.source.quote.replace('1600', '1601');
  if (variation === 'newline') row.source.quote = row.source.quote.replace(' | ', '\n');
  if (variation === 'missing-metadata') data.packets = data.packets.filter(packet => packet.records[0].kind !== 'source_metadata');
  if (variation === 'wrong-path') row.source.path = 'inputs/evidence/unknown.json';
  if (variation === 'conflicting-id') row.source.source_id = 'SRC-unknown';
  if (variation === 'wrong-kind') data.packets[0].records[0].kind = 'observation';
  if (variation === 'duplicate-position') data.packets[0].records[0].text += '\n' + data.line;
  expect(restoreParserAnnotations(data.response, data.packets).repairs).toHaveLength(0);
});

it('recovers parser text locally then requests only current-user ranges, preserving every non-reference field', async () => {
  const data = fixture(), h = harness(data);
  const result = await h.run();
  expect(h.calls).toBe(1); expect(h.reservations).toBe(1);
  expect(result.audit).toMatchObject({ attempts: 1, semanticValidation: 'not_performed', status: 'references_validated_only' });
  expect(result.audit.localRepairs).toHaveLength(1); expect(result.audit.patches).toHaveLength(1);
  expect(result.authored.requirements.requirements[0]).toMatchObject({ text: data.response.requirements.requirements[0].text, origin: 'user_request', status: 'proposed', source: { locator: data.context.records[0].id, quote: '近圆' } });
  expect(verifySourceQuotes(result.authored, data.records)[0].quoteVerified).toBe(true);
  expect(() => verifyEvidenceCoverage(packetCoverageRecords(data.packets[0].records, data.context, result.authored._coverage), result.authored._coverage, result.authored)).not.toThrow();
  const replayed = await h.run();
  expect(h.calls).toBe(1); expect(replayed.audit.resultHash).toBe(result.audit.resultHash);
});

it.each(['approval', 'text', 'unknown-source', 'empty', 'duplicate', 'out-of-range'])('bounds unauthorized %s patches at two requests and does not reset on restart', async kind => {
  const data = fixture(), h = harness(data, async prompt => {
    const value = ranges(prompt), patch = value.source_patches[0];
    if (kind === 'approval') patch.status = 'confirmed';
    if (kind === 'text') patch.text = '伪造用户要求';
    if (kind === 'unknown-source') patch.source_id = 'SRC-unknown';
    if (kind === 'empty') value.source_patches = [];
    if (kind === 'duplicate') value.source_patches.push(patch);
    if (kind === 'out-of-range') patch.end = 999999;
    return JSON.stringify(value);
  });
  await expect(h.run()).rejects.toMatchObject({ code: 'SOURCE_REFERENCE_REPAIR_LIMIT' });
  expect(h.calls).toBe(2); expect(h.reservations).toBe(2);
  await expect(h.run()).rejects.toMatchObject({ code: 'SOURCE_REFERENCE_REPAIR_LIMIT' });
  expect(h.calls).toBe(2);
  expect(h.saved.working.requirements.requirements[0].text).toBe(data.response.requirements.requirements[0].text);
});

it('keeps an unknown request reserved and consumes a saved response after restart without another reservation', async () => {
  const data = fixture(); let transport = 0, receipt;
  const h = harness(data, async prompt => {
    if (!receipt) { transport++; receipt = JSON.stringify(ranges(prompt)); throw Object.assign(new Error('lost reply'), { category: 'provider_timeout' }); }
    return receipt; // Represents trackedText reconciling its completed receipt.
  });
  await expect(h.run()).rejects.toMatchObject({ category: 'provider_timeout' });
  expect(h.saved.request).toBeTruthy(); expect(h.saved.attempts).toBe(1);
  expect((await h.run()).audit.attempts).toBe(1);
  expect(transport).toBe(1); expect(h.reservations).toBe(1);
});

it('consumes a known failed attempt, including a failed-cache replay, instead of silently resending it', async () => {
  const h = harness(fixture(), async () => { throw new Error('known failed request'); });
  await expect(h.run()).rejects.toThrow('known failed request');
  expect(h.saved.request).toBeNull();
  await expect(h.run({ request: async prompt => JSON.stringify(ranges(prompt)) })).resolves.toMatchObject({ audit: { attempts: 2 } });
  expect(h.reservations).toBe(2);
});

it('refuses current-page or evidence changes without invoking a model', async () => {
  const data = fixture(), h = harness(data, async () => { throw Object.assign(new Error('unknown'), { category: 'unknown_submit' }); });
  await expect(h.run()).rejects.toThrow('unknown');
  await expect(h.run({ binding: { ...data.binding, input: 'v2' } })).rejects.toMatchObject({ code: 'SOURCE_REFERENCE_STALE' });
  expect(h.calls).toBe(1);
});

it('does not use an identical candidate word from a generated question as the user answer', async () => {
  const data = fixture();
  const prompt = '开始制作\n用户补充资料缺口：\n伞型是近圆还是方形？\n用户回答：近圆';
  const userRecords = evidenceRecords([], [], [], prompt);
  data.packets = [...data.packets.filter(packet => packet.records[0].kind !== 'user_request'), ...userRecords.map(record => evidencePackets([record])[0])];
  data.context = userSourceContext(data.packets, prompt, [{ answer: '近圆', source: { type: 'user_message' } }]);
  const h = harness(data); // Its mock deliberately picks the first (question) occurrence.
  await expect(h.run()).rejects.toMatchObject({ code: 'SOURCE_REFERENCE_REPAIR_LIMIT' });
  expect(h.saved.lastError).toContain('不是已记录的用户原句');
});

it('blocks unknown source IDs and altered mandatory copy before spending on reference repair', async () => {
  for (const kind of ['unknown', 'copy']) {
    const data = fixture();
    if (kind === 'unknown') data.response.requirements.requirements[0].source.locator = 'SRC-unknown';
    else data.response.copy_master = { entries: [{ copy_id: 'C1', text: '1601×1600', origin: 'user_document', source: { path: `inputs/evidence/${data.packets[0].id}.json`, locator: data.original.id, quote: '1600×1600' } }] };
    const h = harness(data);
    await expect(h.run()).rejects.toMatchObject({ code: 'SOURCE_REFERENCE_UNSAFE' });
    expect(h.calls).toBe(0); expect(h.reservations).toBe(0);
  }
});
