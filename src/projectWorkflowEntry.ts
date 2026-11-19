import type { ModelConfig, Project } from './types';
import { projectFolders } from './projectResources';
import { compileInline } from './inlineContent';
import { projectMemberModels } from './projectMembers';
import { supportsModelTask } from './modelCapabilities';
import { MAX_SKILL } from './studioServices';

/** Route only the current user's request; source files and assistant replies never grant execution. */
export function wantsProjectWorkflow(project: Project, text: string, options: { explicit?: boolean; direct?: boolean; image?: boolean; customSkill?: boolean; selected?: boolean } = {}) {
  if (options.direct || project.workflowDemo) return false;
  if (options.customSkill) return false;
  if (options.image) return false;
  const request = compileInline(text).text.replace(/^@项目(?:总管)?\s*/, '').replace(/^@[^@\r\n]+?\s+(?=(?:请|帮我)?(?:你|由你|开始|启动|按))/, '').trim();
  if (/(?:不要|不用|无需|别|先不|禁止).{0,8}(?:主导|接手|执行|开始|启动|完整流程|生成|制作|生图|出图)|(?:只|仅)(?:需|要|想)?(?:聊天|问答|解释|讨论|分析|总结|写|给|提供|策划|方案|提示词)|(?:提示词|prompt).{0,10}(?:怎么|如何)|(?:怎么|如何).{0,20}(?:主导|流程)|[？?]$/i.test(request)) return false;
  if (options.selected || options.explicit) return true;
  if (/^(?:请|帮我)?(?:解释|讨论|分析|总结|翻译|比较|对比|介绍|怎么|如何|为什么|能否)/.test(request) && !/(?:然后|接着|再|并).{0,10}(?:开始|执行|制作)/.test(request)) return false;
  // A named workflow is an explicit request even before any material is uploaded.
  if (/^(?:请|帮我)?(?:按|根据|结合|读取|读完|分析)[^。！？?\r\n]{0,120}(?:开始|启动|进入|执行|运行)(?:项目的?|一遍|一套)?(?:完整|整套|全套|Max|Twin\s*Stars)流程/i.test(request)) return true;
  if (/^(?:请|帮我)?(?:开始|启动|进入|运行|按|走)(?:这个|项目的|项目|一遍|一套)?(?:完整|整套|全套|整个|Max|Twin\s*Stars).{0,8}(?:流程|制作)|^(?:请)?(?:开始|启动)(?:项目|制作流程)[。！!]?$/i.test(request)) return true;
  const hasSources = !!(projectFolders(project).length || project.documents?.length || project.assets.some(a => !a.deletedAt && !a.archivedAt) || project.requirements.length);
  const delegated = /^(?:请|帮我)?(?:(?:这次|这个项目|整套|整个项目)[，,：:]?)?(?:你|由你|交给你)(?:来|全程|负责|全权)?(?:主导|接手|统筹|安排)(?:[，,。！!\s]|$)|^(?:请|帮我)?按(?:项目|现有|这些|当前|以上|这个)?资料(?:开始|进行|完成)(?:制作|完整流程)/.test(request);
  const setRequest = /(?:制作|做|生成|设计).{0,32}(?:整套|全套|一套|套图|详情页)|(?:整套|全套|一套|套图|详情页).{0,15}(?:制作|生成|设计)|(?:制作|做|生成|设计).{0,32}主图.{0,12}(?:A\+|副图)/i.test(request);
  const phasedRequest = /(?:先看|先确认|先给|先出).{0,10}(?:方案|策划).{0,10}(?:样图|预览)/.test(request);
  const multipleImages = /(?:制作|做|生成|设计).{0,12}(?:[2-9]|[1-9]\d+|[两三四五六七八九十几多]+)\s*张/.test(request);
  return setRequest || multipleImages || hasSources && (delegated || phasedRequest || project.kind !== 'chat' && project.skillBinding?.id === MAX_SKILL.id && /(?:开始|执行|制作|生成)/.test(request));
}

export function prepareWorkflowEntry(project: Project, models: ModelConfig[], raw: string): Project {
  const members = compileInline(raw).members;
  const candidates = projectMemberModels(project, models);
  const requested = [...new Set(members.length ? members.map(member => member.type === 'member' ? member.modelId || member.id : '') : candidates.filter(model => {
    const escaped = model.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp('@' + escaped + '(?=$|[\\s，,。！!？?：:])').test(raw);
  }).map(model => model.id))];
  if (requested.length > 1) throw new Error('完整流程需要一个主导成员；请只 @ 一位策划成员，其他成员继续按项目分工参与。');
  const leader = requested.length ? candidates.find(model => model.id === requested[0]) : undefined;
  if (requested.length && (!leader || !supportsModelTask(leader, 'chat'))) throw new Error('所选主导成员无法进行策划，请选择具备对话能力的项目成员。');
  return { ...project, kind: 'decision', category: 'set', skillBinding: project.skillBinding?.id === MAX_SKILL.id ? project.skillBinding : MAX_SKILL,
    ...(leader ? { activeChatModelId: leader.id, coordinator: { ...project.coordinator, analysisModelId: leader.id } } : {}) };
}
