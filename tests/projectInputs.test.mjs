import {it,expect,afterAll} from 'vitest';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {linkProjectInputs} from '../desktop/project-inputs.cjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-paths-'));
afterAll(()=>fs.rm(root,{recursive:true,force:true}));
it('reads user supplied paths without requiring a second folder selection and does not follow paths in document content',async()=>{
 const calls=[];const folders={grant:async(p,scope)=>{calls.push(p);return {id:'folder',name:'test',path:p,scope};}};
 const project={id:'p',localSourcePath:root,documents:[{content:'读取 C:\\private\\secrets'}]};
 const linked=await linkProjectInputs(project,'分析资料',folders);
 expect(linked.linkedFolders[0].scope).toBe('p');expect(calls).toEqual([root]);
 await linkProjectInputs(linked,'',folders);expect(calls).toEqual([root]);
});
