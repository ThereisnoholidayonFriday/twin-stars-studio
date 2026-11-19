import type { DocumentAsset } from './types';
import { verifyVisualContent } from './projectVisualReading';
type Visual = NonNullable<DocumentAsset['visualReading']>;
export type VisualQueueStatus = 'complete' | 'limited' | 'stopped' | 'cancelled' | 'changed' | 'commit-failed' | 'no-progress';
export type VisualQueueResult = { status: VisualQueueStatus; reason: string; steps: number; latest?: Visual };
export type VisualQueueOptions = {
 key: string; projectId: string; documentId: string;
 getDocument: () => DocumentAsset | undefined;
 isCurrent: () => boolean;
 observe: (source: DocumentAsset, canDispatch: () => boolean) => Promise<Visual>;
 /** Must resolve only after source-CAS and durable workspace commit succeed. */
 commit: (source: DocumentAsset, result: Visual) => Promise<boolean>;
 signal?: AbortSignal;
 onProgress?: (progress: {steps: number; latest: Visual}) => void;
};
const active = new Set<string>();
const sourceIdentity = (doc: DocumentAsset) => JSON.stringify([doc.id,doc.name,doc.storageKey,doc.reading?.version,doc.folderSource?.version,doc.content]);
const readyIds = (v?: Visual) => new Set(v?.units?.filter(u=>u.status==='ready').map(u=>u.id) || []);
/** One explicit, bounded queue. No timers, retry loops, parallel calls or auto-resume. */
export async function runProjectVisualQueue(options: VisualQueueOptions): Promise<VisualQueueResult> {
 let steps=0, latest:Visual|undefined;
 const done=(status:VisualQueueStatus,reason:string):VisualQueueResult=>({status,reason,steps,latest});
 const lock=JSON.stringify([options.projectId,options.documentId]);
 if(active.has(lock))return done('stopped','该资料已有视觉队列正在处理，未启动另一队列。');
 const original=options.getDocument();
 if(!original || original.id!==options.documentId)return done('changed','原件已不在当前项目，未启动。');
 const identity=sourceIdentity(original);
 const current=()=>{const doc=options.getDocument();return options.isCurrent() && !!doc && sourceIdentity(doc)===identity;};
 active.add(lock);
 try {
   let previous:Visual|undefined;
   const saved=original.visualReading;
   if(saved?.projectId===options.projectId && saved.documentId===options.documentId && saved.sourceStorageKey===original.storageKey && await verifyVisualContent(saved))previous=saved;
   let expectedVersion=original.reading?.version || previous?.sourceVersion;
   let coverageHash=previous?.coverageHash;
   let priorReady=readyIds(previous);
   for(let step=0;step<12;step++){
     if(options.signal?.aborted)return done('cancelled','已停止后续单元；已经发送的请求不会被当作未发生。');
     if(!current())return done('changed','项目、原件或模型已变化，后续单元已停止。');
     const source=options.getDocument()!;
     let result:Visual;
     try { steps++;result=await options.observe(source,()=>!options.signal?.aborted && current()); }
     catch(error){return done(options.signal?.aborted?'cancelled':current()?'stopped':'changed',(error as Error).message || '读取中断，未自动重试。');}
     latest=result;
     if(!current())return done('changed','请求返回时项目、原件或模型已变化；后端记录保留，未覆盖当前资料。');
     if(result.projectId!==options.projectId || result.documentId!==options.documentId || expectedVersion && result.sourceVersion!==expectedVersion)return done('changed','返回结果来源版本不匹配，未继续或写入。');
     if(!await verifyVisualContent(result))return done('stopped','视觉结果未通过内容校验，未写入或继续。');
     expectedVersion ||= result.sourceVersion;
     if(coverageHash && result.coverageHash && coverageHash!==result.coverageHash)return done('changed','视觉覆盖清单已变化，请重新查看范围后确认。');
     coverageHash ||= result.coverageHash;
     const nextReady=readyIds(result);
     if([...priorReady].some(id=>!nextReady.has(id)))return done('no-progress','返回记录缺少先前已保存单元，已保留原记录并停止。');
     let committed=false;
     try { committed=await options.commit(source,result); }
     catch(error){return done('commit-failed',(error as Error).message || '结果尚未可靠保存，未启动下一单元。');}
     if(!committed)return done('commit-failed','结果保存或版本核对未完成，未启动下一单元。');
     try { options.onProgress?.({steps,latest:result}); } catch { /* Display errors never authorize another call. */ }
     if(options.signal?.aborted)return done('cancelled','已保存当前已返回结果，后续单元已停止。');
     if(!current())return done('changed','保存后项目、原件或模型已变化，后续单元已停止。');
     if(!['ready','partial'].includes(result.status))return done('stopped',result.warnings?.join('；') || '当前单元需要处理，未自动重试或继续。');
     if(result.units?.some(u=>u.status==='unknown'))return done('stopped','存在结果未知的请求，未启动后续单元或重新发送。');
     const pending=result.units?.filter(u=>u.status==='pending') || [];
     if(!pending.length){
       if(result.status==='ready')return done('complete','当前可用视觉清单已处理；观察不等于事实核验或整份资料全部理解。');
       return done('limited','当前可用单元已处理，但覆盖范围仍有限；未循环读取或宣称整份资料完成。');
     }
     if(nextReady.size<=priorReady.size)return done('no-progress','本次没有新增已保存视觉单元，已停止，未重复请求。');
     priorReady=nextReady;
   }
   return done('limited','已达到本次最多 12 个单元的遍历上限，剩余范围未自动继续。');
 } finally { active.delete(lock); }
}
