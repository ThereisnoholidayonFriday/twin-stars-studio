import { it, expect, vi } from 'vitest';
import { recoverLocalDocuments } from './queuedDocuments';
import type { PendingLocalFile } from './localLibrary';
const job=(scope='project:a:documents'):PendingLocalFile=>({storageKey:'original',name:'spec.txt',type:'text/plain',size:3,createdAt:'now',blob:new Blob(['abc']),pendingUpload:{scope,documentId:'stable-doc',token:'revision-token'}});
const parsed=vi.fn(async (doc:any)=>({...doc,content:'abc',status:'parsed',reading:{version:'sha',state:'text-extracted',warnings:[]}}));
it('fault injection: a failure after original save but before workspace registration retains recoverable original and stable identity',async()=>{
 const original=job(), acknowledge=vi.fn(), commit=vi.fn(async()=>{throw Error('workspace disk failure');});
 const result=await recoverLocalDocuments(original.pendingUpload.scope,commit,{list:async()=>[original],parse:parsed,acknowledge});
 expect(result.completed).toBe(0);expect(acknowledge).not.toHaveBeenCalled();expect(original.pendingUpload.documentId).toBe('stable-doc');expect(await original.blob.text()).toBe('abc');
});
it('waits for both durable commits before acknowledging and reuses stable identity after restart',async()=>{
 const original=job(), stages:string[]=[], ids:string[]=[];
 const result=await recoverLocalDocuments(original.pendingUpload.scope,async(doc,file,phase)=>{stages.push(phase);ids.push(doc.id);expect(file.name).toBe('spec.txt');},{list:async()=>[original],parse:parsed,acknowledge:async(key,scope,token)=>{expect(stages).toEqual(['registered','parsed']);expect([key,scope,token]).toEqual(['original','project:a:documents','revision-token']);}});
 expect(result.completed).toBe(1);expect(ids).toEqual(['stable-doc','stable-doc']);
});
it('leaves the journal on final persistence failure, parse interruption, or cleanup disk failure',async()=>{
 for(const failure of ['commit','parse','ack']){
  const original=job(), ack=vi.fn(async()=>{if(failure==='ack')throw Error('cleanup full');});
  const result=await recoverLocalDocuments(original.pendingUpload.scope,async(_d,_f,phase)=>{if(failure==='commit'&&phase==='parsed')throw Error('disk full');},{list:async()=>[original],parse:failure==='parse'?async()=>{throw Error('interrupted');}:parsed,acknowledge:ack});
  expect(result.completed).toBe(0);expect(original.pendingUpload.token).toBe('revision-token');if(failure!=='ack')expect(ack).not.toHaveBeenCalled();
 }
});
it('never processes another project and permits a guard to reject deleted or newer documents without acknowledging',async()=>{
 const commit=vi.fn(async()=>{throw Error('deleted or replaced source');}),acknowledge=vi.fn();
 const result=await recoverLocalDocuments('project:a:documents',commit,{list:async()=>[job('project:b:documents'),job()],parse:parsed,acknowledge});
 expect(commit).toHaveBeenCalledTimes(1);expect(acknowledge).not.toHaveBeenCalled();expect(result.completed).toBe(0);
});
it('commits a structured parse failure exactly once without endless automatic parse retries',async()=>{
 const acknowledge=vi.fn(), commits:any[]=[];
 const result=await recoverLocalDocuments('project:a:documents',async(doc)=>{commits.push(doc);},{list:async()=>[job()],parse:async doc=>({...doc,reading:{state:'failed',version:'sha',warnings:['bad file']}}),acknowledge});
 expect(result.completed).toBe(1);expect(commits[1].reading.state).toBe('failed');expect(acknowledge).toHaveBeenCalledTimes(1);
});
it('serializes simultaneous recovery within one project',async()=>{
 let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});
 const first=recoverLocalDocuments('project:a:documents',async()=>{}, {list:async()=>{await wait;return [];}});
 const list=vi.fn(async()=>[]);const second=recoverLocalDocuments('project:a:documents',async()=>{}, {list});expect(list).not.toHaveBeenCalled();release();await first;expect((await second).busy).toBe(false);expect(list).toHaveBeenCalledTimes(1);
});
import { afterEach } from 'vitest';
import { saveLocalFile } from './localLibrary';
afterEach(()=>vi.unstubAllGlobals());
it('writes original bytes and journal in one record and does not resolve before transaction commit',async()=>{
 const puts:any[]=[];let complete!:()=>void;
 const tx:any={objectStore:()=>({put:(value:any,key:string)=>{puts.push({value,key});complete=()=>tx.oncomplete();}})};
 const db={transaction:vi.fn(()=>tx),close:vi.fn()};
 vi.stubGlobal('indexedDB',{open:()=>{const request:any={result:db};queueMicrotask(()=>request.onsuccess());return request;}});
 let settled=false;
 const saved=saveLocalFile(new File(['abc'],'spec.txt'),{pendingUpload:{scope:'project:a:documents',documentId:'d',token:'t'}}).then(value=>{settled=true;return value;});
 await new Promise(resolve=>setTimeout(resolve,0));
 expect(puts).toHaveLength(1);expect(puts[0].value.pendingUpload).toEqual({scope:'project:a:documents',documentId:'d',token:'t'});expect(await puts[0].value.blob.text()).toBe('abc');expect(settled).toBe(false);
 expect(db.transaction).toHaveBeenCalledWith('files','readwrite');complete();await saved;expect(settled).toBe(true);
});
it('rejects original+journal persistence together on transaction abort',async()=>{
 const tx:any={error:new Error('disk full'),objectStore:()=>({put:()=>queueMicrotask(()=>tx.onabort())})};
 vi.stubGlobal('indexedDB',{open:()=>{const request:any={result:{transaction:()=>tx,close:()=>{}}};queueMicrotask(()=>request.onsuccess());return request;}});
 await expect(saveLocalFile(new File(['abc'],'spec.txt'),{pendingUpload:{scope:'project:a:documents',documentId:'d',token:'t'}})).rejects.toThrow('disk full');
});
import { acknowledgeLocalUpload } from './localLibrary';
it('does not acknowledge a different token or scope and never deletes original bytes',async()=>{
 const value={...job(),pendingUpload:{scope:'project:a:documents',documentId:'d',token:'new-token'}};
 const put=vi.fn();const tx:any={objectStore:()=>({get:()=>{const request:any={result:value};queueMicrotask(()=>{request.onsuccess();tx.oncomplete();});return request;},put})};
 vi.stubGlobal('indexedDB',{open:()=>{const request:any={result:{transaction:()=>tx,close:()=>{}}};queueMicrotask(()=>request.onsuccess());return request;}});
 await expect(acknowledgeLocalUpload('original','project:a:documents','old-token')).rejects.toThrow();
 expect(put).not.toHaveBeenCalled();expect(value.pendingUpload.token).toBe('new-token');expect(await value.blob.text()).toBe('abc');
});
it('restores the original upload role across registration and parsing rather than using current UI selection',async()=>{
 const stored=job();stored.pendingUpload.materialRole='requirements';
 const roles:(string|undefined)[]=[];
 await recoverLocalDocuments(stored.pendingUpload.scope,async doc=>{roles.push(doc.materialRole);},{list:async()=>[stored],parse:parsed,acknowledge:async()=>{}});
 expect(roles).toEqual(['requirements','requirements']);
});
it('reuses durably parsed text after acknowledgement failure and restart without reparsing',async()=>{
 const original=job();let persisted:any;
 const commit=vi.fn(async(doc:any,_file:File,phase:string)=>{if(phase==='registered'){persisted ||= doc;return persisted;}persisted=doc;return persisted;});
 const initial=await recoverLocalDocuments(original.pendingUpload.scope,commit,{list:async()=>[original],parse:parsed,acknowledge:async()=>{throw Error('ack disk full');}});
 expect(initial.completed).toBe(0);expect(persisted.content).toBe('abc');
 const unavailable=vi.fn(async()=>{throw Error('parser unavailable after restart');});
 const restarted=await recoverLocalDocuments(original.pendingUpload.scope,commit,{list:async()=>[original],parse:unavailable,acknowledge:async()=>{}});
 expect(restarted.completed).toBe(1);expect(unavailable).not.toHaveBeenCalled();expect(persisted.content).toBe('abc');expect(persisted.status).toBe('parsed');
});
it('rejects a registered snapshot bound to a different original before parsing or acknowledging',async()=>{
 const acknowledge=vi.fn(), parse=vi.fn();
 const result=await recoverLocalDocuments('project:a:documents',async doc=>({...doc,storageKey:'new-source'}),{list:async()=>[job()],parse,acknowledge});
 expect(result.completed).toBe(0);expect(parse).not.toHaveBeenCalled();expect(acknowledge).not.toHaveBeenCalled();
});
it('passes the saved unsuccessful snapshot into rereading so retained text survives another parse failure',async()=>{
 const original=job();let persisted:any;
 const parse=vi.fn(async doc=>({...doc,reading:{state:'failed' as const,version:'v',warnings:['still broken']}}));
 await recoverLocalDocuments('project:a:documents',async(doc,_f,phase)=>{if(phase==='registered')return {...doc,content:'retained old text',reading:{state:'failed' as const,version:'v',warnings:[]}};persisted=doc;},{list:async()=>[original],parse,acknowledge:async()=>{}});
 expect(parse.mock.calls[0][0].content).toBe('retained old text');expect(persisted.content).toBe('retained old text');
});
it('a second conversation waits then freshly scans uploads enqueued after the first snapshot',async()=>{
 const firstJob=job(),secondJob={...job(),storageKey:'later',pendingUpload:{...job().pendingUpload,documentId:'late-doc',token:'late-token'}};
 let rows=[firstJob];let unblock!:()=>void;const blocked=new Promise<void>(resolve=>{unblock=resolve;});
 let firstRegistered!:()=>void;const started=new Promise<void>(resolve=>{firstRegistered=resolve;});
 const acknowledge=async(key:string)=>{rows=rows.filter(row=>row.storageKey!==key);};
 const first=recoverLocalDocuments('project:a:documents',async(_d,_f,phase)=>{if(phase==='registered'){firstRegistered();await blocked;}},{list:async()=>[...rows],parse:parsed,acknowledge});
 await started;rows.push(secondJob);
 const secondCommits:string[]=[];
 const second=recoverLocalDocuments('project:a:documents',async doc=>{secondCommits.push(doc.id);},{list:async()=>[...rows],parse:parsed,acknowledge});
 unblock();expect((await first).completed).toBe(1);expect((await second).completed).toBe(1);expect(secondCommits).toEqual(['late-doc','late-doc']);expect(rows).toEqual([]);
});
it('releases the project queue after a list failure so the next caller can recover',async()=>{
 const first=recoverLocalDocuments('project:a:documents',async()=>{}, {list:async()=>{throw Error('storage unavailable');}});
 const next=recoverLocalDocuments('project:a:documents',async()=>{}, {list:async()=>[]});
 await expect(first).rejects.toThrow('storage unavailable');expect((await next).completed).toBe(0);
});
