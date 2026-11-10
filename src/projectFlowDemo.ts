import { makeProject } from './data';
import type { Project } from './types';
import { optionsPayload, type QuestionDraft } from './coordinatorQuestions';

export type ProjectFlowDemoState = {
  version: 1; step: number; revision: number; paused?: boolean; direction?: string; directions?: string[];
  grade: 'S' | 'A' | 'B' | 'C'; mobile: boolean; source: boolean;
  route?: 'model_api' | 'lovart'; sampleMode?: 'single' | 'integrated_set'; sourceFormats?: string[]; sourceScope?: string[];
  optionDraft?: QuestionDraft; budgetExtensions?: Record<string, number>; sourceAccepted?: boolean;
  mobilePurpose?: string; mobileSize?: string;
  directionNotes?: Record<string, string>; visualStyles?: Record<string, DemoVisualStyle>;
  sampleVersions?: Record<string, number>; pendingSamples?: string[];
  revisions?: { revision: number; kind: 'direction' | 'sample'; direction: string; request: string }[];
};
export const demoLayoutPresets = [{value:'original',label:'原有版式'},{value:'airy',label:'大幅留白'},{value:'focus',label:'主体放大'},{value:'centered',label:'居中陈列'},{value:'split',label:'左右分栏'},{value:'editorial',label:'编辑拼贴'},{value:'caption',label:'上图下文'},{value:'fullbleed',label:'全幅场景'}] as const;
export type DemoVisualStyle = { layout: typeof demoLayoutPresets[number]['value']; tone: 'original' | 'warm' | 'cool' };
export const defaultDemoStyle: DemoVisualStyle = { layout: 'original', tone: 'original' };
export type DemoAction = 'tick' | 'options' | 'outline' | 'direction' | 'pause' | 'resume' | 'restart' | 'reselect' | 'source';
export const demoSteps = ['读取示例资料', '确认制作设置', '研究与策划演示', '确认三方向方案', '制作样图演示', '选择样图方向', '批量制作演示', '独立终检演示', '演示交付完成', '确认源文件范围与预算'];
export const demoDirections = [
  { id: 'D1', name: '自然留白', concept: '以产品为中心，用柔和光影和大幅留白表达舒适。', expression: '正面主体 · 左侧标题 · 统一浅色背景', copy: '把舒适，留给自己。' },
  { id: 'D2', name: '生活切片', concept: '先讲使用场景，再用细节回应品质感，形成生活叙事。', expression: '场景全幅 · 底部信息 · 远近镜头交替', copy: '给日常，一个柔软的角落。' },
  { id: 'D3', name: '触感档案', concept: '以结构与面料特写组织信息，呈现安静的编辑式版面。', expression: '细节分栏 · 编号索引 · 局部与整体并置', copy: '细腻触感，看得见。' },
];
export function initialDemoState(): ProjectFlowDemoState { return { version: 1, step: 0, revision: 0, grade: 'A', mobile: false, source: false }; }
export function demoOptions(state: ProjectFlowDemoState): QuestionDraft { return state.optionDraft || {step:0,answers:{grade:state.grade,route:state.route || 'model_api',sample:state.sampleMode || 'single',mobile:state.mobile?'on':'off',source:state.source?(state.sourceFormats?.join(',') || 'psd'):'off',sourceScope:state.sourceScope?.join(',') || '*'},notes:'',publicQuery:'休闲椅 自然光 家居视觉 编辑式版面'}; }
export function confirmDemoOptions(state: ProjectFlowDemoState, expected: number): ProjectFlowDemoState {
  if (state.step!==1 || state.revision!==expected || state.paused || (state.optionDraft?.step || 0)<3) throw new Error('请完成两组制作选项。');
  const {choices}=optionsPayload(demoOptions(state));
  return {...advanceDemo(state,'options',expected),grade:choices.grade as ProjectFlowDemoState['grade'],route:choices.generation_route as ProjectFlowDemoState['route'],sampleMode:choices.sample_mode as ProjectFlowDemoState['sampleMode'],mobile:choices.mobile_enabled,mobilePurpose:demoOptions(state).answers.mobilePurpose,mobileSize:demoOptions(state).answers.mobileSize,source:choices.source_export.enabled,sourceFormats:choices.source_export.formats,sourceScope:choices.source_export.asset_ids};
}
export const demoSampleLimit = (state: ProjectFlowDemoState, direction: string) => ({S:4,A:3,B:2,C:2}[state.grade]) + (state.budgetExtensions?.[direction] || 0);
export function extendDemoSample(state: ProjectFlowDemoState, expected: number, direction: string): ProjectFlowDemoState {
  if (state.revision!==expected || state.paused || state.step!==5 || !demoDirections.some(d=>d.id===direction) || demoSampleVersion(state,direction)<demoSampleLimit(state,direction)) throw new Error('样图额度或阶段已变化。');
  return {...state,revision:state.revision+1,budgetExtensions:{...state.budgetExtensions,[direction]:(state.budgetExtensions?.[direction] || 0)+1}};
}
export function selectedDemoDirections(state: ProjectFlowDemoState): string[] {
  return demoDirections.filter(d => (state.directions || (state.direction ? [state.direction] : [])).includes(d.id)).map(d => d.id);
}
export function demoSampleVersion(state: ProjectFlowDemoState, direction: string) {
  return state.sampleVersions?.[direction] ?? (state.step >= 5 ? 1 : 0);
}
export function reviseDemo(state: ProjectFlowDemoState, expected: number, kind: 'direction' | 'sample', direction: string, request: string, style: DemoVisualStyle): ProjectFlowDemoState {
  if (expected !== state.revision || state.paused || ![3,5,8].includes(state.step) || kind === 'sample' && state.step < 5 || !demoDirections.some(d => d.id === direction) || !request.trim()) throw new Error('当前阶段或版本已变化，请重新打开修改。');
  if (!demoLayoutPresets.some(p=>p.value===style.layout) || !['original','warm','cool'].includes(style.tone)) throw new Error('请选择有效的演示版式。');
  const sampleVersions = Object.fromEntries(demoDirections.map(d => [d.id, demoSampleVersion(state, d.id)]));
  if (sampleVersions[direction] >= demoSampleLimit(state,direction)) throw new Error('此样图的演示次数已用完。真实项目需明确追加额度，不能重置已有次数。');
  return { ...state, step: kind === 'direction' ? 3 : 4, revision: state.revision + 1, direction: undefined, directions: [], sourceAccepted:false, sampleVersions,
    pendingSamples: [...new Set([...(state.pendingSamples || []), direction])],
    directionNotes: kind === 'direction' ? { ...state.directionNotes, [direction]: request.trim() } : state.directionNotes,
    visualStyles: { ...state.visualStyles, [direction]: style },
    revisions: [...(state.revisions || []), { revision: state.revision + 1, kind, direction, request: request.trim() }],
  };
}
/** Demo-only state machine; never creates a run, approval, attempt or review. */
export function advanceDemo(state: ProjectFlowDemoState, action: DemoAction, expected: number, direction?: string | string[]): ProjectFlowDemoState {
  if (expected !== state.revision) return state;
  if (action === 'restart') return { ...initialDemoState(), revision: state.revision + 1 };
  if (action === 'pause' || action === 'resume') return { ...state, paused: action === 'pause', revision: state.revision + 1 };
  if (state.paused) return state;
  if (action === 'source') return state.step===9 && state.source ? {...state,step:8,sourceAccepted:true,revision:state.revision+1} : state;
  if (action === 'reselect') return state.step >= 6 ? { ...state, step: 5, direction: undefined, directions: [], revision: state.revision + 1 } : state;
  const directions = typeof direction === 'string' ? [direction] : direction || [];
  const validDirections = directions.length > 0 && new Set(directions).size === directions.length && directions.every(id => demoDirections.some(d => d.id === id));
  const sampleUpdate = action === 'tick' && state.step === 4 ? { sampleVersions: Object.fromEntries(demoDirections.map(d => [d.id, demoSampleVersion(state, d.id) + (!demoSampleVersion(state, d.id) || state.pendingSamples?.includes(d.id) ? 1 : 0)])), pendingSamples: [] } : {};
  const allowed = action === 'tick' ? [0, 2, 4, 6, 7].includes(state.step)
    : action === 'options' ? state.step === 1
    : action === 'outline' ? state.step === 3
    : action === 'direction' && state.step === 5 && validDirections;
  return allowed ? { ...state, ...sampleUpdate, step: state.step===7 && state.source ? 9 : state.step + 1, revision: state.revision + 1, ...(action === 'direction' ? { directions: [...directions].sort(), direction: directions.length === 1 ? directions[0] : undefined } : {}) } : state;
}
export function makeFlowDemoProject(): Project {
  const project = makeProject('完整流程演示 · 奶白休闲椅', 'set', true);
  return { ...project, kind: 'decision', mode: 'workbench', workflowDemo: initialDemoState(), stage: 'intake', skillBinding: undefined,
    subtitle: '交互演示 · 示例资料与版式，不调用模型', participantModelIds: [],
    assets: project.assets.map((asset, i) => ({ ...asset, materialRole: i ? 'reference' as const : 'product' as const })),
    documents: project.documents.map(doc => ({ ...doc, materialRole: 'requirements' })),
    messages: [{ id: `${project.id}-brief`, role: 'user', time: '刚刚', text: '【演示任务】请结合产品图、图需文档与空间参考，为奶白休闲椅制作 3 张上新视觉：主视觉、材质细节、生活场景。保留产品结构，先看方案和样图。' }],
  };
}
