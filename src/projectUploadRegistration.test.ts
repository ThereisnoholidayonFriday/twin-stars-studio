import { expect,it } from 'vitest';
import { makeProject } from './data';
import { registerProjectUpload,finishProjectUpload,uploadedImageId } from './projectUploadRegistration';
import type { DocumentAsset } from './types';
const doc:DocumentAsset={id:'stable',storageKey:'bytes',name:'x.docx',type:'docx',size:10,status:'attached'};
it('allows only explicitly authorized new registration and is idempotent after reload',()=>{
 let project={...makeProject('p'),documents:[] as DocumentAsset[]};
 expect(()=>registerProjectUpload(project,project.id,doc,false)).toThrow('明确恢复');
 project={...project,...registerProjectUpload(project,project.id,doc,true)};
 const restored=JSON.parse(JSON.stringify(project));
 expect(registerProjectUpload(restored,project.id,doc,false)).toEqual({});expect(restored.documents).toHaveLength(1);
});
it('does not resurrect removed uploads or overwrite another original/project',()=>{
 const project={...makeProject('p'),documents:[{...doc,storageKey:'new-bytes'}]};
 expect(()=>registerProjectUpload(project,project.id,doc,true)).toThrow('原件已变更');
 expect(()=>registerProjectUpload(project,'foreign',doc,true)).toThrow('项目已切换');
 expect(()=>registerProjectUpload({...project,documents:[]},project.id,doc,false)).toThrow('明确恢复');
});
it('preserves newer versions and stable image identity during repeated delivery',()=>{
 const project={...makeProject('p'),documents:[doc]};
 const parsed={...doc,status:'parsed' as const,content:'original text',reading:{state:'text-extracted' as const,version:'hash',warnings:[]}};
 const patch=finishProjectUpload(project,project.id,doc,parsed);expect(patch.documents![0].content).toBe('original text');
 expect(()=>finishProjectUpload({...project,documents:[{...doc,content:'new edit'}]},project.id,doc,parsed)).toThrow('已更新或移除');
 expect(uploadedImageId(doc.id)).toBe(uploadedImageId(doc.id));
});
