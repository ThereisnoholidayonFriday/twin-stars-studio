export type QuestionDraft = { step: number; answers: Record<string, string>; notes: string; publicQuery: string };
export const optionSteps = ['grade', 'route', 'sample', 'mobile', 'source', 'query', 'review'] as const;
export function optionsPayload(draft: QuestionDraft) {
  const a = draft.answers;
  if (!['S', 'A', 'B', 'C'].includes(a.grade) || !['model_api', 'lovart'].includes(a.route) || !['single', 'integrated_set'].includes(a.sample) || !['off', 'on'].includes(a.mobile) || !['off', 'psd', 'psb', 'psd,psb'].includes(a.source) || !draft.publicQuery.trim()) throw new Error('请完成每项选择并填写公开搜索关键词。');
  return { choices: { grade: a.grade, generation_route: a.route, sample_mode: a.sample, mobile_enabled: a.mobile === 'on', source_export: { enabled: a.source !== 'off', formats: a.source === 'off' ? [] : a.source.split(','), asset_ids: a.source === 'off' ? [] : ['*'] } }, publicQuery: draft.publicQuery.trim(), notes: draft.notes.trim() };
}
export function readQuestionDraft(key: string, publicQuery: string): QuestionDraft {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (value && Number.isInteger(value.step) && value.step >= 0 && value.step < optionSteps.length && value.answers && typeof value.answers === 'object' && Object.values(value.answers).every(item => typeof item === 'string') && typeof value.notes === 'string' && typeof value.publicQuery === 'string') return value;
  } catch { /* Unavailable or invalid drafts never act as approvals. */ }
  return { step: 0, answers: {}, notes: '', publicQuery };
}
