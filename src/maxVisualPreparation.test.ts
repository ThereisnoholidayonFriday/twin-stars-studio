import { it, expect } from 'vitest';
import { prepareSkillProject } from './studioServices';
import type { Project } from './types';
it('does not send renderer visual claims as Max source evidence and does not mutate the saved project',async()=>{
 const claim={status:'ready',observation:'UNTRUSTED_RENDERER_CLAIM'};
 const original={id:'d',name:'text.txt',type:'text/plain',size:4,status:'parsed',content:'actual original text',visualReading:claim};
 const project={id:'p',assets:[],documents:[original],brandDocuments:[original],brandFontDocuments:[original],brandLogoDocuments:[original],researchDocuments:[original]} as unknown as Project;
 const prepared=await prepareSkillProject(project);
 for(const group of ['documents','brandDocuments','brandFontDocuments','brandLogoDocuments','researchDocuments'] as const){expect(prepared[group]![0]).not.toHaveProperty('visualReading');expect(prepared[group]![0].content).toBe('actual original text');expect(project[group]![0].visualReading).toBe(claim);}
});
