import { it, expect } from 'vitest';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
async function fixture(){
 const source=await fs.readFile('desktop/folder-reader.cjs','utf8'),native=createRequire(path.resolve('desktop/folder-reader.cjs'));let persisted='[]',temporary='',failure=false,writes=0;
 const create=()=>{const module={exports:{}};const io={realpath:async x=>x,stat:async()=>({isDirectory:()=>true}),readFile:async()=>persisted,mkdir:async()=>{},writeFile:async(_p,text)=>{writes++;temporary=text},rename:async()=>{if(failure)throw Error('disk failure');persisted=temporary},rm:async()=>{}};const service={close:async()=>{},revoke:async()=>{}};const require=id=>id==='node:fs/promises'?io:id==='./document-reader.cjs'?{createDocumentReader:()=>service}:id==='./semantic-index.cjs'?{createSemanticIndex:()=>service}:native(id);vm.runInNewContext(source,{require,module,console,setImmediate,setTimeout,clearTimeout,setInterval,clearInterval});return module.exports.createFolderReader('E:\\synthetic-profile')};return {create,fail:v=>failure=v,saved:()=>JSON.parse(persisted),writes:()=>writes};
}
it('failed grant stays absent in memory and after restart; retries persist',async()=>{
 const f=await fixture(),r=f.create();f.fail(true);await expect(r.grant('E:\\source','s')).rejects.toThrow('disk failure');await expect(r.grant('E:\\source','s')).rejects.toThrow('disk failure');expect(f.writes()).toBe(2);expect(f.saved()).toEqual([]);f.fail(false);const g=await r.grant('E:\\source','s');expect(f.saved()).toHaveLength(1);expect(await f.create().resolve(g.id,'','s')).toBeTruthy();
});
it('failed revoke retains existing authorization consistently, retry revokes across restart',async()=>{
 const f=await fixture(),r=f.create(),g=await r.grant('E:\\source','s');f.fail(true);await expect(r.manage(g.id,{action:'revoke',scope:'s'})).rejects.toThrow('disk failure');expect(await r.resolve(g.id,'','s')).toBeTruthy();expect(await f.create().resolve(g.id,'','s')).toBeTruthy();f.fail(false);await r.manage(g.id,{action:'revoke',scope:'s'});await expect(r.resolve(g.id,'','s')).rejects.toThrow();await expect(f.create().resolve(g.id,'','s')).rejects.toThrow();
});
it('serializes duplicate and distinct grants without losing updates',async()=>{
 const f=await fixture(),r=f.create();const grants=await Promise.all(Array.from({length:20},(_,i)=>r.grant('E:\\source'+(i%10),'s')));expect(f.saved()).toHaveLength(10);expect(new Set(grants.map(g=>g.id)).size).toBe(10);expect(f.writes()).toBe(10);
});
it('serializes revoke and same-path regrant; old ID remains revoked',async()=>{
 const f=await fixture(),r=f.create(),g=await r.grant('E:\\source','s');const [,next]=await Promise.all([r.manage(g.id,{action:'revoke',scope:'s'}),r.grant('E:\\source','s')]);expect(next.id).not.toBe(g.id);expect(f.saved()).toHaveLength(1);await expect(r.resolve(g.id,'','s')).rejects.toThrow();expect(await f.create().resolve(next.id,'','s')).toBeTruthy();
});
it('a failed mutation does not poison queued transactions or remove another scope',async()=>{
 const f=await fixture(),r=f.create(),a=await r.grant('E:\\source','a'),b=await r.grant('E:\\source','b');await expect(r.manage(a.id,{action:'revoke',scope:'b'})).rejects.toThrow();await r.manage(a.id,{action:'revoke',scope:'a'});expect(await r.resolve(b.id,'','b')).toBeTruthy();expect(f.saved()).toHaveLength(1);
});
it('revoke persistence failure explicitly states original authorization is still active',async()=>{const f=await fixture(),r=f.create(),g=await r.grant('E:\\source','s');f.fail(true);await expect(r.manage(g.id,{action:'revoke',scope:'s'})).rejects.toMatchObject({code:'FOLDER_REVOKE_SAVE_FAILED',category:'storage',message:expect.stringContaining('原目录授权仍然有效')});expect(await r.resolve(g.id,'','s')).toBeTruthy()});
