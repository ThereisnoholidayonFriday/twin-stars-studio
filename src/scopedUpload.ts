import type { DocumentAsset } from './types';
export function registerScopedDocument(current: DocumentAsset[], document: DocumentAsset, allowCreate: boolean) {
  const existing=current.find(item=>item.id===document.id);
  if(existing){if(existing.storageKey!==document.storageKey)throw Error('资料原件已替换，未覆盖当前版本。');return current;}
  if(!allowCreate)throw Error('资料未登记或已移除，请在待恢复列表明确确认恢复。');
  return [...current,document];
}
export function mergeScopedParsed(current: DocumentAsset[], source: DocumentAsset, parsed: DocumentAsset) {
  const item=current.find(item=>item.id===source.id);
  if(!item||item.storageKey!==source.storageKey||parsed.id!==source.id||parsed.storageKey!==source.storageKey||item.content!==source.content||item.reading?.version!==source.reading?.version||item.folderSource?.version!==source.folderSource?.version)throw Error('解析期间资料已移除或更新，未覆盖当前记录。');
  return current.map(doc=>doc.id===source.id?{...doc,content:parsed.content,status:parsed.status,reading:parsed.reading}:doc);
}
export function localUploadScope(scopeKey:string){return scopeKey.endsWith(':assets')?'project:'+scopeKey.slice(0,-7)+':documents':'local-files:'+scopeKey;}
import type { Asset } from './types';
export function mergeUploadImages(current:{id:string;assets:Asset[]},expectedId:string,registered:DocumentAsset[],sources:DocumentAsset[],images:Asset[]){
 if(current.id!==expectedId||sources.some(doc=>!registered.some(item=>item.id===doc.id&&item.storageKey===doc.storageKey)))throw Error('资料已移除或范围已切换，未写入图片。');
 const added=images.filter(image=>!current.assets.some(item=>item.id===image.id));
 return {assets:[...current.assets,...added],addedIds:added.map(image=>image.id)};
}
