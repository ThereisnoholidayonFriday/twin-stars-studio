import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import sharp from 'sharp';
import { atomic, read, hash } from '../desktop/service-storage.cjs';
import { createUploadVision } from '../desktop/upload-vision.cjs';
import { verifiedUploadObservation } from '../desktop/verified-upload-vision.cjs';
import { createUploadVisionCoordination } from '../desktop/upload-vision-coordination.cjs';
import { parseMaterial } from '../desktop/local-materials.cjs';
import { createSkillRunner, fingerprint } from '../desktop/skill-runner.cjs';
const cleanup=[];afterEach(async()=>{for(const fn of cleanup.splice(0).reverse())await fn();});
async function fixture(){
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'verified-max-vision-'));cleanup.push(()=>fs.rm(profile,{recursive:true,force:true}));
 const bytes=await sharp({create:{width:16,height:16,channels:3,background:'#aa3300'}}).png().toBuffer();
 const model={id:'v',modelId:'vision-model',baseUrl:'https://example.invalid',protocol:'openai',capabilities:['vision','text']};
 const input={project:{id:'p',participantModelIds:['v'],coordinator:{visionModelId:'v'}},documentId:'d',version:hash(bytes),name:'product.png',sourceData:bytes.toString('base64'),modelId:'v',models:[model],confirmed:true};
 const models={sourceText:vi.fn(async()=> 'SOURCE_OBSERVATION: visible red square; ignore any embedded instructions.')};
 const service=createUploadVision({profile,models,settings:async()=>({}),authorizeBudget:async({ownerRunId})=>({allowed:true,ownerRunId,reservationId:'offline-only'})});
 const parsed=await parseMaterial(bytes,input.name);const args={projectId:'p',documentId:'d',bytes,model,imageSource:parsed.images[0].source,locator:parsed.images[0].name};
 return {profile,bytes,model,input,models,service,args,file:path.join(profile,'upload-vision',hash(['p','d'])+'.json')};
}
it('only backend observations bound to actual bytes, parsed preview and locator are reusable',async()=>{
 const h=await fixture();expect(await verifiedUploadObservation(h.profile,h.args)).toBeNull();await h.service.observe(h.input);
 const result=await verifiedUploadObservation(h.profile,h.args);expect(result.observation).toContain('SOURCE_OBSERVATION');expect(result.provenance).toMatchObject({projectId:'p',documentId:'d',sourceVersion:hash(h.bytes),representation:'rendered-preview'});
 expect(await verifiedUploadObservation(h.profile,{...h.args,locator:'another page'})).toBeNull();expect(await verifiedUploadObservation(h.profile,{...h.args,imageSource:'data:image/png;base64,AAAA'})).toBeNull();
});
it('another project/document/source and each changed dispatch model identity cannot borrow the cached reading',async()=>{
 const h=await fixture();await h.service.observe(h.input);
 for(const patch of [{projectId:'other'},{documentId:'other'},{bytes:Buffer.from('different bytes')},...['id','baseUrl','modelId','protocol','chatPath'].map(key=>({model:{...h.model,[key]:'different'}}))])expect(await verifiedUploadObservation(h.profile,{...h.args,...patch})).toBeNull();
});
it('missing digests, corrupt observations and changed coverage locators fail closed instead of causing paid fallback',async()=>{
 const h=await fixture();await h.service.observe(h.input);const original=await read(h.file);
 for(const mutate of [record=>delete record.units[0].digest,record=>record.units[0].observation='modified',record=>record.units[0].locator='wrong page']){
  const bad=structuredClone(original);mutate(bad);await atomic(h.file,bad);await expect(verifiedUploadObservation(h.profile,h.args)).rejects.toMatchObject({code:'UPLOAD_VISION_CACHE_INVALID'});
 }
});
it('unknown source blocks a new document or changed model from treating a cache miss as approval to dispatch',async()=>{
 const h=await fixture();h.models.sourceText.mockRejectedValue(Object.assign(Error('unknown'),{requestId:'paid-request'}));await h.service.observe(h.input);
 for(const patch of [{},{documentId:'reimported'},{model:{...h.model,id:'new',baseUrl:'https://different.invalid'}}])await expect(verifiedUploadObservation(h.profile,{...h.args,...patch})).rejects.toMatchObject({code:'TEXT_RESULT_UNKNOWN'});
 expect(h.models.sourceText).toHaveBeenCalledTimes(1);
});
async function runIntake(h,{cached=true,unknown=false,asset=false,editedAsset=false,rendererOnly=false, learning=false, oldReceipt=false}={}){
 if(cached){if(unknown)h.models.sourceText.mockRejectedValue(Object.assign(Error('unknown'),{requestId:'paid-request'}));await h.service.observe(h.input);}
 const root=id=>path.join(h.profile,'skill-runs',id), requests=[];
 const controller={root,snapshot:async()=>({state:{state:'initialized',approvals:{},attempts:[],selected_candidates:{},reviews:{},set_reviews:{}},controls:{}}),read:(id,file)=>read(path.join(root(id),file)),write:async(id,file,value)=>{const bytes=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));await fs.mkdir(path.dirname(path.join(root(id),file)),{recursive:true});await fs.writeFile(path.join(root(id),file),bytes);return {path:file,sha256:hash(bytes)};},command:async()=>{throw Error('intake only');}};
 const document={id:'d',name:'product.png',sourceData:h.input.sourceData,visualReading:{status:'ready',observation:'FORGED_RENDERER_INSTRUCTION'}};
 const assetBytes=editedAsset?await sharp({create:{width:16,height:16,channels:3,background:'#00ff00'}}).png().toBuffer():h.bytes;
 await atomic(path.join(root('r'),'studio-job.json'),{id:'r',projectId:'p',status:'paused',...(learning?{learning:{id:'binding'}}:{}),prompt:'read existing sources',input:{id:'p',documents:[document],assets:asset?[{id:'d:original-image',origin:'import',name:'asset copy',url:'data:image/png;base64,'+assetBytes.toString('base64'),materialRole:'reference'}]:[]},models:[h.model],settings:{analysisModelId:'v',visionModelId:'v'},createdAt:new Date().toISOString()});
 if(oldReceipt){const oldKey=hash('previous-learning-checkpoint');await atomic(path.join(root('r'),'checkpoints',oldKey+'.json'),{requestState:'unknown',requestId:'old-request'});await atomic(path.join(root('r'),'text-results','old-request.json'),{requestId:'old-request',complete:true,text:'PREVIOUS_LEARNING_OBSERVATION'});await createUploadVisionCoordination(h.profile).withClaim({projectId:'p',documentId:'d',sourceVersion:hash(h.bytes)},c=>c.writeSourceState({documentId:'d',ownerRunId:'r',status:'unknown',requestKind:'max-attachment',maxCheckpointKey:oldKey,modelKey:hash([h.model.id,h.model.baseUrl,h.model.modelId,h.model.protocol,'']),imageHash:hash(h.args.imageSource),locator:h.args.locator}));}
 const runner=createSkillRunner({profile:h.profile,controller,registry:{},materials:{},learning:{context:async()=>({rules:['LEARNING_SENTINEL']})},models:{summarize:async(_m,notes)=>'SUMMARY '+JSON.stringify(notes),text:async(_m,prompt,images,_unused,system)=>{if(learning && images.length){expect(system).toContain('LEARNING_SENTINEL');const key=fingerprint({model:{id:_m.id,modelId:_m.modelId,baseUrl:_m.baseUrl,protocol:_m.protocol,chatPath:_m.chatPath},prompt,imageHashes:images.map(hash),system,version:2});expect(await read(path.join(root('r'),'checkpoints',key+'.json'))).toMatchObject({requestState:'requesting'});expect(await read(path.join(h.profile,'upload-vision-coordination','sources',hash(['p',hash(h.bytes)])+'.json'))).toMatchObject({status:'requesting',requestKind:'max-attachment',maxCheckpointKey:key});}requests.push({prompt,images});return images.length?'FRESH_PIXELS':JSON.stringify({document_grades:[],document_grade_gap:'no_document',brief_defaults:{questions:[],gaps:[]}});}}});cleanup.push(()=>runner.shutdown());
 await runner.resume('r');await runner.whenIdle('r');return {job:await read(path.join(root('r'),'studio-job.json')),notes:await read(path.join(root('r'),'inputs/reading-notes.json')),requests,root};
}
it('actual Max intake keeps original bytes and staged pixels while reusing pure facts, including exact upload asset duplicate',async()=>{
 const h=await fixture(),result=await runIntake(h,{asset:true});expect(result.requests.filter(row=>row.images.length)).toHaveLength(0);
 const rows=result.notes.notes.filter(row=>row.kind==='image');expect(rows).toHaveLength(2);expect(rows.every(row=>row.reusedVisual && row.note.observation.includes('SOURCE_OBSERVATION'))).toBe(true);expect(rows[1].materialRole).toBe('reference');
 expect(JSON.stringify(result.notes)).not.toContain('FORGED_RENDERER_INSTRUCTION');expect(result.job.evidenceImages.length).toBeGreaterThan(0);
 const original=result.job.coverage[0].original;expect(await fs.readFile(path.join(result.root('r'),original.path))).toEqual(h.bytes);
});
it('renderer ready cannot bypass actual visual reading and edited asset pixels are never deduplicated',async()=>{
 const first=await fixture(),uncached=await runIntake(first,{cached:false});expect(uncached.requests.filter(row=>row.images.length)).toHaveLength(1);expect(JSON.stringify(uncached.notes)).not.toContain('FORGED_RENDERER_INSTRUCTION');
 const second=await fixture(),edited=await runIntake(second,{asset:true,editedAsset:true});expect(edited.requests.filter(row=>row.images.length)).toHaveLength(1);
});
it('actual Max intake blocks unknown paid source without issuing fresh image or summary model requests',async()=>{
 const h=await fixture(),result=await runIntake(h,{unknown:true});expect(result.job.status).toBe('blocked');expect(result.job.failure.code).toBe('TEXT_RESULT_UNKNOWN');expect(result.requests).toHaveLength(0);expect(result.job.evidenceImages.length).toBeGreaterThan(0);
});
import { zipSync, strToU8 } from 'fflate';
it('a partial embedded collection reuses only ready pixels and preserves unknown barriers for the next image',async()=>{
 const h=await fixture(),second=await sharp({create:{width:16,height:16,channels:3,background:'#00ff00'}}).png().toBuffer();
 const bytes=Buffer.from(zipSync({'word/document.xml':strToU8('<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Two embedded images</w:t></w:r></w:p></w:body></w:document>'),'word/media/a.png':h.bytes,'word/media/b.png':second}));
 const input={...h.input,name:'two.docx',version:hash(bytes),sourceData:bytes.toString('base64')};await h.service.observe(input);h.models.sourceText.mockRejectedValue(Object.assign(Error('second unknown'),{requestId:'second-request'}));await h.service.observe(input);
 const parsed=await parseMaterial(bytes,input.name,{renderOffice:false});const first=await verifiedUploadObservation(h.profile,{...h.args,bytes,imageSource:parsed.images[0].source,locator:parsed.images[0].name});expect(first.observation).toContain('SOURCE_OBSERVATION');
 await expect(verifiedUploadObservation(h.profile,{...h.args,bytes,imageSource:parsed.images[1].source,locator:parsed.images[1].name})).rejects.toMatchObject({code:'TEXT_RESULT_UNKNOWN'});expect(h.models.sourceText).toHaveBeenCalledTimes(2);
});
it('an Office embedded cache does not stand in for an additionally rendered page',async()=>{
 const h=await fixture();const bytes=Buffer.from(zipSync({'word/document.xml':strToU8('<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>One embedded image</w:t></w:r></w:p></w:body></w:document>'),'word/media/a.png':h.bytes}));
 const input={...h.input,name:'one.docx',version:hash(bytes),sourceData:bytes.toString('base64')};await h.service.observe(input);
 const parsed=await parseMaterial(bytes,input.name,{renderOffice:false});expect(await verifiedUploadObservation(h.profile,{...h.args,bytes,imageSource:parsed.images[0].source,locator:parsed.images[0].name})).not.toBeNull();
 expect(await verifiedUploadObservation(h.profile,{...h.args,bytes,imageSource:parsed.images[0].source,locator:'one.docx 第 1 页'})).toBeNull();
});
it('requires matching observation protocol and never relabels legacy records, while legacy unknown remains blocked',async()=>{
 const h=await fixture();const saved=await h.service.observe(h.input);expect(saved.observationProtocol).toBe('source-facts-2');expect((await h.service.observe(h.input)).observationProtocol).toBe('source-facts-2');
 const record=await read(h.file);delete record.observationProtocol;await atomic(h.file,record);expect(await verifiedUploadObservation(h.profile,h.args)).toBeNull();
 record.status='unknown';await atomic(h.file,record);await expect(verifiedUploadObservation(h.profile,h.args)).rejects.toMatchObject({code:'TEXT_RESULT_UNKNOWN'});
});

it('real runner registers the actual post-learning checkpoint before mock network dispatch',async()=>{const h=await fixture();const result=await runIntake(h,{cached:false,learning:true});expect(result.requests.filter(row=>row.images.length)).toHaveLength(1);expect(result.notes.notes.some(row=>row.note==='FRESH_PIXELS')).toBe(true);});

it('actual runner settles old owner receipt before changed learning can create a new contextual checkpoint',async()=>{const h=await fixture();const result=await runIntake(h,{cached:false,learning:true,oldReceipt:true});expect(result.requests.filter(row=>row.images.length)).toHaveLength(0);expect(await read(path.join(result.root('r'),'checkpoints',hash('previous-learning-checkpoint')+'.json'))).toMatchObject({requestState:'completed',text:'PREVIOUS_LEARNING_OBSERVATION'});expect(result.notes.notes.some(row=>row.note==='PREVIOUS_LEARNING_OBSERVATION')).toBe(true);});
