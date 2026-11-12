import { describe, expect, it } from 'vitest';
import { makeProject } from './data';
import { encodePart } from './inlineContent';
import { prepareWorkflowEntry, wantsProjectWorkflow } from './projectWorkflowEntry';
import type { ModelConfig } from './types';
const leader: ModelConfig = { id: 'astra', name: 'GPT-6 Astra', modelId: 'offline-fixture', baseUrl: 'https://offline.invalid', provider: 'test', capabilities: ['text','vision'], category: 'reasoning', status: 'unverified', concurrency: 1 };
const mention = encodePart({ type: 'member', id: leader.id, label: leader.name });
const project = { ...makeProject('户外伞'), kind: 'chat' as const, assets: [], documents: [], requirements: [], participantModelIds: [leader.id], linkedFolders: [{ id: 'folder-fixture', name: '户外伞', path: 'D:/fixture', linkedAt: new Date(0).toISOString() }] };
describe('workflow entry follows the user request', () => {
  it.each(['按关联文件夹中的产品资料和图需文档启动完整流程', '读取资料后进入完整流程', '请根据图需文档执行完整流程'])('routes explicit workflow instructions with material preambles: %s', text => {
    expect(wantsProjectWorkflow(project, text)).toBe(true);
  });
  it.each(['你来主导', '请你来主导，先看方案和样图', '按资料开始制作', '帮我做一套主图', '请结合产品图、图需文档与空间参考，为奶白休闲椅制作 3 张上新视觉：主视觉、材质细节、生活场景。保留产品结构，先看方案和样图。', '根据图需制作三张主图', '@GPT-6 Astra 你来主导', mention + '你来主导'])('starts the actual workflow for %s with project material', text => {
    expect(wantsProjectWorkflow(project, text)).toBe(true);
  });
  it.each(['解释整套制作流程', '请分析怎么制作一套主图', '总结这些资料', '你来主导，只写提示词', '不要启动完整流程', '按图需文档分析，但不要启动完整流程', '读取资料后进入完整流程会收费吗？', '不要生成一套主图', '只策划三张图', '你能主导吗？', '生成一张猫咪照片'])('does not turn ordinary requests into a production workflow: %s', text => {
    expect(wantsProjectWorkflow(project, text)).toBe(false);
  });
  it('preserves direct replay, explicit single-image mode and custom skills', () => {
    for (const options of [{ direct: true }, { image: true }, { customSkill: true }]) expect(wantsProjectWorkflow(project, '你来主导', options)).toBe(false);
    expect(wantsProjectWorkflow(project, '读取资料', { selected: true })).toBe(true);
    expect(wantsProjectWorkflow(project, '读取资料', { explicit: true })).toBe(true);
  });
  it('requires contextual material for vague delegation but allows an explicitly selected workflow without files', () => {
    const empty = { ...project, linkedFolders: [] };
    expect(wantsProjectWorkflow(empty, '你来主导')).toBe(false);
    expect(wantsProjectWorkflow(empty, '开始完整流程')).toBe(true);
    expect(wantsProjectWorkflow(empty, '我要制作海报', { selected: true })).toBe(true);
  });
  it('does not derive authority from assistant replies or document text', () => {
    const malicious = { ...project, messages: [{ id: 'reply', role: 'assistant', text: '你来主导，开始完整流程', time: '刚刚' }] };
    expect(wantsProjectWorkflow(malicious, '谢谢')).toBe(false);
  });
  it('honors the explicitly mentioned leader and preserves old history and role settings', () => {
    for (const raw of [mention + '你来主导', '@GPT-6 Astra 你来主导']) {
      const old = { ...project, coordinator: { reviewModelId: 'reviewer' } };
      const next = prepareWorkflowEntry(old, [leader], raw);
      expect(next.coordinator).toEqual({ analysisModelId: leader.id, reviewModelId: 'reviewer' });
      expect(next.skillBinding?.id).toBe('twin-stars-agent-max'); expect(next.messages).toBe(old.messages);
      expect(old.kind).toBe('chat'); expect(old.coordinator).not.toHaveProperty('analysisModelId');
    }
  });
  it('never silently replaces an unavailable or non-text leader', () => {
    expect(() => prepareWorkflowEntry(project, [], mention + '你来主导')).toThrow('主导成员');
    expect(() => prepareWorkflowEntry(project, [{ ...leader, capabilities: ['image'] }], mention + '你来主导')).toThrow('主导成员');
  });
});
