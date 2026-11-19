import { useEffect,useRef,useState } from 'react';
import type { DocumentAsset } from '../types';
import type { LibraryFileInput } from '../localLibrary';
import { enqueueLocalDocuments,recoverLocalDocuments,listPendingLocalDocuments } from '../queuedDocuments';
import { commitWorkspaceChange } from '../workspaceCommit';
import { registerScopedDocument,mergeScopedParsed } from '../scopedUpload';
type Options={scope:string;documents:DocumentAsset[];change:(docs:DocumentAsset[])=>void;onParsed?:(doc:DocumentAsset,file:File)=>Promise<void>|void;register?:(current:DocumentAsset[],doc:DocumentAsset)=>DocumentAsset[]};
export function useScopedUploads(options:Options){
 const latest=useRef(options);latest.current=options;const mounted=useRef(true),working=useRef(false);
 const [pending,setPending]=useState<DocumentAsset[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const valid=(scope:string)=>mounted.current&&latest.current.scope===scope;
 async function refresh(scope=latest.current.scope){try{const rows=await listPendingLocalDocuments(scope);if(valid(scope)){setPending(rows);setError('');}}catch(e){if(valid(scope))setError((e as Error).message);}}
 useEffect(()=>{setPending([]);setError('');void refresh(options.scope);const listener=(event:Event)=>{if((event as CustomEvent).detail===options.scope)void refresh(options.scope);};window.addEventListener('studio:uploads-settled',listener);return()=>window.removeEventListener('studio:uploads-settled',listener);},[options.scope]);
 async function recover(allowCreateIds:string[]=[],scope=latest.current.scope,freshIds:string[]=[]){
  const allowed=new Set(allowCreateIds),fresh=new Set(freshIds),sources=new Map<string,DocumentAsset>();
  const assert=()=>{if(!valid(scope))throw Error('资料范围已切换或关闭，原件与恢复记录保留。');};
  return recoverLocalDocuments(scope,async(doc,file,phase)=>{
   assert();
   if(phase==='registered'){
    await commitWorkspaceChange(()=>{assert();const existing=latest.current.documents.find(item=>item.id===doc.id);let docs=registerScopedDocument(latest.current.documents,doc,allowed.has(doc.id));if(!existing&&fresh.has(doc.id)&&latest.current.register)docs=latest.current.register(latest.current.documents,doc);latest.current.change(docs);const source=docs.find(item=>item.id===doc.id);if(!source||source.storageKey!==doc.storageKey)throw Error('登记结果未保留稳定资料身份。');sources.set(doc.id,source);});return sources.get(doc.id)!;
   }
   const source=sources.get(doc.id);if(!source)throw Error('缺少已确认登记记录。');
   mergeScopedParsed(latest.current.documents,source,doc);
   if(source.status!=='parsed')await latest.current.onParsed?.(doc,file);
   assert();await commitWorkspaceChange(()=>{assert();latest.current.change(mergeScopedParsed(latest.current.documents,source,doc));});
  });
 }
 async function execute(files?: (File|LibraryFileInput)[],ids:string[]=[]){
  if(working.current)throw Error('当前入口正在保存，请等待本批结束。');working.current=true;const scope=latest.current.scope;setBusy(true);setError('');
  try{const queued=files?await enqueueLocalDocuments(files,scope):{documents:[],warnings:[]};if(!valid(scope))throw Error('范围已切换，上传原件已保留到原范围待恢复列表。');const result=await recover(files?queued.documents.map(d=>d.id):ids,scope,files?queued.documents.map(d=>d.id):[]);if(valid(scope)&&result.warnings.length)setError(result.warnings.join('；'));return{...result,documents:queued.documents,warnings:[...queued.warnings,...result.warnings]};}
  catch(e){if(valid(scope))setError((e as Error).message);throw e;}
  finally{working.current=false;if(mounted.current)setBusy(false);window.dispatchEvent(new CustomEvent('studio:uploads-settled',{detail:scope}));}
 }
 return{pending,busy,error,upload:(files:(File|LibraryFileInput)[])=>execute(files),restore:()=>execute(undefined,pending.map(d=>d.id)),refresh:()=>refresh()};
}
export function PendingUploadNotice({task,onNotify}:{task:ReturnType<typeof useScopedUploads>;onNotify:(text:string)=>void}){return <>{task.error&&<p role="alert">{task.error}</p>}{task.pending.length>0&&<details><summary>待恢复上传 · {task.pending.length}</summary><p>原件已保存但登记或解析提交尚未确认。列表可能含已移除资料；仅在你确认后恢复以下条目，不会自动重新加入。</p><ul>{task.pending.map(doc=><li key={doc.id}>{doc.name}</li>)}</ul><button disabled={task.busy} onClick={()=>void task.restore().then(result=>onNotify(`已完成 ${result.completed} 份，${result.warnings.join('；')}`)).catch(e=>onNotify(e.message))}>确认恢复以上资料</button></details>}</>;}
