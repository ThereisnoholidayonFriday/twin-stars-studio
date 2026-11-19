const path = require('node:path');
const {read,hash,id}=require('./service-storage.cjs');
const {verifiedUploadObservation}=require('./verified-upload-vision.cjs');
const {createUploadVisionCoordination}=require('./upload-vision-coordination.cjs');
const {SOURCE_PROTOCOL}=require('./source-observer.cjs');
const blocked=message=>Object.assign(new Error(message),{code:'FOLDER_UPLOAD_VISUAL_UNAVAILABLE',category:'configuration'});
/** Read-only project bridge. Associated misses NEVER authorize a model fallback. */
function createFolderUploadVisionLookup({profile,projectId,documents,model,materials}){
 id(projectId);
 const current=new Map((documents||[]).filter(d=>d?.id&&!d.deletedAt&&!d.archivedAt&&typeof d.sourceData==='string'&&d.sourceData.length>0).map(d=>[id(d.id),hash(Buffer.from(d.sourceData,'base64'))]));
 const ids=[...current.keys()];
 if(!ids.length)return undefined;
 const candidatesFor=async fragment=>{
  const candidates=[];
  for(const documentId of ids){if(current.get(documentId)!==fragment.fileSha256)continue;const record=await read(path.join(profile,'upload-vision',hash([projectId,documentId])+'.json'));if(record&&record.projectId!==projectId)throw blocked('上传视觉记录项目身份不匹配。');if(record?.sourceVersion===fragment.fileSha256)candidates.push(documentId);else { const source=await createUploadVisionCoordination(profile).withClaim({projectId,documentId,sourceVersion:fragment.fileSha256}, c=>c.readSourceState()); if(source&&['requesting','unknown'].includes(source.status))candidates.push(documentId); }}
  return candidates;
 };
 const lookup=async fragment=>{
  if(fragment.kind!=='image')return null;
  const candidates=await candidatesFor(fragment);
  if(!candidates.length)return null;
  if(!model)throw blocked('关联上传视觉资料缺少明确模型配置。');
  const extracted=await materials.extract({projectId,folderId:fragment.folderId,fileId:fragment.fileId,version:fragment.version});
  const bytes=Buffer.from(extracted.sourceData,'base64');
  if(hash(bytes)!==fragment.fileSha256||extracted.file.version!==fragment.version)throw blocked('关联目录原件版本已变化，未复用或发送模型。');
  const index=Number(fragment.sourceId.slice(fragment.sourceId.lastIndexOf(':')+1));
  const actual=(await materials.fragments(fragment.folderId,fragment.fileId,index,1,fragment.version))[0];
  if(!actual||actual.sourceId!==fragment.sourceId||actual.fileSha256!==hash(bytes)||actual.locator!==fragment.locator||actual.image?.source!==fragment.image?.source)throw blocked('关联目录片段签名已变化，未复用或发送模型。');
  let missing=false;
  for(const documentId of candidates){
   const hit=await verifiedUploadObservation(profile,{projectId,documentId,bytes,model,imageSource:actual.image.source,locator:actual.locator});
   if(hit)return {protocol:SOURCE_PROTOCOL,observer:{model:model.modelId,provider:model.baseUrl,role:'auxiliary_visual_observation'},observation:hit.observation,projectBinding:{projectId,documentId},reusedVisual:hit.provenance};
   missing=true;
  }
  if(missing)throw blocked('同原件的上传视觉观察尚未覆盖当前片段或模型已改变；保留待处理，不从关联目录重复付费读取。');
  return null;
 };
 lookup.canBatch=async fragment=>(await candidatesFor(fragment)).length===0;
 return lookup;
}
module.exports={createFolderUploadVisionLookup};
