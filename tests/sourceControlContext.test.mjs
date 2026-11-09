import { expect, it } from 'vitest';
import { priorPacketContext, assertStableIds } from '../desktop/source-control-context.cjs';
import { evidenceRecords } from '../desktop/evidence-package.cjs';

const source = (text = '画布宽度 1200px；文案：清晰每一刻。', extra = {}) => ({ folderId: 'folder-a', sourceId: 'doc:0', relativePath: 'brief.txt', locator: 'brief.txt 字符 0', version: 'v1', fileSha256: 'old-file', sourceStart: 0, text, ...extra });
function fixture() {
  const records = evidenceRecords([source()], [], [], '制作产品详情图。');
  const citation = { path: 'inputs/evidence/old.json', locator: records[0].id, quote: '画布宽度 1200px' };
  const previous = {
    product_master: { product_id: 'PRODUCT', brand_id: 'BRAND', invariants: ['保留结构'], evidence_views: [{ view_id: 'VIEW-A', path: 'inputs/a.png', sha256: 'image-a' }, { view_id: 'VIEW-B', path: 'inputs/b.png', sha256: 'image-b' }], facts: [{ fact_id: 'FACT-1', text: '画布宽度 1200px', evidence: [citation] }] },
    requirements: { requirements: [{ requirement_id: 'REQ-1', text: '画布宽度 1200px', source: citation, origin: 'user_document', status: 'proposed' }] },
    copy_master: { entries: [{ copy_id: 'COPY-1', text: '清晰每一刻', source: { ...citation, quote: '清晰每一刻' }, origin: 'user_document', language: 'zh', requirement_id: 'REQ-1' }] },
  };
  return { previous, records };
}

it('returns source-matched prior records as editable context without merging or mutating them', () => {
  const { previous, records } = fixture();
  const context = priorPacketContext(previous, [records[0]], records);
  expect(context.priorMatching.requirements.requirements[0].requirement_id).toBe('REQ-1');
  expect(context.priorMatching.copy_master.entries[0].copy_id).toBe('COPY-1');
  expect(context.priorMatching.product_master.facts[0].fact_id).toBe('FACT-1');
  expect(context.priorCommon.product_master).toMatchObject({ product_id: 'PRODUCT', invariants: ['保留结构'] });
  expect(context.priorCommon.product_master).not.toHaveProperty('facts');
  expect(context.priorCommon.product_master).not.toHaveProperty('evidence_views');
  expect(context.unresolved).toEqual([]);
  context.priorMatching.requirements.requirements[0].text = '本次改为 1600px';
  expect(previous.requirements.requirements[0].text).toBe('画布宽度 1200px');
  expect(priorPacketContext(previous, [records[1]], records).matchedIds).toEqual([]);
});

it('includes only prior image bindings needed by the current packet', () => {
  const { previous } = fixture();
  const records = evidenceRecords([], [{ source: 'a.png', note: '产品正面' }], [{ name: 'a.png', path: 'inputs/a.png', sha256: 'image-a', view_id: 'VIEW-A' }]);
  const context = priorPacketContext(previous, records);
  expect(context.priorMatching.product_master.evidence_views.map(view => view.view_id)).toEqual(['VIEW-A']);
});

it('re-anchors old SRC references only in the same trusted parent when a file changes', () => {
  const { previous, records: old } = fixture();
  const current = evidenceRecords([source('新增说明。画布宽度 1200px；文案：清晰每一刻。', { version: 'v2', fileSha256: 'new-file', sourceId: 'doc:new' })]);
  expect(current[0].id).not.toBe(old[0].id);
  expect(priorPacketContext(previous, current).unresolved).toHaveLength(3);
  const context = priorPacketContext(previous, current, current, { previousRecords: old });
  expect(context.matchedIds.map(row => row.id)).toEqual(['FACT-1', 'REQ-1', 'COPY-1']);
  expect(context.matchedIds[0].sourceIds).toEqual([current[0].id]);
  const unrelated = evidenceRecords([source(undefined, { folderId: 'folder-b' })]);
  expect(priorPacketContext(previous, unrelated, unrelated, { previousRecords: old }).unresolved).toHaveLength(3);
});

it('does not claim changed quotes are unchanged or guess missing legacy source identities', () => {
  const { previous, records: old } = fixture();
  const current = evidenceRecords([source('画布宽度 1600px；文案已更换。', { version: 'v2', fileSha256: 'new-file' })]);
  const context = priorPacketContext(previous, current, current, { previousRecords: old });
  expect(context.matchedIds).toEqual([]);
  expect(context.unresolved.map(row => row.id)).toContain('REQ-1');
  const legacy = structuredClone(previous);
  legacy.requirements.requirements[0].source = { path: 'brief.txt', locator: 'brief.txt 字符 0', quote: '画布宽度 1200px' };
  expect(priorPacketContext(legacy, old).matchedIds.some(row => row.id === 'REQ-1')).toBe(true);
});

it('matches a quote crossing saved source fragments with contiguous absolute offsets', () => {
  const quote = '保留准确跨段文案';
  const records = evidenceRecords([
    source('x'.repeat(2396) + quote.slice(0, 4), { sourceId: 'p1', sourceStart: 0 }),
    source(quote.slice(4) + '尾部', { sourceId: 'p2', locator: 'brief.txt 字符 2400', sourceStart: 2400 }),
  ]);
  const previous = { copy_master: { entries: [{ copy_id: 'COPY-X', text: quote, source: { locator: records[0].id, quote } }] } };
  const context = priorPacketContext(previous, [records[1]], records);
  expect(context.matchedIds).toEqual([{ role: 'copy_master', id: 'COPY-X', sourceIds: records.map(row => row.id) }]);
});

it('preserves IDs while allowing the user to revise content under the original ID', () => {
  const { previous, records } = fixture();
  const next = structuredClone(previous);
  next.requirements.requirements[0].text = '本次改为 1600px';
  const audit = assertStableIds(previous, next, records);
  expect(audit.updated).toEqual([{ role: 'requirements', id: 'REQ-1' }]);
  expect(audit.preserved).toHaveLength(2);
});

it('rejects renamed unchanged records, silent omissions and duplicate IDs', () => {
  const { previous, records } = fixture();
  const renamed = structuredClone(previous);
  renamed.requirements.requirements[0].requirement_id = 'NEW-REQ';
  expect(() => assertStableIds(previous, renamed, records)).toThrow('不得重命名');
  const missing = structuredClone(previous);
  missing.copy_master.entries = [];
  expect(() => assertStableIds(previous, missing, records)).toThrow('COPY-1');
  const duplicated = structuredClone(previous);
  duplicated.requirements.requirements.push(duplicated.requirements.requirements[0]);
  expect(() => assertStableIds(previous, duplicated, records)).toThrow('重复');
});

it('requires an explicit current user quotation to remove an old record', () => {
  const { previous, records } = fixture();
  const current = [...records.filter(row => row.kind !== 'user_request'), ...evidenceRecords([], [], [], '制作产品详情图。本次移除旧文案，不在图中显示清晰每一刻。')];
  const next = structuredClone(previous); next.copy_master.entries = [];
  const change = { role: 'copy_master', id: 'COPY-1', action: 'remove', source_id: current.at(-1).id, quote: '移除旧文案', reason: '用户要求删除旧图内文案' };
  expect(assertStableIds(previous, next, current, [change]).removed).toEqual([{ role: 'copy_master', id: 'COPY-1', source_id: change.source_id }]);
  expect(() => assertStableIds(previous, next, current, [{ ...change, source_id: records[0].id, quote: '清晰每一刻' }])).toThrow('缺失');
  expect(() => assertStableIds(previous, next, current, [{ ...change, quote: '不存在的用户指令' }])).toThrow('缺失');
});

it('reports unresolved source loss and refuses unknown or contradictory removal records', () => {
  const { previous, records } = fixture();
  const missing = structuredClone(previous); missing.copy_master.entries = [];
  let failure;
  try { assertStableIds(previous, missing, []); } catch (error) { failure = error; }
  expect(failure.unresolved).toContainEqual(expect.objectContaining({ id: 'COPY-1' }));
  expect(() => assertStableIds(previous, previous, records, [{ role: 'requirements', id: 'REQ-1', action: 'remove' }])).toThrow('仍存在');
  expect(() => assertStableIds(previous, previous, records, [{ role: 'requirements', id: 'UNKNOWN', action: 'remove' }])).toThrow('未知');
});

it('allows equal text from a genuinely different source when the old ID remains', () => {
  const { previous, records } = fixture();
  const other = evidenceRecords([source(undefined, { folderId: 'folder-b', fileSha256: 'other-file' })]);
  const next = structuredClone(previous);
  next.requirements.requirements.push({ ...next.requirements.requirements[0], requirement_id: 'NEW-INDEPENDENT', source: { locator: other[0].id, quote: '画布宽度 1200px' } });
  expect(assertStableIds(previous, next, [...records, ...other]).preserved).toHaveLength(3);
});
