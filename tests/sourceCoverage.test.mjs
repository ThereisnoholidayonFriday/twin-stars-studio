import { expect, it } from 'vitest';
import { evidencePackets, evidenceRecords, verifyEvidenceCoverage, verifySourceQuotes } from '../desktop/evidence-package.cjs';
import { userSourceContext, normalizeUserSourceReferences } from '../desktop/user-source-context.cjs';
import { graphOptions } from '../desktop/source-reference-recovery.cjs';

function setup() {
  const prompt = '制作产品图。\n用户补充资料缺口：\n请确认颜色和尺寸\n用户回答：蓝色';
  const records = evidenceRecords([{ source: '需求.txt', text: '蓝色产品，100 cm。' }], [], [], prompt), packets = records.map(record => evidencePackets([record])[0]);
  const context = userSourceContext(packets, prompt, [{ answer: '蓝色', source: { type: 'user_message' } }]);
  const source = { path: `inputs/evidence/${packets[0].id}.json`, locator: records[0].id, quote: '100 cm' };
  const bundle = { product_master: {
    facts: [{ fact_id: 'F', text: '规格100 cm', evidence: [source] }], invariants: [{ invariant_id: 'P', text: '保持100 cm规格', evidence: [source] }],
    unknown_regions: [{ unknown_id: 'G', text: '尺寸来源待确认', evidence: [] }], forbidden_changes: [{ forbid_id: 'X', text: '不得改变规格', source }],
    brand_rules: [{ rule_id: 'B', text: '按指定规格呈现', evidence: [source] }],
  }, requirements: { requirements: [{ requirement_id: 'R', text: '100 cm', source }] }, copy_master: { entries: [{ copy_id: 'C', text: '100 cm', source }] } };
  const coverage = records.map((record, i) => ({ source_id: record.id, record_ids: i ? [] : ['F','P','G','X','B','R','C'], reason: '已记录规格、保护项和待确认缺口' }));
  const validate = (rows=coverage, value=bundle) => verifyEvidenceCoverage(records, rows, value, graphOptions(packets));
  return { records, packets, context, source, bundle, coverage, validate };
}

it('migrates actual typed controls without removing, renaming or changing any original record or coverage ID', () => {
  const f=setup(), before=structuredClone(f.bundle), raw=structuredClone(f.coverage), result=f.validate();
  expect(f.bundle).toEqual(before); expect(f.coverage).toEqual(raw);
  expect(result.coverage.map(row=>row.record_ids)).toEqual(raw.map(row=>row.record_ids));
  expect(result.audit.targets.map(row=>[row.kind,row.state])).toEqual([
    ['fact','recorded'],['protection','source_bound'],['gap','unresolved'],['restriction','source_bound'],['brand_rule','source_bound'],['requirement','recorded'],['copy','recorded'],
  ]);
  expect(result.audit.auxiliaryQuoteChecks).toHaveLength(3);
  expect(f.validate(result.coverage).coverage).toEqual(result.coverage);
  expect(result.audit).toMatchObject({ modelCalls:0,semanticValidation:'not_performed' });
});

it('records a saved intake question only as unresolved context, never as a user fact', () => {
  const f=setup();
  f.bundle.product_master.unknown_regions[0].evidence=[{path:'user_request',locator:'user_request',quote:'请确认颜色和尺寸'}];
  const normalized=normalizeUserSourceReferences(f.bundle,f.context);
  const source=normalized.result.product_master.unknown_regions[0].evidence[0];
  expect(source.source_scope).toBe('unresolved_context');
  const checked=f.validate(f.coverage,normalized.result);
  expect(checked.audit.targets.find(row=>row.record_id==='G')).toMatchObject({kind:'gap',state:'unresolved',evidence_source_ids:[f.context.entries[0].source_id]});
  const promoted={product_master:{facts:[{fact_id:'F-question',origin:'user_request',evidence:[source]}]}};
  expect(()=>normalizeUserSourceReferences(promoted,f.context)).toThrow('未决问题上下文');
  expect(()=>verifySourceQuotes(promoted,f.records,graphOptions(f.packets))).toThrow('未决问题上下文');
});

it('keeps an explicit answer overriding a document separate from the document handled by the coverage row', () => {
  const f=setup();
  f.bundle.product_master.invariants[0].evidence=[{path:'user_request',locator:'user_request',quote:'蓝色'}];
  const normalized=normalizeUserSourceReferences(f.bundle,f.context), result=f.validate(f.coverage,normalized.result);
  expect(result.coverage[0].source_id).toBe(f.records[0].id);
  expect(result.coverage[0].record_refs.find(row=>row.kind==='protection').evidence_source_ids).toEqual([f.context.entries[0].source_id]);
});

it.each(['unknown-id','arbitrary-collection','duplicate-id','empty-gap','unbound-protection','changed-quote','wrong-path','unknown-SRC','promoted-gap','wrong-kind','wrong-version','question-as-protection'])('blocks unsafe coverage: %s', mode=>{
  const f=setup(); let coverage=f.coverage,bundle=f.bundle;
  if(mode==='unknown-id')coverage[0].record_ids.push('MISSING');
  if(mode==='arbitrary-collection')bundle.product_master.extra=[{fact_id:'EXTRA'}],coverage[0].record_ids.push('EXTRA');
  if(mode==='duplicate-id')bundle.product_master.invariants[0].invariant_id='F';
  if(mode==='empty-gap')bundle.product_master.unknown_regions[0].text='';
  if(mode==='unbound-protection')bundle.product_master.invariants[0].evidence=[];
  if(mode==='changed-quote')bundle.product_master.invariants[0].evidence=[{...f.source,quote:'101 cm'}];
  if(mode==='wrong-path')bundle.product_master.invariants[0].evidence=[{...f.source,path:'inputs/evidence/other.json'}];
  if(mode==='unknown-SRC')bundle.product_master.invariants[0].evidence=[{...f.source,locator:'SRC-unknown'}];
  if(mode==='wrong-version')coverage[0].coverage_version='source-coverage-999';
  if(mode==='promoted-gap'||mode==='wrong-kind') {
    coverage=f.validate().coverage;
    const gap=coverage[0].record_refs.find(row=>row.kind==='gap');
    if(mode==='promoted-gap')gap.state='source_bound';else gap.kind='fact';
  }
  if(mode==='question-as-protection')bundle.product_master.invariants[0].evidence=[{path:f.context.entries[0].path,locator:f.context.entries[0].source_id,quote:'请确认颜色和尺寸',source_scope:'unresolved_context'}];
  expect(()=>f.validate(coverage,bundle)).toThrow();
});

it('can record an unsupported gap without fabricating a source or filling in its answer',()=>{
  const f=setup(), gap=f.bundle.product_master.unknown_regions[0];
  const result=f.validate();
  expect(result.audit.targets.find(row=>row.kind==='gap')).toMatchObject({state:'unresolved',evidence_source_ids:[]});
  expect(gap).toEqual({unknown_id:'G',text:'尺寸来源待确认',evidence:[]});
  f.coverage.pop(); expect(()=>f.validate()).toThrow('尚未处理');
});
