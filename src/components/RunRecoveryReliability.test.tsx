import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RunConversationContent from './RunConversationContent';
import RunRecovery from './RunRecovery';
import RunExecutionControls from './RunExecutionControls';
import SourceRefreshPreview from './SourceRefreshPreview';
import type { Project } from '../types';
import { unknownRequestBlocksResume } from '../runRecoveryState';
const budget = { version: 'V1', limits: { calls: 10, tokens: 100000, retries: 3 }, used: { calls: 10, tokens: 60000, retries: 2 }, missingUsage: 1, reportedTokens: 40000, exhausted: true, reason: '调用额度耗尽' };

it('exposes pause and stop in the conversation while refresh is busy and separates connection failures', () => {
  const html = renderToStaticMarkup(<RunConversationContent project={{assets:[]} as unknown as Project} models={[]} run={{id:'R',status:'running',workerActive:true,analysisBudget:budget}} busy error="任务操作失败" communicationError="离线" pendingAction="runs.refresh" onRun={vi.fn()} perform={vi.fn()}/>);
  expect(html).toMatch(/<button[^>]*(?<!disabled="")>暂停新增调用<\/button>/);
  expect(html).toContain('>停止新增调用并中止本地等待</button>');
  expect(html).toContain('进度连接异常：离线'); expect(html).toContain('任务操作失败');
  expect(html).toContain('分析 10/10 次'); expect(html).toContain('重试 2/3 次'); expect(html).toContain('不提供金额封顶');
});

it('a pending pause does not disable stop-wait', () => {
  const html = renderToStaticMarkup(<RunExecutionControls run={{status:'running',workerActive:true}} pending={['runs.pause']} perform={vi.fn()}/>);
  expect(html).toContain('disabled="">正在暂停新增调用');
  expect(html).toContain('class="button secondary">停止新增调用并中止本地等待');
});

it('shared-cache consumer names the owner and cannot authorize its own retry', () => {
  const html = renderToStaticMarkup(<RunRecovery run={{id:'B',failure:{kind:'model_unknown',requestId:'REQ',ownerRunId:'A',ownerProjectId:'PROJECT-A',message:'unknown'}}} busy={false} perform={vi.fn()}/>);
  expect(html).toContain('PROJECT-A'); expect(html).toContain('任务 A 发出');
  expect(html).not.toContain('确认后重试这次分析'); expect(html).not.toContain('type="checkbox"');
});

it('completed shared source replaces owner guidance with a safe ordinary resume and preserves history', () => {
  for (const state of ['completed', 'ready']) {
    const run = { id: 'B', status: 'blocked', failure: { kind: 'model_unknown', requestId: 'REQ', message: '原共享请求未知', metadata: { ownerRunId: 'A', ownerProjectId: 'PROJECT-A', sourceTextKey: 'source-1' } }, sourceDependencies: [{ sourceTextKey: 'source-1', ownerRunId: 'A', state }], failureChain: [{ code: 'TEXT_UNKNOWN', message: '原共享请求未知' }] };
    const html = renderToStaticMarkup(<RunConversationContent project={{ assets: [] } as unknown as Project} models={[]} run={run} busy={false} error="" pendingAction="" onRun={vi.fn()} perform={vi.fn()}/>);
    expect(html).toContain('共享结果已就绪，可继续当前项目读取已完成结果');
    expect(html).toContain('原共享请求未知'); expect(html).toContain('TEXT_UNKNOWN');
    expect(html).not.toContain('请切换到该项目核对'); expect(html).not.toContain('尚不能确认原请求是否完成');
    expect(html).not.toContain('确认后重试这次分析'); expect(html).not.toContain('type="checkbox"');
    expect(html.match(/<button[^>]*>继续执行<\/button>/)?.[0]).not.toContain('disabled');
    expect(unknownRequestBlocksResume(run)).toBe(false);
  }
});

it('pending, unrelated and owner-local unknown results cannot unlock a consumer resume', () => {
  const base = { id: 'B', status: 'blocked', failure: { kind: 'model_unknown', ownerRunId: 'A', sourceTextKey: 'source-1', requestId: 'REQ', message: 'unknown' } };
  for (const run of [
    { ...base, sourceDependencies: [{ sourceTextKey: 'source-1', state: 'pending' }] },
    { ...base, sourceDependencies: [{ sourceTextKey: 'source-1', state: 'unknown' }] },
    { ...base, sourceDependencies: [{ sourceTextKey: 'different-source', state: 'completed' }] },
    { ...base, failure: { ...base.failure, sourceTextKey: undefined }, sourceDependencies: [{ state: 'completed' }] },
    { ...base, failure: { ...base.failure, ownerRunId: 'B' }, sourceDependencies: [{ sourceTextKey: 'source-1', state: 'completed' }] },
  ]) {
    expect(unknownRequestBlocksResume(run)).toBe(true);
    const html = renderToStaticMarkup(<RunConversationContent project={{ assets: [] } as unknown as Project} models={[]} run={run} busy={false} error="" pendingAction="" onRun={vi.fn()} perform={vi.fn()}/>);
    expect(html).not.toContain('共享结果已就绪，可继续当前项目读取已完成结果');
    expect(html.match(/<button[^>]*>继续执行<\/button>/)?.[0]).toContain('disabled');
  }
});

it('requires explicit version-bound analysis allowance and displays failure history', () => {
  const html = renderToStaticMarkup(<RunRecovery run={{id:'R',analysisBudget:budget,failure:{kind:'validation',code:'ANALYSIS_BUDGET_EXHAUSTED',recovery:'extend-analysis-budget',message:'budget'},failureChain:[{code:'COPY_MISMATCH',message:'原始文案不一致',details:{file:'图需.xlsx',locator:'Sheet1!B2',expected:'来源要求的原文',actual:'模型修改的文字'}}],recoveryIssue:{message:'快照过期'}}} busy={false} perform={vi.fn()}/>);
  expect(html).toContain('确认追加上述分析额度'); expect(html).toContain('disabled=""');
  expect(html).toContain('COPY_MISMATCH'); expect(html).toContain('当前恢复阻塞：快照过期'); expect(html).toContain('不清零');
  expect(html).toContain('Sheet1!B2'); expect(html).toContain('来源要求的原文'); expect(html).toContain('模型修改的文字');
});
it('shows source migration differences, retained work and unknown cost before enabling confirmation', () => {
  const preview = { version: 'v1', runId: 'R', canConfirm: true, files: [{ key: 'doc', name: '图需.xlsx', status: 'changed', before: { snippet: { text: '原文案' } }, after: { snippet: { text: '新文案', truncated: true } } }], summary: { changed: 1 }, migration: { required: true, description: 'Office migration' }, affected: { retained: ['已有图片与生成次数'] }, additionalAnalysis: { required: true, exactCalls: null, exactCost: null } };
  const html = renderToStaticMarkup(<SourceRefreshPreview preview={preview} busy={false} stale={false} onConfirm={vi.fn()} onCancel={vi.fn()}/>);
  for (const text of ['原文案','新文案','已有图片与生成次数','尚未发起模型分析或生成','费用 未知','仅展示定位片段']) expect(html).toContain(text);
  expect(html).not.toContain('disabled=""');
  const stale = renderToStaticMarkup(<SourceRefreshPreview preview={preview} busy={false} stale onConfirm={vi.fn()} onCancel={vi.fn()}/>);
  expect(stale).toContain('disabled="">确认变更范围并更新资料');
});

it('explains that a rejected candidate cannot be repaired by repeatedly resuming',()=>{
 const html=renderToStaticMarkup(<RunRecovery run={{id:'R',failure:{kind:'validation',code:'CONTROL_BIND_REJECTED',recovery:'review-controls',message:'rejected',details:{candidateHash:'abc'}}}} busy={false} perform={vi.fn()}/>);
 expect(html).toContain('不会自动修复内容');expect(html).toContain('不要反复点击继续');expect(html).toContain('不提供自动覆盖事实或批准');expect(html).not.toContain('确认后重试这次分析');
});

it('offers a preview-only path for source conflicts and does not call retained text verified evidence',()=>{
 const failure={kind:'validation',code:'CONTROL_RECORD_CONFLICT',recovery:'review-source-conflict',message:'conflict',details:{comparisonKind:'accepted-vs-incoming',expected:'10 ft',actual:'12 ft',location:'.product_master.facts',identity:'fact_id:F1'}};
 const html=renderToStaticMarkup(<RunConversationContent project={{assets:[]} as unknown as Project} models={[]} run={{id:'R',status:'blocked',failure}} busy={false} error='' pendingAction='' onRun={vi.fn()} perform={vi.fn()}/>);
 expect(html).toContain('预览资料变更（不重试模型）');expect(html).toContain('已保留值（不等于已证实原文）');expect(html).toContain('新响应提出的值');expect(html).toContain('fact_id:F1');expect(html).toContain('不要为了继续而修改真实资料');
});
