import type { Asset, DocumentAsset, ModelConfig, Project } from './types';
import { projectMaterialDocuments } from './projectMaterials';
import { readLocalFile } from './localLibrary';
import { studioCall } from './studioServices';
type Visual = NonNullable<DocumentAsset['visualReading']>;
export function visualConsentIdentity(projectId:string, doc:DocumentAsset|undefined, model:ModelConfig|undefined){return JSON.stringify([projectId,doc?.id,doc?.storageKey,doc?.reading?.version,doc?.folderSource?.version,model || null]);}
const groups = ['documents','brandDocuments','brandLogoDocuments','brandFontDocuments','researchDocuments'] as const;
export function currentVisualReading(projectId: string, doc: DocumentAsset) {
 try {
 const v=doc.visualReading;
 if(!v || typeof doc.storageKey!=='string' || !doc.storageKey || typeof v.sourceVersion!=='string' || !Array.isArray(v.warnings) || v.warnings.some(w=>typeof w!=='string') || !Number.isInteger(v.readCount) || v.readCount<0 || !Number.isInteger(v.imageCount) || v.imageCount<0 || !['original-image','pdf-pages','embedded-images'].includes(v.scope) || v.projectId!==projectId || v.documentId!==doc.id || v.sourceStorageKey!==doc.storageKey || !/^[a-f\d]{64}$/i.test(v.sourceVersion) || doc.reading && doc.reading.version!==v.sourceVersion)return undefined;
 if(v.units){
   if(!Array.isArray(v.units) || v.units.length>12 || v.units.some(u=>!u || typeof u!=='object' || typeof u.id!=='string' || typeof u.locator!=='string' || typeof u.imageHash!=='string' || u.status==='ready' && typeof u.observation!=='string' || u.kind!==(v.scope==='pdf-pages'?'page':v.scope==='embedded-images'?'embedded-image':'original-image')))return undefined;
   if(v.coverageVersion!=='upload-visual-coverage-1' || !/^[a-f\d]{64}$/i.test(v.coverageHash || '') || new Set(v.units.map(u=>u.id)).size!==v.units.length)return undefined;
   if(v.units.some(u=>!u.locator || !/^[a-f\d]{64}$/i.test(u.id) || !/^[a-f\d]{64}$/i.test(u.imageHash) || !['pending','ready','unknown'].includes(u.status) || u.kind==='page' && (!Number.isInteger(u.page) || u.page!<1 || v.totalPages!==undefined && u.page!>v.totalPages) || u.status==='ready' && (!u.observation?.trim() || !/^[a-f\d]{64}$/i.test(u.digest || ''))))return undefined;
   if(v.readCount!==v.units.filter(u=>u.status==='ready').length || v.imageCount!==v.units.length || ['ready','partial'].includes(v.status) && !v.readCount)return undefined;
 }else if(v.status==='ready' && (v.scope!=='original-image' || v.readCount!==1 || v.imageCount!==1 || typeof v.observation!=='string' || !v.observation.trim()))return undefined;
 return v;
 }catch{return undefined;}
}
const verifiedRecords=new WeakMap<object,string>();
async function shaText(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');}
export async function verifyVisualContent(value:Visual):Promise<boolean>{
 try{
   if(value.units){
     if(value.units.length>12 || value.units.some(u=>(u.observation?.length || 0)>200000))return false;
     const manifest=[value.sourceVersion,value.coverageVersion,value.scope,value.totalPages || null,value.totalExtracted,value.units.map(({id,locator,page,imageHash})=>({id,locator,page,imageHash}))];
     if(await shaText(JSON.stringify(manifest))!==value.coverageHash)return false;
     for(const unit of value.units)if(unit.status==='ready' && await shaText(unit.observation || '')!==unit.digest)return false;
   }else if(value.status==='ready' || value.status==='partial'){
     const digest=(value as Visual & {digest?:string}).digest;
     if(!value.observation || value.observation.length>200000 || !digest || await shaText(value.observation)!==digest)return false;
   }
   return true;
 }catch{return false;}
}
export async function verifyProjectVisualReadings(project:Project){
 let characters=0;
 for(const doc of projectMaterialDocuments(project).slice(0,512)){
   const v=currentVisualReading(project.id,doc);if(!v)continue;
   const signature=JSON.stringify(v);characters+=signature.length;if(characters>2*1024*1024)break;
   if(verifiedRecords.get(v)===signature)continue;
   if(await verifyVisualContent(v) && signature===JSON.stringify(v))verifiedRecords.set(v,signature);
 }
}
export function verifiedVisualReading(projectId:string,doc:DocumentAsset){const v=currentVisualReading(projectId,doc);if(!v)return undefined;return v.readCount===0 || verifiedRecords.get(v)===JSON.stringify(v)?v:undefined;}
export function visualReadingLabel(projectId: string, doc: DocumentAsset) {
 const v=verifiedVisualReading(projectId,doc);
 if(!v)return doc.visualReading?'视觉记录未通过来源、覆盖或内容校验 · 未复用':'尚未完成视觉理解';
 if(v.status==='ready'||v.status==='partial'){
   const scope=v.scope==='pdf-pages'?'PDF实际渲染页':v.scope==='embedded-images'?'提取的栅格嵌图（不代表整页）':'原图';
   const total=v.scope==='pdf-pages'?(v.totalPages || v.imageCount):v.scope==='embedded-images'?(v.totalExtracted || v.imageCount):v.imageCount;
   const complete=v.scope==='original-image'?v.readCount===1:v.scope==='pdf-pages' && v.coverageComplete===true && v.readCount===v.totalPages && new Set(v.units?.map(u=>u.page)).size===v.totalPages;
   return scope+'观察 '+v.readCount+'/'+total+' 已保存'+(!complete?' · 覆盖未完整':'')+(v.units?.some(u=>u.status==='unknown')?' · 有请求结果未知，禁止自动重发':'')+' · 非事实核验';
 }
 return ({'needs-model':'缺少明确指定的项目成员视觉模型',failed:'视觉读取失败 · 原件保留',unknown:'视觉请求结果未知 · 禁止自动重发','budget-unverified':'视觉预算尚未核实 · 未发起模型调用',unsupported:'当前视觉读取不支持此格式/范围'} as const)[v.status];
}
export function applyVisualReading(project:Project, source:DocumentAsset, value:Visual):Partial<Project>|null {
 if(project.id!==value.projectId || source.id!==value.documentId || !source.storageKey)return null;
 const same=(d:DocumentAsset)=>d.id===source.id && d.storageKey===source.storageKey && d.reading?.version===source.reading?.version && d.folderSource?.version===source.folderSource?.version && d.content===source.content && JSON.stringify(d.visualReading)===JSON.stringify(source.visualReading);
 if(!projectMaterialDocuments(project).some(same))return null;
 const patch:Partial<Project>={};
 for(const group of groups)if(project[group])patch[group]=project[group]!.map(d=>same(d)?{...d,visualReading:{...value,sourceStorageKey:source.storageKey}}:d);
 return patch;
}
export async function observeProjectImage(project:Project, doc:DocumentAsset, models:ModelConfig[], expectedModelId:string, canDispatch:()=>boolean=()=>true):Promise<Visual> {
 const requestModels=structuredClone(models);
 if(!projectMaterialDocuments(project).some(item=>item.id===doc.id && item.storageKey===doc.storageKey))throw Error('该原件不属于当前项目资料，未发送视觉请求。');
 if(!doc.storageKey)throw Error('缺少已保存原件，请重新导入后再检查视觉读取条件。');
 if(!/\.(png|jpe?g|webp|bmp|pdf|docx|xlsx|pptx)$/i.test(doc.name))throw Error('当前支持单帧原图、PDF页面及DOCX/XLSX/PPTX提取的栅格嵌图；其他范围尚未支持。');
 const blob=await readLocalFile(doc.storageKey);if(!blob)throw Error('本机原件不存在，请重新导入；不会把旧文字当作图片读取。');
 if(blob.size>32*1024*1024)throw Error('资料超过本入口 32 MiB 限制，尚未读取。');
 const bytes=await blob.arrayBuffer();const version=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const config=await studioCall('settings.get');const modelId=project.coordinator?.visionModelId || config.visionModelId;
 if(!modelId || modelId!==expectedModelId)throw Error('指定视觉模型已变化，请重新查看并确认后再读取。');
 if(!project.participantModelIds?.includes(modelId))throw Error('指定视觉模型尚未加入本项目成员，未发送资料。');
 const sourceData=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});
 if(!canDispatch())throw Error('视觉请求准备期间项目、原件或模型已变化，未发送资料。');
 const result=await studioCall<Visual>('materials.observeUpload',{project:{id:project.id,coordinator:project.coordinator,participantModelIds:project.participantModelIds},models:requestModels,modelId,documentId:doc.id,version,name:doc.name,sourceData,confirmed:true});
 if(result.projectId!==project.id || result.documentId!==doc.id || result.sourceVersion!==version)throw Error('视觉结果来源版本不匹配，未写入项目。');
 if(!await verifyVisualContent(result))throw Error('视觉观察正文或覆盖清单校验失败，未写入项目。');
 return result;
}

export function mergeVisualPreview(current:Asset|DocumentAsset|undefined, source:DocumentAsset, result:Visual){
 if(!current || 'url' in current || current.id!==source.id || current.storageKey!==source.storageKey || current.reading?.version!==source.reading?.version || current.folderSource?.version!==source.folderSource?.version)return current;
 return {...current,visualReading:{...result,sourceStorageKey:source.storageKey}};
}
