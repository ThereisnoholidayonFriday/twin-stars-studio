import { expect, it } from 'vitest';
import { optionsPayload } from './coordinatorQuestions';
it('requires every explicit choice rather than treating defaults or a closed card as approval', () => {
  expect(() => optionsPayload({ step: 6, answers: {}, notes: '', publicQuery: '收纳' })).toThrow('每项选择');
  expect(() => optionsPayload({ step: 6, answers: { grade:'B',route:'model_api',sample:'single',mobile:'off',source:'off' }, notes:'',publicQuery:' ' })).toThrow('关键词');
});
it('submits exact answers and supplemental text including an opted-in source format', () => {
  const result = optionsPayload({step:6,answers:{grade:'A',route:'lovart',sample:'integrated_set',mobile:'on',source:'psd,psb'},notes:' 保留产品颜色 ',publicQuery:' 桌面收纳 '});
  expect(result.choices).toEqual({grade:'A',generation_route:'lovart',sample_mode:'integrated_set',mobile_enabled:true,source_export:{enabled:true,formats:['psd','psb'],asset_ids:['*']}});
  expect(result.notes).toBe('保留产品颜色');
  expect(result.publicQuery).toBe('桌面收纳');
});
