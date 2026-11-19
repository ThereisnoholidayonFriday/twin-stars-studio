import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
it('wires the core uploader to durable enqueue and guarded recovery rather than parse-before-registration',()=>{
 const source=readFileSync('src/components/Workbench.tsx','utf8');
 const upload=source.slice(source.indexOf('  async function upload('),source.indexOf('  async function copyMessage('));
 expect(upload).toContain('enqueueLocalDocuments');expect(upload).toContain('resumeProjectUploads');expect(upload).not.toContain('importLocalDocuments');expect(upload).toContain('uploadStarting.current = true');expect(upload).toContain('uploadStarting.current = false');
 const recovery=source.slice(source.indexOf('  async function resumeProjectUploads('),source.indexOf('  async function acceptDocuments('));
 expect(recovery).toContain('commitWorkspaceChange');expect(recovery).toContain('registerProjectUpload');expect(recovery).toContain('finishProjectUpload');expect(recovery).toContain('uploadedImageId');
 expect(recovery).toContain('await resumeProjectUploads()');
 expect(source).toContain('恢复这些未完成上传');expect(source).toContain('如之前主动移除，请勿恢复');
});
