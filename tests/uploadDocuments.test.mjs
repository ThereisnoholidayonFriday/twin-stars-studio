import { it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readUpload } from '../desktop/upload-documents.cjs';
import { parseMaterial } from '../desktop/local-materials.cjs';
it('direct DOCX uses the directory parser, with content version and locations', async () => {
 const bytes=Buffer.from(zipSync({'word/document.xml': strToU8('<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Model ABC 42 cm</w:t></w:r></w:p></w:body></w:document>')}));
 const result=await readUpload({name:'spec.docx',sourceData:bytes.toString('base64')});
 const folder=await parseMaterial(bytes,'spec.docx',{fullText:true,lazyImages:true});
 expect(result.content).toBe(folder.content); expect(result.reading.state).toBe('text-extracted'); expect(result.reading.version).toMatch(/^[a-f0-9]{64}$/); expect(result.reading.locations.length).toBeGreaterThan(0);
 const changed=await readUpload({name:'spec.txt',sourceData:Buffer.from('new').toString('base64')});expect(changed.reading.version).not.toBe(result.reading.version);
});
it('corrupt files remain failed rather than successfully read', async()=>{
 const result=await readUpload({name:'bad.docx',sourceData:'YmFk'});expect(result.reading.state).toBe('failed');expect(result.content).toBe('');expect(result.reading.warnings.length).toBeGreaterThan(0);
});
it('image extraction is not visual understanding', async()=>{
 const result=await readUpload({name:'image.png',sourceData:'YQ=='},async()=>({content:'',images:[{}]}));expect(result.reading.state).toBe('needs-vision');expect(result.reading.imageCount).toBe(1);
});
it('accepts bytes only, not filesystem paths or malformed encoding',async()=>{
 await expect(readUpload({name:'../secret.txt',sourceData:'YQ=='})).rejects.toThrow();
 await expect(readUpload({name:'secret.txt',path:'C:/secret.txt'})).rejects.toThrow();
 await expect(readUpload({name:'secret.txt',sourceData:'x'})).rejects.toThrow();
});
