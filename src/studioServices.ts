import { effectiveMaterialRole } from './materialClassification';
import type { ModelConfig, Project } from './types';
import { prepareModelImages } from './modelReferences';
import { projectFolders } from './projectResources';
import { readLocalFile } from './localLibrary';
import { importProjectFolders } from './projectFolderImport';
import { agentScope, runAgentTask } from './agentTasks';
export const MAX_SKILL = { id: 'twin-stars-agent-max', version: '6.0-commercial-v1-studio.3' };
export async function prepareSkillProject(project: Project): Promise<Project> {
  const folders = new Set(projectFolders(project).map(folder => folder.id));
  const assets = [];
  for (const original of project.assets) {
    const asset = { ...original, materialRole: effectiveMaterialRole(original, project) };
    if (!asset.deletedAt && !asset.archivedAt && ['import', 'canvas'].includes(asset.origin) && !asset.generatedByModelId && !(asset.origin === 'import' && !asset.parentId && !asset.layers?.length && folders.has(asset.folderSource?.folderId || ''))) {
      const [url] = await prepareModelImages([asset], new AbortController().signal); assets.push({ ...asset, url });
    } else assets.push(asset);
  }
  const prepareDocuments = async (documents: Project['documents'] = []) => Promise.all(documents.map(async original => {
    const { visualReading: _untrustedVisualReading, ...sourceDocument } = original;
    const document = { ...sourceDocument, materialRole: effectiveMaterialRole(original, project) };
    if (!document.storageKey || folders.has(document.folderSource?.folderId || '')) return document.reading && document.reading.state !== 'text-extracted' ? { ...document, content: undefined } : document;
    const blob = await readLocalFile(document.storageKey);
    if (!blob) return document.reading && document.reading.state !== 'text-extracted' ? { ...document, content: undefined } : document;
    const sourceData = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
    return { ...document, sourceData };
  }));
  return { ...project, assets, documents: await prepareDocuments(project.documents), brandDocuments: await prepareDocuments(project.brandDocuments), brandFontDocuments: await prepareDocuments(project.brandFontDocuments), brandLogoDocuments: await prepareDocuments(project.brandLogoDocuments), researchDocuments: await prepareDocuments(project.researchDocuments) };
}
export async function studioCall<T = any>(action: string, input?: unknown): Promise<T> {
  const bridge = window.studioDesktop?.services;
  if (!bridge) throw new Error('此功能需要新版 Windows 桌面安装版');
  const result = await bridge.call(action, input);
  if (!result.ok) throw new Error(result.error || '软件工具执行失败');
  return result.data as T;
}
export async function extractMaxProject(project: Project, prompt: string, onChange: (patch: Partial<Project>) => void, onProgress?: (message: string) => void, getProject?: () => Project) {
  const linkedFolders = await studioCall<Project['linkedFolders']>('materials.projectFolders', {
    project: { id: project.id, linkedFolders: project.linkedFolders, linkedFolder: project.linkedFolder }, prompt,
  });
  let latest: Project = { ...project, linkedFolders, linkedFolder: undefined };
  onChange({ linkedFolders, linkedFolder: undefined });
  let external = getProject?.();
  const result = await importProjectFolders(() => {
    const next = getProject?.();
    if (next && next !== external) { external = next; latest = next; }
    return latest;
  }, patch => { latest = { ...latest, ...patch }; onChange(patch); }, onProgress);
  if (result.report.failed) throw new Error(`部分资料尚未提取，已保存成功部分。请在项目资料中重试：${result.report.warnings.join('；')}`);
  return result.project;
}
export async function startMaxProject(project: Project, models: ModelConfig[], prompt: string, onChange: (patch: Partial<Project>) => void, onProgress?: (message: string) => void, getProject?: () => Project) {
  onProgress?.('正在检查本地配置、资料目录与存储；不会调用模型。');
  const readiness = await studioCall<{ existingRun?: any }>('workflow.preflight', { project, models });
  if (readiness.existingRun) return readiness.existingRun;
  const imported = await extractMaxProject(project, prompt, onChange, onProgress, getProject);
  onProgress?.('资料已保存，正在启动项目…');
  const result = await runAgentTask('max', { project: await prepareSkillProject(imported), models, prompt }, agentScope(project));
  return result.run;
}
export async function requestPreparedChat(model: ModelConfig, project: Project, models: ModelConfig[], prompt: string, references: Project['assets'], documents: Project['documents'], history: any[], signal: AbortSignal, onProgress: (label: string) => void, userRequest = prompt, mode = 'chat', skillBindings?: { id: string; version: string }[]) {
  const requestId = crypto.randomUUID(), started = performance.now();
  const unsubscribe = window.studioDesktop?.services?.onEvent(event => { if (event.id === requestId && event.label) onProgress(event.label); });
  const cancel = () => { void studioCall('chat.cancel', { id: requestId }); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const source: string[] = [];
    for (let i = 0; i < references.length; i += 16) source.push(...await prepareModelImages(references.slice(i, i + 16), signal));
    signal.throwIfAborted();
    const data = await runAgentTask('chat', { id: requestId, project, model, models, prompt, userRequest, mode, folders: projectFolders(project), images: references.map((image, i) => ({ name: image.name, materialRole: effectiveMaterialRole(image, project), source: source[i] })), documents: documents.map(document => ({ ...document, materialRole: effectiveMaterialRole(document, project) })), history, skillBinding: project.skillBinding, skillBindings }, agentScope(project), signal, event => onProgress(event.label || event.stage), requestId);
    signal.throwIfAborted();
    return { action: 'chat' as const, assets: [], delivery: 'complete' as const, text: data.text, awaitingInput: !!data.awaitingInput, latencyMs: performance.now() - started };
  } catch (e) { return { action: 'chat' as const, assets: [], delivery: 'failed' as const, text: signal.aborted ? '已停止，阅读记录已保留。' : (e as Error).message, latencyMs: performance.now() - started }; }
  finally { unsubscribe?.(); signal.removeEventListener('abort', cancel); }
}
