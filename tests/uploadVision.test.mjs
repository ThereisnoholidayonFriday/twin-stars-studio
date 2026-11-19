import { it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import sharp from 'sharp';
import { createUploadVision } from '../desktop/upload-vision.cjs';
import { hash } from '../desktop/service-storage.cjs';
const roots=[];afterEach(async()=>{for(const root of roots.splice(0))await fs.rm(root,{recursive:true,force:true});});
async function setup(extra={}){
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'upload-vision-'));roots.push(profile);
 const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#ff0000'}}).png().toBuffer();
 const model={id:'chosen',name:'Chosen vision',modelId:'visual',baseUrl:'https://example.invalid',capabilities:['vision']};
 const input={project:{id:'p',participantModelIds:['chosen'],coordinator:{visionModelId:'chosen'}},documentId:'d',name:'red.png',sourceData:bytes.toString('base64'),version:hash(bytes),modelId:'chosen',models:[model],confirmed:true};
 const models={sourceText:vi.fn(async()=> 'Observed red square; no readable lettering.')};
 const authorizeBudget=vi.fn(async({ownerRunId})=>({allowed:true,reservationId:'trusted-test-reservation',ownerRunId}));
 const options={profile,models,settings:async()=>({}),authorizeBudget,...extra};
 return {profile,input,models,authorizeBudget,options,service:createUploadVision(options)};
}
it('validates actual source hash before any model or budget action',async()=>{
 const h=await setup();await expect(h.service.observe({...h.input,version:'wrong'})).rejects.toThrow('版本');expect(h.models.sourceText).not.toHaveBeenCalled();expect(h.authorizeBudget).not.toHaveBeenCalled();
});
it('real PNG parsing feeds vision, saves a distinct observation, and new service reuses it without paid replay',async()=>{
 const h=await setup();const result=await h.service.observe(h.input);
 expect(result).toMatchObject({status:'ready',projectId:'p',documentId:'d',sourceVersion:h.input.version,scope:'original-image',readCount:1});
 expect(result).not.toHaveProperty('content');expect(h.models.sourceText.mock.calls[0][2][0]).toMatch(/^data:image\//);expect(h.models.sourceText.mock.calls[0][5]).toMatchObject({projectId:'p',singleAttempt:true,runId:result.ownerRunId});
 const restart=createUploadVision(h.options);expect((await restart.observe(h.input)).cached).toBe(true);expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
it('different project, document or source versions cannot borrow an observation',async()=>{
 const h=await setup();await h.service.observe(h.input);
 const other=await h.service.observe({...h.input,project:{...h.input.project,id:'other'}});expect(other.projectId).toBe('other');expect(other.cached).not.toBe(true);
 const doc=await h.service.observe({...h.input,documentId:'other'});expect(doc.documentId).toBe('other');expect(h.models.sourceText).toHaveBeenCalledTimes(3);
});
it('missing explicit vision, mismatched model and unverifiable server budget never dispatch or claim read',async()=>{
 const h=await setup({authorizeBudget:undefined});
 expect((await h.service.observe(h.input)).status).toBe('budget-unverified');
 expect((await h.service.observe({...h.input,modelId:'fallback'})).status).toBe('needs-model');
 expect((await h.service.observe({...h.input,project:{id:'p'}})).status).toBe('needs-model');
 expect(h.models.sourceText).not.toHaveBeenCalled();
});
it('an unknown request stays blocked across restart, model changes and source changes',async()=>{
 const h=await setup();h.models.sourceText.mockRejectedValue(Object.assign(Error('timeout'),{requestId:'original-request'}));
 expect((await h.service.observe(h.input)).status).toBe('unknown');
 const nextModel={...h.input.models[0],id:'new',baseUrl:'https://other.invalid'};
 const again=await createUploadVision(h.options).observe({...h.input,project:{id:'p',coordinator:{visionModelId:'new'}},modelId:'new',models:[nextModel]});
 expect(again.status).toBe('unknown');expect(h.models.sourceText).toHaveBeenCalledTimes(1);
 const altered=Buffer.from(h.input.sourceData,'base64');altered[altered.length-1]^=1;
 expect((await createUploadVision(h.options).observe({...h.input,sourceData:altered.toString('base64'),version:hash(altered)})).status).toBe('unknown');expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
it('unsupported document pages, animation and absent confirmation do not become visually read',async()=>{
 const h=await setup();expect((await h.service.observe({...h.input,name:'multi.pdf'})).status).toBe('failed');
 expect((await h.service.observe({...h.input,name:'animation.gif'})).status).toBe('unsupported');
 expect((await h.service.observe({...h.input,confirmed:false})).status).toBe('budget-unverified');expect(h.models.sourceText).not.toHaveBeenCalled();
});
it('concurrent same document requests use one persisted observation',async()=>{
 const h=await setup();const results=await Promise.all([h.service.observe(h.input),h.service.observe(h.input)]);expect(results.every(row=>row.status==='ready')).toBe(true);expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
import { createSourceText } from '../desktop/source-text-cache.cjs';
import { createCallLedger } from '../desktop/call-ledger.cjs';
import { atomic, read } from '../desktop/service-storage.cjs';
it('uses the real source cache and call ledger with a stable shared owner and a mock provider',async()=>{
 const h=await setup(),ledger=createCallLedger(h.profile),provider=vi.fn(async()=>({ok:true,text:'Actual mock visual result',usage:{totalTokens:12}}));
 const backendModels={text:async(model,prompt,images,_signal,_system,_progress,_saved,trace)=>{
  const result=await ledger.run(model,'chat',{...trace,requestShape:{fingerprint:hash(prompt),textCharacters:prompt.length,images:images.length}},provider);
  return result.text;
 }};
 backendModels.sourceText=createSourceText(h.profile,backendModels);
 const gate=async({ownerRunId,projectId})=>{await atomic(path.join(h.profile,'skill-runs',ownerRunId,'studio-job.json'),{id:ownerRunId,projectId,settings:{analysisLimits:{calls:2,tokens:100000,retries:1}}});return {allowed:true,reservationId:'trusted-reservation',ownerRunId};};
 const service=createUploadVision({...h.options,models:backendModels,authorizeBudget:gate});const result=await service.observe(h.input);
 expect(result.status).toBe('ready');expect(provider).toHaveBeenCalledTimes(1);
 const rows=await fs.readdir(path.join(h.profile,'call-ledger'));const row=await read(path.join(h.profile,'call-ledger',rows[0]));expect(row.runId).toBe(result.ownerRunId);expect(row.role).toBe('vision');expect(row.status).toBe('completed');
 const budget=await read(path.join(h.profile,'skill-runs',result.ownerRunId,'analysis-budget.json'));expect(Object.keys(budget.requests)).toHaveLength(1);
 await createUploadVision({...h.options,models:backendModels,authorizeBudget:gate}).observe(h.input);expect(provider).toHaveBeenCalledTimes(1);
});
it('a persistence failure after dispatch cannot trigger another request on restart',async()=>{
 const h=await setup();let fail=true;
 const store={read,atomic:async(file,value)=>{if(fail&&value.status==='ready'){fail=false;throw Error('disk full');}return atomic(file,value);}};
 const first=await createUploadVision({...h.options,store}).observe(h.input);expect(first.status).toBe('unknown');
 expect((await createUploadVision(h.options).observe(h.input)).status).toBe('unknown');expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
it('invalid image bytes do not consume a budget reservation or a model call',async()=>{
 const h=await setup(),bytes=Buffer.from('not an image');const result=await h.service.observe({...h.input,sourceData:bytes.toString('base64'),version:hash(bytes)});
 expect(result.status).toBe('failed');expect(h.authorizeBudget).not.toHaveBeenCalled();expect(h.models.sourceText).not.toHaveBeenCalled();
});
it('recovers the original durable source receipt after final observation save fails, without dispatching again',async()=>{
 const h=await setup(),provider=vi.fn(async()=> 'Durable real-source-cache observation');
 const models={text:provider};models.sourceText=createSourceText(h.profile,models);
 let fail=true;const store={read,atomic:async(file,value)=>{if(fail&&value.status==='ready'){fail=false;throw Error('outer snapshot failed');}return atomic(file,value);}};
 const first=await createUploadVision({...h.options,models,store}).observe(h.input);expect(first.status).toBe('unknown');
 const recovered=await createUploadVision({...h.options,models}).observe(h.input);expect(recovered.status).toBe('ready');expect(recovered.observation).toBe('Durable real-source-cache observation');expect(provider).toHaveBeenCalledTimes(1);
});
it('a genuine new source revision never returns the previous observation as its own',async()=>{
 const h=await setup();await h.service.observe(h.input);
 const changed=await sharp({create:{width:8,height:8,channels:3,background:'#00ff00'}}).png().toBuffer();
 const result=await h.service.observe({...h.input,sourceData:changed.toString('base64'),version:hash(changed)});
 expect(result.sourceVersion).toBe(hash(changed));expect(result.cached).not.toBe(true);expect(h.models.sourceText).toHaveBeenCalledTimes(2);
});
import { zipSync, strToU8 } from 'fflate';
import { pdfFixture } from '../desktop/document-fixture.cjs';
async function embeddedInput(input){const first=await sharp({create:{width:8,height:8,channels:3,background:'#ff0000'}}).png().toBuffer(),second=await sharp({create:{width:8,height:8,channels:3,background:'#00ff00'}}).png().toBuffer();const bytes=Buffer.from(zipSync({'word/document.xml':strToU8('<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Embedded visuals, not pages</w:t></w:r></w:p></w:body></w:document>'),'word/media/image1.png':first,'word/media/image2.png':second}));return {...input,name:'two.docx',sourceData:bytes.toString('base64'),version:hash(bytes)};}
it('requires explicit current project membership even when an arbitrary vision model is supplied',async()=>{const h=await setup();for(const participantModelIds of [undefined,[],['other']])expect((await h.service.observe({...h.input,project:{...h.input.project,participantModelIds}})).status).toBe('needs-model');expect(h.models.sourceText).not.toHaveBeenCalled();});
it('real embedded images persist one unit at a time and never count as full document pages',async()=>{
 const h=await setup(),input=await embeddedInput(h.input);const first=await h.service.observe(input);
 expect(first).toMatchObject({status:'partial',scope:'embedded-images',imageCount:2,readCount:1,coverageComplete:false});expect(first.units[0].status).toBe('ready');expect(first.units[1].status).toBe('pending');
 const second=await createUploadVision(h.options).observe(input);expect(second).toMatchObject({status:'partial',readCount:2,coverageComplete:false});expect(h.models.sourceText).toHaveBeenCalledTimes(2);
 expect((await createUploadVision(h.options).observe(input)).cached).toBe(true);expect(h.models.sourceText).toHaveBeenCalledTimes(2);
});
it('unknown on a later embedded image retains earlier observations and blocks further units or reimport replay',async()=>{
 const h=await setup(),input=await embeddedInput(h.input);await h.service.observe(input);h.models.sourceText.mockRejectedValue(Error('unknown second request'));
 const second=await h.service.observe(input);expect(second.status).toBe('unknown');expect(second.readCount).toBe(1);expect(second.units[0].status).toBe('ready');expect(second.units[0].observation).toContain('red');expect(second.units[1].status).toBe('unknown');
 expect((await createUploadVision(h.options).observe({...input,documentId:'reimported'})).status).toBe('unknown');expect(h.models.sourceText).toHaveBeenCalledTimes(2);
});
it('real two-page PDF becomes complete only after observing both actually rendered pages',async()=>{
 const h=await setup(),bytes=pdfFixture(),input={...h.input,name:'pages.pdf',sourceData:bytes.toString('base64'),version:hash(bytes)};
 const first=await h.service.observe(input);expect(first).toMatchObject({scope:'pdf-pages',totalPages:2,readCount:1,coverageComplete:false});expect(first.units.map(unit=>unit.page)).toEqual([1,2]);
 const second=await h.service.observe(input);expect(second).toMatchObject({status:'ready',readCount:2,coverageComplete:true});expect(h.models.sourceText).toHaveBeenCalledTimes(2);
},30000);
it('reimport can recover the original receipt across document IDs without another provider dispatch',async()=>{
 const h=await setup(),provider=vi.fn(async()=> 'Single paid observation');const models={text:provider};models.sourceText=createSourceText(h.profile,models);
 let fail=true;const store={read,atomic:async(file,value)=>{if(fail&&value.status==='ready'){fail=false;throw Error('outer save interrupted');}return atomic(file,value);}};
 expect((await createUploadVision({...h.options,models,store}).observe(h.input)).status).toBe('unknown');
 const result=await createUploadVision({...h.options,models}).observe({...h.input,documentId:'new-doc'});expect(result.status).toBe('ready');expect(result.documentId).toBe('new-doc');expect(provider).toHaveBeenCalledTimes(1);
});
it('completed embedded observations remain reusable without rerendering the source',async()=>{
 const h=await setup(),input=await embeddedInput(h.input);await h.service.observe(input);await h.service.observe(input);
 const parse=vi.fn(async()=>{throw Error('renderer unavailable now');});const result=await createUploadVision({...h.options,parse}).observe(input);
 expect(result.cached).toBe(true);expect(result.readCount).toBe(2);expect(result.coverageComplete).toBe(false);expect(parse).not.toHaveBeenCalled();expect(h.models.sourceText).toHaveBeenCalledTimes(2);
});
it('rejects corrupted cached unit locators instead of attributing a saved observation to another page',async()=>{
 const h=await setup();await h.service.observe(h.input);const file=path.join(h.profile,'upload-vision',hash(['p','d'])+'.json');const saved=await read(file);saved.units[0].locator='wrong source page';await atomic(file,saved);
 await expect(h.service.observe(h.input)).rejects.toThrow('校验');expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
it('rejects a cached record with another project identity even at the expected file path',async()=>{
 const h=await setup();await h.service.observe(h.input);const file=path.join(h.profile,'upload-vision',hash(['p','d'])+'.json');const saved=await read(file);saved.projectId='other';await atomic(file,saved);
 await expect(h.service.observe(h.input)).rejects.toThrow('身份');expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
it('a missing document state cannot bypass a surviving same-document pending source claim',async()=>{
 const h=await setup();h.models.sourceText.mockRejectedValue(Error('provider outcome unknown'));expect((await h.service.observe(h.input)).status).toBe('unknown');
 await fs.unlink(path.join(h.profile,'upload-vision',hash(['p','d'])+'.json'));
 const result=await createUploadVision(h.options).observe(h.input);expect(result.status).toBe('unknown');expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
