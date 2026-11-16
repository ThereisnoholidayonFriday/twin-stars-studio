import { expect, it } from 'vitest';
import { evidenceRecords, evidencePackets, verifySourceQuotes } from '../desktop/evidence-package.cjs';
import { userSourceContext, normalizeUserSourceReferences } from '../desktop/user-source-context.cjs';
import { recoverSourcePage, graphOptions } from '../desktop/source-reference-recovery.cjs';
import { normalizeSourceEnvelope } from '../desktop/source-control-envelope.cjs';
import { mergePages } from '../desktop/control-pages.cjs';

function fixture() {
  const prompt = '制作产品图。\n用户补充资料缺口：\n请选择近圆或方形\n用户回答：近圆';
  const packets = evidencePackets(evidenceRecords([], [], [], prompt));
  const context = userSourceContext(packets, prompt, [{ answer: '近圆', source: { type: 'user_message' } }]);
  const entry = context.entries[0], catalog = { source_id: entry.source_id, locator: entry.source_id, path: entry.path, material_role: 'user_message' };
  const bundle = { product_master: { evidence_sources: [catalog], facts: [{ fact_id: 'F', origin: 'user_message', text: '近圆', evidence: [{ ...catalog, quote: '近圆' }] }] } };
  const check = value => verifySourceQuotes(value, packets.flatMap(p => p.records), graphOptions(packets, false, context));
  return { packets, context, entry, catalog, bundle, check };
}

it('accepts a canonical quote-free catalog while still checking its consuming fact quotation', () => {
  const f = fixture(), raw = structuredClone(f.bundle), normalized = normalizeUserSourceReferences(f.bundle, f.context);
  expect(normalized.result).toEqual(raw); expect(f.bundle).toEqual(raw); expect(normalized.repairs).toEqual([]);
  expect(f.check(normalized.result)[0].quoteVerified).toBe(true);
  delete f.bundle.product_master.facts[0].evidence[0].quote;
  expect(() => normalizeUserSourceReferences(f.bundle, f.context)).toThrow('逐字引文');
  expect(() => f.check(f.bundle)).toThrow('逐字引文');
});

it.each(['path','id','alias-only'])('rejects an unsafe quote-free catalog: %s', kind => {
  const f = fixture();
  if (kind === 'path') f.catalog.path = 'inputs/evidence/wrong.json';
  if (kind === 'id') f.catalog.locator = 'SRC-other';
  if (kind === 'alias-only') f.catalog.source_id = f.catalog.locator = 'user_request';
  expect(() => normalizeUserSourceReferences(f.bundle, f.context)).toThrow();
});

it('only repairs a catalog alias when a canonical identity already identifies its saved source', () => {
  const f = fixture(); f.catalog.locator = 'user_request';
  const normalized = normalizeUserSourceReferences(f.bundle, f.context);
  expect(normalized.repairs[0]).toMatchObject({ rule:'catalog-identity-only',source_id:f.entry.source_id });
  expect(normalized.result.product_master.evidence_sources[0].locator).toBe(f.entry.source_id);
});

it.each(['fact','node'])('carries the actual %s quote through a named directory without requiring a fabricated directory quote', placement => {
  const f = fixture();
  f.bundle.product_master.evidence_sources = [{ evidence_id:'E',source:f.catalog, ...(placement==='node'?{quote:'近圆'}:{}) }];
  f.bundle.product_master.facts[0].evidence = [placement==='fact'?{evidence_id:'E',quote:'近圆'}:'E'];
  const normalized=normalizeUserSourceReferences(f.bundle,f.context);
  expect(f.check(normalized.result).every(row=>row.source_ids.includes(f.entry.source_id))).toBe(true);
});

it.each(['missing','question','changed'])('never treats a directory identity as a user assertion: %s', mode => {
  const f = fixture();
  f.bundle.product_master.evidence_sources=[{evidence_id:'E',source:f.catalog}];
  f.bundle.product_master.facts[0].evidence=[{evidence_id:'E',...(mode==='missing'?{}:{quote:mode==='question'?'方形':'椭圆'})}];
  const normalized=normalizeUserSourceReferences(f.bundle,f.context);
  expect(()=>f.check(normalized.result)).toThrow();
});

it('keeps the first source page header, retaining the repeated header in an audit and every body byte', async () => {
  const f=fixture(), prior={product_master:{brand_id:'EXAMPLE',product_category:'10ft 户外产品',facts:[]}};
  const response={...f.bundle,product_master:{...f.bundle.product_master,brand_id:'',product_category:'户外产品'},_page:{complete:false,next:'更多要求'}};
  const before=structuredClone(response);let pending, calls=0;
  const run=()=>recoverSourcePage({response,pending,prior,packets:f.packets,context:f.context,binding:'stable',persist:async state=>{pending=state;},reserve:async()=>{calls++;},request:async()=>{throw Error('Unexpected call');}});
  const first=await run(),replayed=await run();
  expect(response).toEqual(before);expect(pending.working).toEqual(before);expect(calls).toBe(0);
  expect(first.audit.envelopeRepairs).toHaveLength(2);expect(replayed).toEqual(first);
  expect(first.authored.product_master).toEqual({...before.product_master,brand_id:'EXAMPLE',product_category:'10ft 户外产品'});
  expect(mergePages(prior,first.authored).product_master.facts).toEqual(before.product_master.facts);
});

it.each(['project_id','product_id','brand_id','facts'])('does not normalize contradictory identity or body: %s', key => {
  const left={product_master:{project_id:'P',product_id:'PRODUCT',brand_id:'BRAND',facts:[{fact_id:'F',text:'原文'}]}};
  const right={product_master:{[key]:key==='facts'?[{fact_id:'F',text:'改写'}]:'OTHER'}};
  expect(()=>mergePages(left,normalizeSourceEnvelope(right,left).result)).toThrow('冲突');
});

it.each([['invariants','invariant_id'],['unknown_regions','unknown_id'],['forbidden_changes','forbid_id'],['brand_rules','rule_id'],['evidence_sources','evidence_id']])('preserves stable IDs in %s across pages', (key,id) => {
  const prior={product_master:{[key]:[{[id]:'stable',text:'原文'}]}};
  expect(mergePages(prior,prior)).toEqual(prior);
  expect(()=>mergePages(prior,{product_master:{[key]:[{[id]:'stable',text:'变更'}]}})).toThrow('重复ID内容冲突');
});
