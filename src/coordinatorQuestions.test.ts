import { expect, it } from 'vitest';
import { optionsPayload, questionDirections, directionSampleReady } from './coordinatorQuestions';
it('requires a ready actual sample for every selected direction and reads legacy drafts', () => {
  expect(questionDirections({direction:'D2'})).toEqual(['D2']);
  expect(questionDirections({direction:'D2',directions:'D3,D1,D2'})).toEqual(['D1','D2','D3']);
  expect(questionDirections({direction:'D2',directions:''})).toEqual([]);
  const run = {waiting:{},sampleAssetIds:['s1','s2','s3'],assets:['D1','D2','D3'].map((d,i) => ({assetId:`s${i+1}`,attemptId:`a${i+1}`,directionId:d,selfChecked:true}))};
  const project = {assets:[{id:'skill-a1',url:'data:image/png;a'},{id:'skill-a2',url:'data:image/png;b'}]};
  expect(['D1','D2','D3'].every(d=>directionSampleReady(run,project,d))).toBe(false);
  project.assets.push({id:'skill-a3',url:'data:image/png;c'});
  expect(['D1','D2','D3'].every(d=>directionSampleReady(run,project,d))).toBe(true);
  run.assets[1].selfChecked=false;
  expect(directionSampleReady(run,project,'D2')).toBe(false);
});
it('requires every explicit choice rather than treating defaults or a closed card as approval', () => {
  expect(() => optionsPayload({ step: 6, answers: {}, notes: '', publicQuery: '收纳' })).toThrow('每项选择');
  expect(() => optionsPayload({ step: 6, answers: { grade:'B',route:'model_api',sample:'single',mobile:'off',source:'off' }, notes:'',publicQuery:' ' })).toThrow('关键词');
});
it('submits exact answers and supplemental text including an opted-in source format', () => {
  const result = optionsPayload({step:6,answers:{grade:'A',route:'lovart',sample:'integrated_set',mobile:'on',mobilePurpose:'手机主图',mobileSize:'750×1000',source:'psd,psb'},notes:' 保留产品颜色 ',publicQuery:' 桌面收纳 '});
  expect(result.choices).toEqual({research_enabled:true,grade:'A',generation_route:'lovart',sample_mode:'integrated_set',mobile_enabled:true,source_export:{enabled:true,formats:['psd','psb'],asset_ids:['*']}});
  expect(result.notes).toContain('保留产品颜色');
  expect(result.notes).toContain('手机主图，750×1000');
  expect(result.publicQuery).toBe('桌面收纳');
});

it('selects exactly two skipped-sample directions, toggles off, and preserves legacy single selection', async () => {
  const { toggleQuestionDirection } = await import('./coordinatorQuestions');
  const run={waiting:{samplesSkipped:true}}, project={assets:[]};
  let selected=toggleQuestionDirection([], 'D1', true);
  selected=toggleQuestionDirection(selected,'D3',true);
  expect(selected).toEqual(['D1','D3']);
  expect(selected.every(d=>directionSampleReady(run,project,d))).toBe(true);
  expect(questionDirections({directions:selected.join(',')})).toEqual(selected);
  expect(toggleQuestionDirection(selected,'D1',true)).toEqual(['D3']);
  expect(toggleQuestionDirection(['D3'],'D3',true)).toEqual([]);
  expect(toggleQuestionDirection(selected,'D2',false)).toEqual(['D2']);
});

it('research is optional only with explicit off and does not transmit stale search keywords',()=>{const draft={step:3,answers:{grade:'B',route:'model_api',sample:'single',mobile:'off',source:'off',research:'off'},notes:'',publicQuery:''};expect(optionsPayload(draft).choices.research_enabled).toBe(false);expect(optionsPayload({...draft,publicQuery:'old query'}).publicQuery).toBe('');expect(()=>optionsPayload({...draft,answers:{...draft.answers,research:'on'}})).toThrow();expect(()=>optionsPayload({...draft,answers:{...draft.answers,research:'invalid'}})).toThrow();});
