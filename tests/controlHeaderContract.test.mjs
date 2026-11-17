import { expect, it } from 'vitest';
import { normalizeControlEnvelope as normalize, VERSION } from '../desktop/source-control-envelope.cjs';
import { recoverSourcePage, recoverSavedSourcePage } from '../desktop/source-reference-recovery.cjs';
import { mergePages } from '../desktop/control-pages.cjs';
import { hash } from '../desktop/service-storage.cjs';

const authority = { projectId: 'PROJECT-A', schemaVersion: '6.0' };
const header = { schema_version: '6.0', project_id: 'PROJECT-A', product_id: 'PRODUCT-A', brand_id: 'BRAND-A', product_category: '庭院产品' };
const fields = Object.keys(header), empty = [undefined, null, '', ' \n\t '];
const context = { entries: [], records: [] };
const body = { facts: [{ fact_id: 'F', text: '原文 100 cm', evidence: [], product_id: 'OTHER-REFERENCE' }], unknown_regions: [{ unknown_id: 'G', text: '用户需要核对另一型号', evidence: [] }] };

it.each(fields.flatMap(field => empty.map(value => [field, value])))('inherits only absent header assertions (%s, %j) and preserves every body byte', (field, value) => {
  const input = { product_master: { ...header, ...body } }, prior = { product_master: { ...header } };
  if (value === undefined) delete input.product_master[field]; else input.product_master[field] = value;
  const raw = structuredClone(input), saved = structuredClone(prior), result = normalize(input, prior, authority);
  expect(input).toEqual(raw); expect(prior).toEqual(saved);
  expect(result.result.product_master).toEqual({ ...header, ...body });
  expect(result.repairs).toHaveLength(1); expect(result.repairs[0]).toMatchObject({ version: VERSION, field, after: header[field], beforePresent: value !== undefined });
});

it.each(fields.flatMap(field => [0, false, [], {}, ['PRODUCT-A']].map(value => [field, value])))('blocks invalid header types before merging (%s, %j)', (field, value) => {
  for (const side of ['prior', 'incoming']) {
    const invalid = { product_master: { ...header, [field]: value } };
    expect(() => normalize(side === 'incoming' ? invalid : { product_master: header }, side === 'prior' ? invalid : {}, authority)).toThrowError(expect.objectContaining({ code: 'CONTROL_HEADER_TYPE' }));
  }
});

it.each(fields)('blocks genuine non-empty identity disagreement (%s), including shorter category', field => {
  const input = { product_master: { [field]: field === 'product_category' ? '产品' : 'OTHER' } };
  expect(() => normalize(input, { product_master: header }, authority)).toThrowError(expect.objectContaining({ code: field === 'product_category' ? 'CONTROL_DESCRIPTION_REVIEW_REQUIRED' : 'CONTROL_HEADER_CONFLICT', details: expect.objectContaining({ field, bodyChanged: false }) }));
});

it.each(empty)('does not invent a first unresolved product identity, and permits its first later assertion (%j)', value => {
  const initial = normalize({ product_master: { product_id: value, brand_id: value, product_category: value, ...body } }, {}, authority);
  expect(initial.result.product_master).toEqual({ schema_version: '6.0', project_id: 'PROJECT-A', ...body });
  const later = normalize({ product_master: header }, JSON.parse(JSON.stringify(initial.result)), authority);
  expect(mergePages(later.prior, later.result).product_master).toEqual({ ...header, ...body });
  expect(() => normalize({ product_master: { product_id: 'OTHER' } }, later.result, authority)).toThrow('冲突');
});

const roles = ['product_master', 'requirements', 'copy_master', 'research', 'aesthetics', 'directions', 'typography', 'plan', 'prompt_source', 'revision_ledger', 'prompt_package'];
it.each(roles)('uses trusted runtime headers for %s in fresh and legacy pages without rewriting nested fields', role => {
  const body = { entries: [{ project_id: 'nested-reference', schema_version: 'other-format', text: '正文' }], product_id: 'kept-reference' };
  const first = normalize({ [role]: { ...body, project_id: null, schema_version: '' } }, {}, authority);
  expect(first.result[role]).toEqual({ ...body, project_id: 'PROJECT-A', schema_version: '6.0' });
  const next = normalize({ [role]: { project_id: '', schema_version: null } }, first.result, authority);
  expect(mergePages(next.prior, next.result)).toEqual(first.result);
  for (const field of ['project_id', 'schema_version']) {
    expect(() => normalize({ [role]: { ...body, [field]: 'foreign' } }, {}, authority)).toThrow('冲突');
    expect(() => normalize({}, { [role]: { ...body, [field]: 'foreign' } }, authority)).toThrow('冲突');
  }
});

it('does not borrow product identity from another role, change nested evidence or weaken stable-ID body conflict', () => {
  const value = normalize({ requirements: { product_id: '' }, product_master: { product_id: null } }, { research: { product_id: 'OTHER' } }, authority);
  expect(value.result.requirements.product_id).toBe('');
  expect(value.result.product_master.product_id).toBeUndefined();
  const prior = { product_master: { ...header, ...body } };
  const next = normalize({ product_master: { facts: [{ ...body.facts[0], text: '改写 200 cm' }] } }, prior, authority);
  expect(() => mergePages(next.prior, next.result)).toThrow('重复ID内容冲突');
});

it('replays the blank/null headers of a saved cross-packet response with no extra calls and unchanged raw checkpoints', async () => {
  const prior = { product_master: header, requirements: { schema_version:'6.0',project_id:'PROJECT-A',requirements:[] } };
  const response = { product_master: { product_id: '', brand_id: null, product_category: ' ', facts: [] }, requirements: { project_id: '', schema_version: null, requirements: [] }, _page: { complete: true, next: '' }, _coverage: [] };
  const checkpoint = { result: response, coverage:[], page: 1, done: true, guard: { calls: 16 } };
  const before = hash(checkpoint), saved = recoverSavedSourcePage(checkpoint, [], context, prior, authority);
  expect(hash(checkpoint)).toBe(before); expect(saved.envelopeRepairs.length).toBeGreaterThan(0);
  expect(saved.result.product_master.product_id).toBe(header.product_id);
  let persisted, calls = 0;
  const args = { response, prior, authority, packets: [], context, binding: { response: hash(response), page: 0 }, persist: async state => { persisted = JSON.parse(JSON.stringify(state)); }, reserve: async () => { calls++; }, request: async () => { throw Error('No calls allowed'); } };
  const first = await recoverSourcePage(args), restarted = await recoverSourcePage({ ...args, pending: persisted });
  expect(restarted).toEqual(first); expect(calls).toBe(0); expect(persisted.working).toEqual(response);
  await expect(recoverSourcePage({ ...args, pending: persisted, binding: { page:1 } })).rejects.toMatchObject({ code:'SOURCE_REFERENCE_STALE' });
  await expect(recoverSourcePage({ ...args, response: { ...response, product_master: { product_id:'OTHER' } } })).rejects.toMatchObject({ code:'CONTROL_HEADER_CONFLICT' });
  expect(calls).toBe(0);
});

it('validates source references against the canonical overlay when a legacy first header was unresolved', async () => {
  const prior = { product_master: { product_id: null, brand_id: '', product_category: ' ' } };
  const response = { product_master: { ...header, facts: [] }, _page: { complete:true,next:'' } };
  const before = structuredClone(prior);
  const value = await recoverSourcePage({ response, prior, authority, packets:[],context,binding:'first-assertion',persist:async()=>{},reserve:async()=>{throw Error('No calls');},request:async()=>{throw Error('No calls');} });
  expect(value.authored.product_master).toEqual({ ...header, facts: [] });
  expect(prior).toEqual(before);
  expect(value.audit.envelopeRepairs.filter(r=>r.side==='prior')).toHaveLength(5);
});
