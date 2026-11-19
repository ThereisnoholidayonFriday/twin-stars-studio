export type QuestionDraft = { step: number; answers: Record<string, string>; notes: string; publicQuery: string };
export const optionSteps = ['grade', 'route', 'sample', 'mobile', 'source', 'query', 'review'] as const;
/** String storage keeps existing drafts compatible; selections are never approvals. */
export function questionDirections(answers: Record<string, string>) {
  return ['D1', 'D2', 'D3'].filter(id => (answers.directions ?? answers.direction ?? '').split(',').includes(id));
}
export function directionSampleReady(run: any, project: { assets: { id: string; url: string }[] }, direction: string): boolean {
  if (run.waiting?.samplesSkipped) return true;
  const assets = (run.assets || []).filter((a: any) => a.directionId === direction && (!run.sampleAssetIds?.length || run.sampleAssetIds.includes(a.assetId)));
  return assets.length > 0 && assets.every((a: any) => a.selfChecked && project.assets.some(item => item.id === `skill-${a.attemptId}` && item.url));
}
export function optionsPayload(draft: QuestionDraft) {
  const a = draft.answers;
  const researchEnabled = a.research !== 'off';
  if (a.research !== undefined && !['on', 'off'].includes(a.research)) throw new Error('请选择是否开展外部研究。');
  if (!['S', 'A', 'B', 'C'].includes(a.grade) || !['model_api', 'lovart'].includes(a.route) || !['single', 'integrated_set'].includes(a.sample) || !['off', 'on'].includes(a.mobile) || !['off', 'psd', 'psb', 'psd,psb'].includes(a.source) || researchEnabled && !draft.publicQuery.trim()) throw new Error('请完成每项选择并填写公开搜索关键词。');
  const scope = [...new Set((a.sourceScope ?? '*').split(/[,，\s]+/).filter(Boolean))];
  const mobileSize = a.mobileSize?.match(/^\s*(\d+)\s*[×xX*]\s*(\d+)\s*$/);
  if (a.mobile==='on' && (!a.mobilePurpose?.trim() || !mobileSize || !mobileSize.slice(1).every(n=>Number(n)>0&&Number(n)<=8192))) throw new Error('请补充移动端用途和具体宽高，避免自行猜测尺寸。');
  if (a.source !== 'off' && (!scope.length || scope.includes('*') && scope.length > 1 || scope.some(id => id !== '*' && !/^[A-Za-z0-9_-]+$/.test(id)))) throw new Error('请指定有效源文件范围：* 或具体资产 ID。');
  return { choices: { research_enabled: researchEnabled, grade: a.grade, generation_route: a.route, sample_mode: a.sample, mobile_enabled: a.mobile === 'on', source_export: { enabled: a.source !== 'off', formats: a.source === 'off' ? [] : a.source.split(','), asset_ids: a.source === 'off' ? [] : scope } }, publicQuery: researchEnabled ? draft.publicQuery.trim() : '', notes: [draft.notes.trim(),a.mobile==='on'?`移动端追加要求：每个选定方向新增一张${a.mobilePurpose.trim()}，${Number(mobileSize![1])}×${Number(mobileSize![2])} 像素；沿用已确认产品与文案，纳入当前资产计划和预算。`:''].filter(Boolean).join('\n') };
}
export function readQuestionDraft(key: string, publicQuery: string): QuestionDraft {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (value && Number.isInteger(value.step) && value.step >= 0 && value.step < optionSteps.length && value.answers && typeof value.answers === 'object' && Object.values(value.answers).every(item => typeof item === 'string') && typeof value.notes === 'string' && typeof value.publicQuery === 'string') return value;
  } catch { /* Unavailable or invalid drafts never act as approvals. */ }
  return { step: 0, answers: {}, notes: '', publicQuery };
}

/** Both actual-sample and skipped-sample cards use identical selection semantics. */
export function toggleQuestionDirection(selected: string[], direction: string, multi: boolean): string[] {
  if (!['D1', 'D2', 'D3'].includes(direction)) return selected;
  if (!multi) return [direction];
  return ['D1', 'D2', 'D3'].filter(id => id === direction ? !selected.includes(id) : selected.includes(id));
}