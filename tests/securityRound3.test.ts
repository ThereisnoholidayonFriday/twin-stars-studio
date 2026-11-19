import { it, expect } from 'vitest';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import path from 'node:path';
import { isAppUrl } from '../desktop/protocol.mjs';
import { describeModelRequest, providerErrorDetail } from '../server/modelDiagnostics.mjs';
import { makeProject } from '../src/data';
import { createProjectExport } from '../src/utils';
import { setModelKey } from '../src/modelApi';
const secret='SYNTHETIC_ONLY_key_829194';
const input={token:secret,config:{id:'audit',baseUrl:'https://example.invalid/v1',modelId:'audit',protocol:'openai'}};
it('extracts and executes every privileged IPC guard against foreign senders/frames/URLs',async()=>{
 const source=await fs.readFile('desktop/main.cjs','utf8');
 const guards=[...source.matchAll(/if\s*\(\s*(event.sender !== mainWindow.webContents\s*\|\|\s*event.senderFrame !== mainWindow.webContents.mainFrame\s*\|\|\s*!isAppUrl\(event.senderFrame.url\))/g)];
 expect(guards.length).toBeGreaterThanOrEqual(9);
 for(const match of guards){const blocked=new Function('event','mainWindow','isAppUrl',`return ${match[1]}`);const frame={url:'twin-stars://studio/'};const window={webContents:{mainFrame:frame}};
 expect(blocked({sender:window.webContents,senderFrame:frame},window,isAppUrl)).toBe(false);
 for(const event of [{sender:{},senderFrame:frame},{sender:window.webContents,senderFrame:{url:frame.url}},{sender:window.webContents,senderFrame:null}]) expect(blocked(event,window,isAppUrl)).toBe(true);
 for(const url of ['https://example.invalid/','twin-stars://studio.evil/','twin-stars://user@studio/','file:///tmp/index.html']){frame.url=url;expect(blocked({sender:window.webContents,senderFrame:frame},window,isAppUrl)).toBe(true);}
 }
});
it('failed grant retries remain failures until persisted',async()=>{
 let writes=0;const source=await fs.readFile('desktop/folder-reader.cjs','utf8');const native=createRequire(path.resolve('desktop/folder-reader.cjs'));const module={exports:{}};
 const io={realpath:async x=>x,stat:async()=>({isDirectory:()=>true}),readFile:async()=>{throw Object.assign(Error(),{code:'ENOENT'})},mkdir:async()=>{},writeFile:async()=>{writes++;throw Error('synthetic disk failure')}};
 const require=id=>id==='node:fs/promises'?io:id==='./document-reader.cjs'?{createDocumentReader:()=>({close:async()=>{}})}:id==='./semantic-index.cjs'?{createSemanticIndex:()=>({close:async()=>{}})}:native(id);
 vm.runInNewContext(source,{require,module,console,setImmediate,setTimeout,clearTimeout,setInterval,clearInterval});
 const reader=module.exports.createFolderReader('E:\\synthetic-profile');
 await expect(reader.grant('E:\\synthetic-source','scope')).rejects.toThrow('synthetic disk failure');
 await expect(reader.grant('E:\\synthetic-source','scope')).rejects.toThrow('synthetic disk failure');expect(writes).toBe(2);await reader.close();
});
it('normal model key cache does not travel in project JSON',()=>{
 setModelKey(input.config,secret);const data=JSON.stringify(createProjectExport(makeProject('audit','audit',false)));expect(data).not.toContain(secret);
});
it('upstream request and error diagnostics redact synthetic credentials and prompts',()=>{
 const request={url:'https://example.invalid/v1/images?key='+secret,options:{body:JSON.stringify({model:'audit',prompt:'PRIVATE_PROMPT_AUDIT'})}};
 const result=describeModelRequest(input,request);expect(result.requestDetails).not.toContain(secret);expect(result.requestDetails).not.toContain('PRIVATE_PROMPT_AUDIT');
 const detail=providerErrorDetail({error:{message:`Echo ${secret} PRIVATE_PROMPT_AUDIT`}},new Response('',{status:401}),{...input,prompt:'PRIVATE_PROMPT_AUDIT'});expect(detail).not.toContain(secret);expect(detail).not.toContain('PRIVATE_PROMPT_AUDIT');
});
it('normal diagnostic log path omits synthetic credentials, but the sink has no independent scrubber',async()=>{
 const source=await fs.readFile('desktop/model-call-log.cjs','utf8');let saved='';const module={exports:{}};
 const io={stat:async()=>{throw Error('absent')},mkdir:async()=>{},writeFile:async(_file,text)=>{saved=text},rename:async()=>{}};
 vm.runInNewContext(source,{module,require:id=>id==='node:fs/promises'?io:createRequire(import.meta.url)(id)});
 const record=module.exports.createModelCallLog('E:\\synthetic-profile');
 const request=describeModelRequest(input,{url:'https://example.invalid/v1',options:{body:JSON.stringify({model:'audit',prompt:secret})}});
 await record({...request,providerDetail:providerErrorDetail({error:{message:secret}},new Response('',{status:401}),input)});expect(saved).not.toContain(secret);
 await record({requestDetails:'synthetic',providerDetail:secret});expect(saved).toContain(secret);
});
it('failed revoke preserves old authorization consistently until retry',async()=>{
 const source=await fs.readFile('desktop/folder-reader.cjs','utf8');const native=createRequire(path.resolve('desktop/folder-reader.cjs'));let persisted=JSON.stringify([{id:'grant',name:'source',path:'E:\\synthetic-source',scope:'scope'}]);
 const create=()=>{const module={exports:{}};const io={realpath:async x=>x,stat:async()=>({isDirectory:()=>true}),readFile:async()=>persisted,mkdir:async()=>{},writeFile:async()=>{throw Error('synthetic disk failure')}};const require=id=>id==='node:fs/promises'?io:id==='./document-reader.cjs'?{createDocumentReader:()=>({close:async()=>{}})}:id==='./semantic-index.cjs'?{createSemanticIndex:()=>({close:async()=>{}})}:native(id);vm.runInNewContext(source,{require,module,console,setImmediate,setTimeout,clearTimeout,setInterval,clearInterval});return module.exports.createFolderReader('E:\\synthetic-profile')};
 const reader=create();await expect(reader.manage('grant',{action:'revoke',scope:'scope'})).rejects.toThrow('synthetic disk failure');expect(await reader.resolve('grant','','scope')).toBeTruthy();const restarted=create();expect(await restarted.resolve('grant','','scope')).toBeTruthy();await reader.close();await restarted.close();
});
