import { expect, it } from 'vitest';
import { makeProject } from './data';
import { applyDocumentReading, pendingDocumentReading, readableDocument, documentReadingLabel } from './projectDocumentReading';
import type { DocumentAsset } from './types';
const source: DocumentAsset = {id:'doc',name:'old.docx',type:'docx',size:12,storageKey:'original',status:'attached'};
const result: DocumentAsset = {...source,status:'parsed',content:'new text',reading:{version:'hash',state:'text-extracted',warnings:['image not analyzed']}};
it('updates the existing identity without copying documents and preserves concurrent metadata',()=>{
 const project={...makeProject('p'),documents:[{...source,materialRole:'product' as const}]};
 const patch=applyDocumentReading(project,project.id,source,result)!;
 expect(patch.documents).toHaveLength(1);expect(patch.documents![0]).toMatchObject({id:'doc',storageKey:'original',materialRole:'product',content:'new text'});
 expect(project.documents[0].content).toBeUndefined();
});
it('rejects removed, changed, foreign-project and wrong-result sources',()=>{
 const project={...makeProject('p'),documents:[source]};
 expect(applyDocumentReading(project,'other',source,result)).toBeNull();
 expect(applyDocumentReading({...project,documents:[]},project.id,source,result)).toBeNull();
 expect(applyDocumentReading({...project,documents:[{...source,storageKey:'new'}]},project.id,source,result)).toBeNull();
 expect(applyDocumentReading(project,project.id,source,{...result,id:'other'})).toBeNull();
 expect(applyDocumentReading({...project,documents:[result]},project.id,source,result)).toBeNull();
});
it('retains failed state across restart and excludes failed cached text from usable evidence',()=>{
 const failed={...source,id:'failed',content:'old preserved text',reading:{version:'original',state:'failed' as const,warnings:['missing original']}};
 const restored=JSON.parse(JSON.stringify({...makeProject('p'),documents:[failed,result]}));
 expect(readableDocument(failed)).toBe(false);expect(documentReadingLabel(failed)).toContain('解析失败');
 expect(pendingDocumentReading(restored)).toHaveLength(1);
 expect(readableDocument(result)).toBe(true);expect(documentReadingLabel(result)).toContain('图片理解未确认');
});

it('does not write parsed bytes into a colliding reference with a different original',()=>{
 const project={...makeProject('p'),documents:[{...source,storageKey:'different'}],brandDocuments:[source]};
 const patch=applyDocumentReading(project,project.id,source,result)!;
 expect(patch.documents![0].content).toBeUndefined();expect(patch.documents![0].storageKey).toBe('different');
 expect(patch.brandDocuments![0].content).toBe('new text');
});
