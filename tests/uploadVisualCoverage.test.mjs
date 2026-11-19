import { it, expect, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';
import { buildVisualCoverage } from '../desktop/upload-visual-coverage.cjs';
const zip = entries => Buffer.from(zipSync(Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,typeof value==='string'?strToU8(value):value]))));
// Actual PDF bytes with long text to avoid unrelated OCR dependencies.
function pdf(pages=2){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Count ${pages} /Kids [${Array.from({length:pages},(_,i)=>`${4+i*2} 0 R`).join(' ')}] >>`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 for(let i=0;i<pages;i++){
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 120] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+i*2} 0 R >>`);
  const text=`BT /F1 10 Tf 10 80 Td (Page ${i+1} actual visual document evidence with enough text) Tj ET`;
  objects.push(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
 }
 let body='%PDF-1.7\n';const offsets=[0];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(body));body+=`${i+1} 0 obj\n${o}\nendobj\n`;});
 const xref=Buffer.byteLength(body);body+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 return Buffer.from(body);
}
it('renders real PDF pages and binds a stable manifest to source and actual pixels',async()=>{
 const bytes=pdf();const a=await buildVisualCoverage(bytes,'spec.pdf');const b=await buildVisualCoverage(bytes,'spec.pdf');
 expect(a).toMatchObject({scope:'pdf-pages',totalPages:2,totalExtracted:2,manifestComplete:true});
 expect(a.units.map(u=>u.page)).toEqual([1,2]);expect(a.units.every(u=>u.kind==='page'&&u.status==='pending')).toBe(true);
 expect(a.coverageHash).toBe(b.coverageHash);expect(a.units.map(u=>u.imageHash)).toEqual(b.units.map(u=>u.imageHash));
 expect(a.units[0].imageHash).not.toBe(a.units[1].imageHash);
 const meta=await sharp(Buffer.from(a.images[0].source.split(',')[1],'base64')).metadata();expect(meta.width).toBeGreaterThan(0);
 expect((await buildVisualCoverage(pdf(3),'spec.pdf')).coverageHash).not.toBe(a.coverageHash);
});
it('rejects a mismatch rather than labelling partial render indices as proven PDF pages',async()=>{
 await expect(buildVisualCoverage(pdf(),'spec.pdf',async()=>({images:[],warnings:[]}))).rejects.toThrow('页面数量');
});
it('reads actual PDF page count before refusing an oversized scope without rendering',async()=>{
 const parse=vi.fn();const result=await buildVisualCoverage(pdf(13),'large.pdf',parse);
 expect(result.totalPages).toBe(13);expect(result.unsupported).toContain('12');expect(parse).not.toHaveBeenCalled();
});
it('extracts real DOCX raster media without confusing paragraph anchors with whole pages',async()=>{
 const png=await sharp({create:{width:8,height:5,channels:3,background:'#ff0000'}}).png().toBuffer();
 const bytes=zip({'word/document.xml':'<w:document><w:p><w:r><w:t>Evidence</w:t><a:blip r:embed="r1"/></w:r></w:p></w:document>','word/_rels/document.xml.rels':'<Relationships><Relationship Id="r1" Target="media/image1.png"/></Relationships>','word/media/image1.png':png,'word/media/image2.png':png});
 const result=await buildVisualCoverage(bytes,'spec.docx');
 expect(result).toMatchObject({scope:'embedded-images',totalExtracted:2,manifestComplete:false});
 expect(result.totalPages).toBeUndefined();expect(result.units[0].locator).toContain('段落 1');
 expect(result.units[1].locator).not.toContain('段落');expect(result.units.every(u=>u.kind==='embedded-image'&&u.page===undefined)).toBe(true);
 expect(result.warnings.join(' ')).toContain('未渲染文档整页');
});
it('caps embedded manifests while retaining actual extracted count and never claiming whole-page coverage',async()=>{
 const png=await sharp({create:{width:2,height:2,channels:3,background:'#fff'}}).png().toBuffer();
 const entries={'word/document.xml':'<w:document><w:p><w:r><w:t>Text</w:t></w:r></w:p></w:document>'};
 for(let i=0;i<13;i++)entries[`word/media/image${i}.png`]=png;
 const result=await buildVisualCoverage(zip(entries),'many.docx');
 expect(result.units).toHaveLength(12);expect(result.totalExtracted).toBe(13);expect(result.manifestComplete).toBe(false);expect(result.warnings.join(' ')).toContain('前12');
});
it('does not invent document page coverage for unsupported archive or preview formats',async()=>{
 for(const name of ['bundle.zip','drawing.svg','layered.psd','animation.gif'])expect((await buildVisualCoverage(Buffer.from('x'),name)).unsupported).toBeTruthy();
});
it('never renumbers sparse or out-of-order PDF renders by array position',async()=>{
 const image=page=>({name:`spec.pdf 第 ${page} 页`,source:'data:image/png;base64,AA=='});
 await expect(buildVisualCoverage(pdf(3),'spec.pdf',async()=>({images:[image(1),image(3)],warnings:[]}))).rejects.toThrow('页面数量');
 const reordered=await buildVisualCoverage(pdf(3),'spec.pdf',async()=>({images:[image(3),image(1),image(2)],warnings:[]}));
 expect(reordered.units.map(u=>u.page)).toEqual([3,1,2]);
 await expect(buildVisualCoverage(pdf(3),'spec.pdf',async()=>({images:[image(1),image(1),image(3)],warnings:[]}))).rejects.toThrow('定位');
});
