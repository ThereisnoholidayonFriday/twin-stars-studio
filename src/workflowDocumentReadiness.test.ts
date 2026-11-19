import { it, expect } from 'vitest';
import { prepareSkillProject } from './studioServices';
import type { Project } from './types';
it('does not promote preserved failed extraction text into workflow evidence when original is unavailable', async()=>{
 const original={id:'d',name:'bad.docx',type:'',size:3,status:'attached' as const,content:'old retained text',reading:{state:'failed' as const,version:'v1',warnings:['failed']}};
 const project={id:'p',assets:[],documents:[original]} as unknown as Project;
 const result=await prepareSkillProject(project);
 expect(result.documents[0].content).toBeUndefined();expect(original.content).toBe('old retained text');
});
import { vi } from 'vitest';
vi.mock('./localLibrary', async importOriginal => ({...await importOriginal<typeof import('./localLibrary')>(),readLocalFile:vi.fn(async()=>null)}));
it('keeps legacy readable text without requiring original bytes or a new reading schema', async()=>{
 const original={id:'legacy',name:'spec.txt',type:'text/plain',size:12,status:'parsed' as const,content:'legacy facts'};
 const result=await prepareSkillProject({id:'p',assets:[],documents:[original]} as unknown as Project);
 expect(result.documents[0].content).toBe('legacy facts');expect(original.content).toBe('legacy facts');
});
it('clears only the runtime copy when a failed document original storage key is missing',async()=>{
 const original={id:'missing',name:'bad.docx',storageKey:'gone',type:'',size:3,status:'attached' as const,content:'old retained text',reading:{state:'failed' as const,version:'v1',warnings:['corrupt']}};
 const result=await prepareSkillProject({id:'p',assets:[],documents:[original]} as unknown as Project);
 expect(result.documents[0].content).toBeUndefined();expect(original.content).toBe('old retained text');expect(original.storageKey).toBe('gone');
});
