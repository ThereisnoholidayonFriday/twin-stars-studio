import { createHash } from 'node:crypto';
import { verifyProjectVisualReadings } from './projectVisualReading';
import { it, expect } from 'vitest';
import { projectDocumentContext } from './projectDocumentContext';
import type { Project, DocumentAsset } from './types';
const doc=(id:string,content:string):DocumentAsset=>({id,name:id+'.txt',type:'text/plain',size:content.length,content,status:'parsed'});
const project=(id:string,documents:DocumentAsset[])=>({id,documents,assets:[]} as unknown as Project);
it('uses only current project and excludes explicit attachments and unreadable data',()=>{
 const bad={...doc('bad','not actually parsed'),reading:{state:'failed' as const,version:'1',warnings:['broken']}};
 const a=project('a',[doc('current','current value'),bad]);
 const b=project('b',[doc('secret','other project')]);
 expect(projectDocumentContext(a,'value').documents.map(x=>x.id)).toEqual(['current']);
 expect(projectDocumentContext(a,'value').missing.map(x=>x.id)).toEqual(['bad']);
 expect(projectDocumentContext(b,'value').documents[0].id).toBe('secret');
 expect(projectDocumentContext(a,'value',[a.documents[0]]).documents).toEqual([]);
});
it('bounds excerpts, reports partial coverage, and does not retain prior source revisions',()=>{
 const source=doc('spec','old '.repeat(2000));
 const p=project('p',[source]);const result=projectDocumentContext(p,'old',[],2000);
 expect(result.truncated).toBe(true);expect(result.documents[0].content!.length).toBeLessThanOrEqual(2000);
 p.documents=[{...source,content:'new version',reading:{state:'text-extracted',version:'v2',warnings:[]}}];
 const next=projectDocumentContext(p,'new');expect(next.documents[0].content).not.toContain('old');expect(next.evidence[0].version).toBe('v2');
 p.documents=[];expect(projectDocumentContext(p,'new').documents).toEqual([]);
});
it('restores saved project metadata and retrieval after serialization without cross-project cache',()=>{
 const saved=project('p',[{...doc('source','persistent evidence'),reading:{state:'text-extracted',version:'sha-current',warnings:['images not read']}}]);
 const restored=JSON.parse(JSON.stringify(saved)) as Project;
 const result=projectDocumentContext(restored,'evidence');
 expect(result.evidence[0].version).toBe('sha-current');
 expect(result.documents[0].reading?.warnings).toEqual(['images not read']);
 expect(projectDocumentContext(project('empty',[]),'evidence').documents).toEqual([]);
});
it('caps scanning large document collections and truthfully reports incomplete coverage',()=>{
 const result=projectDocumentContext(project('p',[doc('large','x'.repeat(1800*600))]),'x',[],24000);
 expect(result.truncated).toBe(true);expect(result.documents.reduce((n,d)=>n+(d.content?.length||0),0)).toBeLessThan(24100);
});
it('restores parsed source versions through the actual workspace codec after a fresh reader',async()=>{
 const {createWorkspaceCodec}=await import('./workspaceCodec');
 const state={projects:[project('a',[{...doc('doc','evidence '.repeat(5000)),reading:{state:'text-extracted' as const,version:'sha-v2',warnings:['no vision']}}]),project('b',[])]};
 const writer=createWorkspaceCodec();const saved=await writer.prepare(state);saved.commit();
 const loaded=createWorkspaceCodec().restore(structuredClone(saved.record),saved.values) as typeof state;
 expect(projectDocumentContext(loaded.projects[0],'evidence').evidence[0].version).toBe('sha-v2');
 expect(projectDocumentContext(loaded.projects[1],'evidence').documents).toEqual([]);
 loaded.projects[0].documents=[];
 const removed=await createWorkspaceCodec().prepare(loaded);
 const restarted=createWorkspaceCodec().restore(removed.record,removed.values) as typeof state;
 expect(projectDocumentContext(restarted.projects[0],'evidence').documents).toEqual([]);
});

const materialGroups = ['documents', 'brandDocuments', 'researchDocuments', 'brandFontDocuments', 'brandLogoDocuments'] as const;
it.each(materialGroups)('retrieves live %s text, excludes other projects, and invalidates replacements and removal', group => {
 const current = project('current', []), other = project('other', []);
 current[group] = [{...doc('shared-id','CURRENT_EVIDENCE'),reading:{state:'text-extracted',version:'v1',warnings:[]}}];
 other[group] = [{...doc('shared-id','OTHER_PROJECT_SECRET'),reading:{state:'text-extracted',version:'other-v1',warnings:[]}}];
 expect(projectDocumentContext(other,'SECRET').documents[0].content).toContain('OTHER_PROJECT_SECRET');
 const first = projectDocumentContext(current,'EVIDENCE');
 expect(first.documents[0].content).toContain('CURRENT_EVIDENCE');
 expect(JSON.stringify(first)).not.toContain('OTHER_PROJECT_SECRET');
 current[group] = [{...doc('shared-id','UPDATED_EVIDENCE'),reading:{state:'text-extracted',version:'v2',warnings:[]}}];
 const changed = projectDocumentContext(current,'EVIDENCE');
 expect(changed.documents[0].content).toContain('UPDATED_EVIDENCE');
 expect(changed.documents[0].content).not.toContain('CURRENT_EVIDENCE');
 expect(changed.evidence[0].version).toBe('v2');
 expect(projectDocumentContext(current,'EVIDENCE',current[group]).documents).toEqual([]);
 current[group] = [];
 expect(projectDocumentContext(current,'EVIDENCE').documents).toEqual([]);
});
it('shares the material picker identity policy without duplicate stale text across groups',()=>{
 const p=project('p',[doc('same','stale general copy')]);
 p.brandLogoDocuments=[doc('same','current logo usage')];
 const result=projectDocumentContext(p,'logo');
 expect(result.documents).toHaveLength(1);
 expect(result.documents[0].content).toContain('current logo usage');
 expect(result.documents[0].content).not.toContain('stale general');
});
it('does not mistake font/logo names or failed/vision-only extraction for understood content',()=>{
 const p=project('p',[]);
 p.brandFontDocuments=[{...doc('font','UNTRUSTED_FAILED_TEXT'),reading:{state:'failed',version:'f1',warnings:['font parse failed']}}];
 p.brandLogoDocuments=[{...doc('logo','NOT_VISUALLY_READ'),reading:{state:'needs-vision',version:'l1',warnings:['needs visual interpretation']}}];
 const result=projectDocumentContext(p,'font logo');
 expect(result.documents).toEqual([]);expect(result.evidence).toEqual([]);
 expect(result.missing.map(item=>item.id)).toEqual(['font','logo']);
 expect(result.notice).toContain('不代表完整阅读全部资料或理解图片');
});
it('bounds combined excerpts including separators across all five collections',()=>{
 const p=project('p',[]);
 for(const group of materialGroups)p[group]=[doc(group,'matching '.repeat(3000))];
 for(const budget of [0,2000,4000,12000]){
  const result=projectDocumentContext(p,'matching',[],budget);
  expect(result.documents.reduce((sum,item)=>sum+(item.content?.length||0),0)).toBeLessThanOrEqual(budget);
  expect(result.truncated).toBe(true);
 }
});

const sha = (text:string) => createHash('sha256').update(text).digest('hex');
function seal(d:DocumentAsset):DocumentAsset {
 const v=d.visualReading!;
 if(v.units){
  for(const unit of v.units)if(unit.status==='ready')unit.digest=sha(unit.observation || '');
  v.coverageHash=sha(JSON.stringify([v.sourceVersion,v.coverageVersion,v.scope,v.totalPages || null,v.totalExtracted,v.units.map(({id,locator,page,imageHash})=>({id,locator,page,imageHash}))]));
 }else Object.assign(v,{digest:sha(v.observation || '')});
 return d;
}
async function verifiedContext(...args:Parameters<typeof projectDocumentContext>){await verifyProjectVisualReadings(args[0]);return projectDocumentContext(...args);}
const visualDocument = (): DocumentAsset => seal({...doc('image','SOURCE_TEXT'),name:'product.png',storageKey:'saved-image',reading:{version:'a'.repeat(64),state:'text-extracted',warnings:[]},visualReading:{projectId:'p',documentId:'image',sourceStorageKey:'saved-image',sourceVersion:'a'.repeat(64),status:'ready',scope:'original-image',observation:'MODEL_OBSERVATION',modelId:'vision-model',modelName:'Vision',imageCount:1,readCount:1,warnings:['unverified'],updatedAt:'2026-11-18T00:00:00Z'}});
it('keeps actual text and model observations separate, including for explicit attachments',async()=>{
 const d=visualDocument(),p=project('p',[d]);
 const result=await verifiedContext(p,'product');
 expect(result.documents[0].content).toContain('SOURCE_TEXT');
 expect(result.documents[0].content).not.toContain('MODEL_OBSERVATION');
 expect(result.visualObservations[0]).toMatchObject({id:'image',version:'a'.repeat(64),modelId:'vision-model',scope:'original-image',readCount:1,imageCount:1,observation:'MODEL_OBSERVATION'});
 expect(result.visualNotice).toContain('不是已核实事实');
 const explicit=await verifiedContext(p,'product',[d]);
 expect(explicit.documents).toEqual([]);expect(explicit.visualObservations).toHaveLength(1);
 expect(d.content).toBe('SOURCE_TEXT');expect(d.status).toBe('parsed');
});
it.each(['project','document','storage','version','partial-coverage','unsupported-scope','not-ready','empty'])( 'rejects visual evidence with invalid %s without dropping valid text', async failure=>{
 const d=visualDocument();
 if(failure==='project')d.visualReading!.projectId='other';
 if(failure==='document')d.visualReading!.documentId='other';
 if(failure==='storage')d.storageKey='replacement';
 if(failure==='version')d.reading!.version='b'.repeat(64);
 if(failure==='partial-coverage')d.visualReading!.readCount=0;
 if(failure==='unsupported-scope')Object.assign(d.visualReading!,{scope:'whole-document'});
 if(failure==='not-ready')d.visualReading!.status='budget-unverified';
 if(failure==='empty')d.visualReading!.observation='';
 const result=await verifiedContext(project('p',[d]),'product');
 expect(result.visualObservations).toEqual([]);expect(result.visualMissing).toHaveLength(1);
 expect(result.documents[0].content).toContain('SOURCE_TEXT');
});
it('does not promote image-only visual observations to parsed text and invalidates deletion',async()=>{
 const d=visualDocument();d.content=undefined;d.status='attached';d.reading!.state='needs-vision';
 const p=project('p',[]);p.brandLogoDocuments=[d];
 const result=await verifiedContext(p,'product');
 expect(result.documents).toEqual([]);expect(result.visualObservations).toHaveLength(1);
 expect(d.status).toBe('attached');
 p.brandLogoDocuments=[];
 expect((await verifiedContext(p,'product')).visualObservations).toEqual([]);
});
it('bounds combined visual and textual payloads and identifies truncated observations',async()=>{
 const d=visualDocument();d.visualReading!.observation='V'.repeat(5000);d.content='T'.repeat(5000);seal(d);
 const result=await verifiedContext(project('p',[d]),'product',[],2500);
 expect(result.visualObservations[0].partial).toBe(true);expect(result.truncated).toBe(true);
 expect(result.documents[0].content).toContain('TTTT');
 expect(result.visualObservations.reduce((sum,item)=>sum+item.observation.length,0)+result.documents.reduce((sum,item)=>sum+item.content!.length,0)).toBeLessThanOrEqual(2500);
});

it('reuses verified immutable originals without legacy text-reading metadata',async()=>{
 const d=visualDocument();delete d.reading;d.content=undefined;d.status='attached';
 const result=await verifiedContext(project('p',[d]),'product');
 expect(result.visualObservations[0].observation).toBe('MODEL_OBSERVATION');
 expect(result.documents).toEqual([]);
});

function multiVisual(scope: 'pdf-pages'|'embedded-images', readyCount=1) {
 const d=visualDocument();d.name=scope==='pdf-pages'?'source.pdf':'source.docx';
 d.visualReading={...d.visualReading!,scope,status:'partial',observation:undefined,imageCount:2,readCount:readyCount,coverageVersion:'upload-visual-coverage-1',coverageHash:'c'.repeat(64),coverageComplete:false,totalPages:scope==='pdf-pages'?2:undefined,totalExtracted:2,units:[1,2].map(page=>({id:String(page).repeat(64),kind:scope==='pdf-pages'?'page':'embedded-image',locator:scope==='pdf-pages'?'PDF page '+page:'paragraph '+page,page:scope==='pdf-pages'?page:undefined,imageHash:'d'.repeat(64),status:page<=readyCount?'ready':'pending',observation:page<=readyCount?'OBSERVED_UNIT_'+page:undefined,digest:page<=readyCount?'e'.repeat(64):undefined}))};
 return seal(d);
}
it('reuses only completed PDF units, preserves source text and names omitted coverage',async()=>{
 const d=multiVisual('pdf-pages');const result=await verifiedContext(project('p',[d]),'source');
 expect(result.documents[0].content).toContain('SOURCE_TEXT');
 expect(result.visualObservations).toHaveLength(1);expect(result.visualObservations[0]).toMatchObject({scope:'pdf-pages',page:1,unitId:'1'.repeat(64),partial:true,coverageComplete:false,observation:'OBSERVED_UNIT_1'});
 expect(result.visualMissing).toHaveLength(1);
 expect(JSON.stringify(result.visualObservations)).not.toContain('OBSERVED_UNIT_2');
});
it('never promotes fully observed embedded images to complete Office page coverage',async()=>{
 const d=multiVisual('embedded-images',2);d.visualReading!.coverageComplete=true;
 const result=await verifiedContext(project('p',[d]),'source');
 expect(result.visualObservations).toHaveLength(2);expect(result.visualObservations.every(item=>item.partial && !item.coverageComplete)).toBe(true);
 expect(result.visualMissing[0].reason).toContain('文档整页');
});
it.each(['no-total','duplicate-page','out-of-range','bad-digest','bad-kind','duplicate-id'])('rejects unsupported complete PDF coverage claim: %s',async failure=>{
 const d=multiVisual('pdf-pages',2),v=d.visualReading!;v.coverageComplete=true;
 if(failure==='no-total')delete v.totalPages;
 if(failure==='duplicate-page')v.units![1].page=1;
 if(failure==='out-of-range')v.units![1].page=3;
 if(failure==='bad-digest')v.units![1].digest='not-a-digest';
 if(failure==='bad-kind')v.units![1].kind='embedded-image';
 if(failure==='duplicate-id')v.units![1].id=v.units![0].id;
 const result=await verifiedContext(project('p',[d]),'source');
 expect(result.visualObservations.every(item=>!item.coverageComplete)).toBe(true);expect(result.visualMissing.length).toBeGreaterThan(0);
});
it('reports PDF scope complete only with unique ready units for all declared actual pages',async()=>{
 const d=multiVisual('pdf-pages',2);d.visualReading!.coverageComplete=true;
 const result=await verifiedContext(project('p',[d]),'source');
 expect(result.visualObservations.every(item=>item.coverageComplete)).toBe(true);expect(result.visualMissing).toEqual([]);
 expect(result.visualNotice).toContain('单元已读不代表其他页面或整份资料已读');
});

it('requires fresh verification after restart and refuses post-verification observation or locator mutation',async()=>{
 const p=project('p',[multiVisual('pdf-pages')]);
 expect(projectDocumentContext(p,'source').visualObservations).toEqual([]);
 await verifyProjectVisualReadings(p);
 expect(projectDocumentContext(p,'source').visualObservations).toHaveLength(1);
 const restored=JSON.parse(JSON.stringify(p)) as Project;
 expect(projectDocumentContext(restored,'source').visualObservations).toEqual([]);
 await verifyProjectVisualReadings(restored);
 expect(projectDocumentContext(restored,'source').visualObservations).toHaveLength(1);
 restored.documents[0].visualReading!.units![0].observation='FORGED_OBSERVATION';
 expect(projectDocumentContext(restored,'source').visualObservations).toEqual([]);
 await verifyProjectVisualReadings(restored);
 expect(projectDocumentContext(restored,'source').visualObservations).toEqual([]);
 p.documents[0].visualReading!.units![0].locator='FORGED_PAGE_LOCATION';
 expect(projectDocumentContext(p,'source').visualObservations).toEqual([]);
 await verifyProjectVisualReadings(p);
 expect(projectDocumentContext(p,'source').visualObservations).toEqual([]);
});
