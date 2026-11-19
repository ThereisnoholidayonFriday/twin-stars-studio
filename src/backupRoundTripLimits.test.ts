import { it, expect, vi, beforeEach } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { makeProject } from './data';
import { createProjectBundle, importProjectBundle, PROJECT_BUNDLE_ORIGINAL_LIMIT } from './projectBundle';
import { createProjectExport, validateImportedProject } from './utils';
import { localFileLimit, portableDocumentSizeLimit } from './documentLimits';
import { readLocalFile, saveLocalFile, removeLocalFile } from './localLibrary';
vi.mock('./localLibrary', () => ({readLocalFile:vi.fn(),saveLocalFile:vi.fn(),removeLocalFile:vi.fn()}));
beforeEach(()=> { vi.resetAllMocks(); vi.mocked(readLocalFile).mockResolvedValue(new Blob(['x'])); vi.mocked(saveLocalFile).mockImplementation(async file=>({storageKey:'restored',name:file.name,type:file.type,size:file.size,createdAt:''})); });
const project = (count=1) => ({...makeProject('Backup boundary','fine',false), documents:Array.from({length:count},(_,i)=>({id:`doc-${i}`,name:`file-${i}.docx`,type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',size:1,status:'attached' as const,storageKey:`key-${i}`}))});
it('shares Office limits and retains historical non-Office metadata compatibility', ()=>{
  for(const ext of ['docx','DOCX','xlsx','pptx']) {
    const p=project(); p.documents[0].name=`large.${ext}`;
    for(const size of [100000000,100000001,256*1024*1024]) {
      p.documents[0].size=size;
      expect(validateImportedProject(createProjectExport(p)).documents[0].size).toBe(size);
    }
    p.documents[0].size=256*1024*1024+1;
    expect(()=>validateImportedProject(createProjectExport(p))).toThrow();
  }
  expect(localFileLimit('file.pdf')).toBe(50*1024*1024);
  expect(portableDocumentSizeLimit('file.pdf')).toBe(100000000);
  const p=project();p.documents[0].name='file.pdf';p.documents[0].size=100000001;
  expect(()=>validateImportedProject(createProjectExport(p))).toThrow();
});
it('round trips actual Office bytes above the old 100 MB metadata ceiling', async()=>{
  const p=project(); const original=new Blob([new Uint8Array(100000001)]);p.documents[0].size=original.size;
  vi.mocked(readLocalFile).mockResolvedValue(original);
  const bundle=await createProjectBundle(p);
  const result=await importProjectBundle(new File([bundle.bytes],'large.zip'));
  expect(result.project.documents[0].size).toBe(original.size);
  expect(vi.mocked(saveLocalFile).mock.calls[0][0].size).toBe(original.size);
  expect(result.project.autoRunPaused).toBe(true);
  expect(result.missing).toEqual([]);
},30000);
it('round trips the exact 2000-entry boundary including both manifests',async()=>{
  const p=project(PROJECT_BUNDLE_ORIGINAL_LIMIT);
  const bundle=await createProjectBundle(p);
  expect(Object.keys(unzipSync(bundle.bytes))).toHaveLength(2000);
  const result=await importProjectBundle(new File([bundle.bytes],'max-count.zip'));
  expect(result.project.documents).toHaveLength(1998);expect(saveLocalFile).toHaveBeenCalledTimes(1998);
},30000);
it('refuses to export an unrestorable 1999-original bundle',async()=>{
  expect(await createProjectBundle(project(1999)).then(()=>'',error=>error.message)).toContain('1998');
  expect(saveLocalFile).not.toHaveBeenCalled();
},30000);
it('counts originals across groups, not just each individual document list',async()=>{
  const p={...project(1000),brandDocuments:project(999).documents};
  await expect(createProjectBundle(p)).rejects.toThrow('1998');
},30000);
it('missing originals do not consume ZIP entry quota',async()=>{
  vi.mocked(readLocalFile).mockResolvedValue(null);
  const bundle=await createProjectBundle(project(1999));
  expect(bundle.originals).toBe(0);expect(bundle.missing).toHaveLength(1999);
  const result=await importProjectBundle(new File([bundle.bytes],'missing.zip'));
  expect(result.missing).toHaveLength(1999);expect(saveLocalFile).not.toHaveBeenCalled();
},30000);
it('rejects over-count and traversal archives before writes',async()=>{
  const bundle=await createProjectBundle(project());
  for(const attack of ['over-count','traversal']) {
    const entries=unzipSync(bundle.bytes);
    if(attack==='over-count') for(let i=1;i<1999;i++) entries[`originals/${i}.bin`]=strToU8('x');
    else entries['../outside.bin']=strToU8('x');
    await expect(importProjectBundle(new File([zipSync(entries) as Uint8Array<ArrayBuffer>],'invalid.zip'))).rejects.toThrow();
    expect(saveLocalFile).not.toHaveBeenCalled();
  }
},30000);
it('rejects malicious Office sizes before writes despite valid attachment hashes',async()=>{
  const bundle=await createProjectBundle(project());const entries=unzipSync(bundle.bytes);
  const p=JSON.parse(strFromU8(entries['project.json']));p.project.documents[0].size=256*1024*1024+1;
  entries['project.json']=strToU8(JSON.stringify(p));
  await expect(importProjectBundle(new File([zipSync(entries) as Uint8Array<ArrayBuffer>],'invalid-size.zip'))).rejects.toThrow();
  expect(saveLocalFile).not.toHaveBeenCalled();
});
