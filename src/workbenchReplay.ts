import { compileInline, encodePart, type InlinePart } from './inlineContent';
import { messageDocumentIds } from './composerReferences';
import { isActiveItem } from './lifecycle';
import type { DocumentAsset, Message, ModelConfig, Project } from './types';

/** Reconstruct an individual model reply without borrowing the current composer draft. */
export function prepareMessageReplay(project: Project, reply: Message, models: ModelConfig[], documents: DocumentAsset[]) {
  const index = project.messages.findIndex(message => message.id === reply.id);
  if (index < 0) throw new Error('这条消息已不存在，请刷新对话后重试。');
  const source = project.messages.slice(0, index).reverse().find(message => message.role === 'user' && !message.deletedAt);
  if (!source) throw new Error('找不到原始请求，请在输入框中补充要求后发送。');
  const model = models.find(model => model.id === reply.modelId);
  if (!model) throw new Error('原生成模型已移除，请重新选择模型。');
  const parts: InlinePart[] = source.inlineParts || [{type: 'text', text: source.text}];
  const raw = parts.map(encodePart).join('');
  if (compileInline(raw).skills.length || /(?:^|\s)[/$][\w\u4e00-\u9fff-]+/.test(source.text)) throw new Error('这条回复来自技能请求，请编辑原消息后重新发送。');
  const imageIds = [...new Set([...compileInline(raw).images, ...(source.assetIds || [])])];
  const references = imageIds.map(id => project.assets.find(asset => asset.id === id && isActiveItem(asset)));
  if (references.some(asset => !asset)) throw new Error('原请求中的参考图已不可用，请恢复素材后重试。');
  for (const part of parts) if (part.type === 'image' && part.version && references.find(asset => asset?.id === part.id)?.version !== Number(part.version)) throw new Error('原参考图的版本已变化，请核对后重新发送。');
  const ids = messageDocumentIds(source, documents);
  if ((source.documentIds || []).some(id => !ids.includes(id)) || (!source.documentIds && (source.attachments?.length || 0) > ids.length)) throw new Error('原请求中的文档缺失或名称不唯一，请重新选择资料。');
  return {
    text: encodePart({type:'member',id:model.id,modelId:model.id,label:model.name})
      + parts.filter(part => part.type === 'text').map(encodePart).join('')
      + references.map(asset => encodePart({type:'image',id:asset!.id,label:asset!.name,version:String(asset!.version)})).join(''),
    image: false,
    direct: true,
    documents: ids.map(id => documents.find(document => document.id === id)!),
  };
}
