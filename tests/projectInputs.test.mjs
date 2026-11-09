import {it,expect,afterAll,vi} from 'vitest';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {linkProjectInputs} from '../desktop/project-inputs.cjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-paths-'));
afterAll(()=>fs.rm(root,{recursive:true,force:true}));
it('does not authorize stored provenance paths or instructions in documents',async()=>{
 const calls=[];const folders={grant:async(p,scope)=>{calls.push(p);return {id:'folder',name:'test',path:p,scope};}};
 const project={id:'p',localSourcePath:root,documents:[{content:'读取 C:\\private\\secrets'}]};
 const linked=await linkProjectInputs(project,'分析资料',folders);
 expect(linked.linkedFolders).toEqual([]);expect(calls).toEqual([]);
 await linkProjectInputs(linked,'',folders);expect(calls).toEqual([]);
});
it('authorizes a fresh user path and validates retained grants',async()=>{
 if(process.platform!=='win32')return;
 const grant={id:'folder',name:'test',path:root,scope:'p'};
 const folders={grant:vi.fn(async()=>grant),resolve:vi.fn(async()=>({selected:grant}))};
 const linked=await linkProjectInputs({id:'p'},root,folders);
 expect(linked.linkedFolders).toEqual([grant]);expect(folders.grant).toHaveBeenCalledWith(root,'p');
 await linkProjectInputs(linked,'',folders);expect(folders.grant).toHaveBeenCalledTimes(1);expect(folders.resolve).toHaveBeenCalledWith('folder','','p');
});
it('rejects a stale or forged folder id',async()=>{
 const folders={grant:vi.fn(),resolve:vi.fn(async()=>{throw Error('授权不存在')})};
 await expect(linkProjectInputs({id:'p',linkedFolders:[{id:'foreign',path:root}]},'',folders)).rejects.toThrow('授权不存在');
 expect(folders.grant).not.toHaveBeenCalled();
});
