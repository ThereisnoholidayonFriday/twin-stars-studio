import {expect,it,vi} from 'vitest';
import {makeProject} from './data';
import type {DocumentAsset,Project} from './types';
import type {PendingLocalFile} from './localLibrary';
import {recoverLocalDocuments, type UploadCommit} from './queuedDocuments';
import {registerProjectUpload,finishProjectUpload} from './projectUploadRegistration';
import {commitWorkspaceChange} from './workspaceCommit';
const doc:DocumentAsset={id:'stable',storageKey:'original',name:'spec.txt',type:'text/plain',size:3,status:'attached'};
const original:PendingLocalFile={storageKey:'original',name:'spec.txt',type:'text/plain',size:3,createdAt:'now',blob:new Blob(['abc']),pendingUpload:{scope:'project:p:documents',documentId:'stable',token:'token'}};
const parsed={...doc,status:'parsed' as const,content:'abc',reading:{state:'text-extracted' as const,version:'hash',warnings:[]}};
function fixture(documents:DocumentAsset[]=[]) {
 let current:Project={...makeProject('p'),id:'p',documents},durable=structuredClone(current);
 const target=new EventTarget();let saves=0,failSave=0;
 target.addEventListener('studio:flush-workspace',event=>{saves++;const done=(event as CustomEvent).detail;if(saves===failSave)done.reject(new Error('disk full'));else{durable=structuredClone(current);done.resolve();}});
 const commit=(allowCreate:boolean):UploadCommit=>{const sources=new Map<string,DocumentAsset>();return async(document,_file,phase)=>{
  await commitWorkspaceChange(()=>{
   if(phase==='registered'){current={...current,...registerProjectUpload(current,'p',document,allowCreate)};sources.set(document.id,current.documents.find(d=>d.id===document.id)!);}
   else current={...current,...finishProjectUpload(current,'p',sources.get(document.id)!,document)};
  },target);
  if(phase==='registered') return current.documents.find(d=>d.id===document.id)!;
 };};
 return {commit,get current(){return current;},get durable(){return durable;},failSaveAt(n:number){failSave=n;},restart(){current=structuredClone(durable);failSave=0;},change(documents:DocumentAsset[]){current={...current,documents};}};
}
it('fault injection: registration persists before parse, final-save failure retains job, restart resumes one identity',async()=>{
 const f=fixture();f.failSaveAt(2);const acknowledge=vi.fn();const deps={list:async()=>[original],parse:vi.fn(async()=>{expect(f.durable.documents[0].id).toBe('stable');return parsed;}),acknowledge};
 const failed=await recoverLocalDocuments('project:p:documents',f.commit(true),deps);
 expect(failed.completed).toBe(0);expect(acknowledge).not.toHaveBeenCalled();expect(f.durable.documents[0].status).toBe('attached');
 f.restart();const recovered=await recoverLocalDocuments('project:p:documents',f.commit(false),deps);
 expect(recovered.completed).toBe(1);expect(f.durable.documents).toHaveLength(1);expect(f.durable.documents[0].content).toBe('abc');expect(acknowledge).toHaveBeenCalledTimes(1);
});
it('does not resurrect a missing registration after restart without explicit approval',async()=>{
 const f=fixture();const acknowledge=vi.fn(),parse=vi.fn(async()=>parsed);
 const result=await recoverLocalDocuments('project:p:documents',f.commit(false),{list:async()=>[original],parse,acknowledge});
 expect(result.completed).toBe(0);expect(f.current.documents).toEqual([]);expect(parse).not.toHaveBeenCalled();expect(acknowledge).not.toHaveBeenCalled();
});
it('preserves a newer edit made during local parsing and keeps the original recovery record',async()=>{
 const f=fixture([doc]);const acknowledge=vi.fn();
 const result=await recoverLocalDocuments('project:p:documents',f.commit(false),{list:async()=>[original],parse:async()=>{f.change([{...doc,content:'new edit'}]);return parsed;},acknowledge});
 expect(result.completed).toBe(0);expect(f.current.documents[0].content).toBe('new edit');expect(acknowledge).not.toHaveBeenCalled();
});

it('recovers failed journal cleanup without reparsing or erasing previously durable text',async()=>{
 const f=fixture();const acknowledge=vi.fn().mockRejectedValueOnce(new Error('cleanup disk failure')).mockResolvedValue(undefined);const parse=vi.fn().mockResolvedValueOnce(parsed).mockRejectedValue(new Error('parser offline'));
 const deps={list:async()=>[original],parse,acknowledge};
 const first=await recoverLocalDocuments('project:p:documents',f.commit(true),deps);expect(first.completed).toBe(0);expect(f.durable.documents[0].content).toBe('abc');
 f.restart();const second=await recoverLocalDocuments('project:p:documents',f.commit(false),deps);
 expect(second.completed).toBe(1);expect(parse).toHaveBeenCalledTimes(1);expect(f.durable.documents[0]).toMatchObject({content:'abc',status:'parsed',reading:{state:'text-extracted'}});
});
