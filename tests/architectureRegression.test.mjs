import { it, expect, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import sharp from 'sharp';
import { generationResolution } from '../desktop/generation-spec.cjs';
import { buildModelRequest } from '../server/modelBridge.mjs';
import { validateImageDimensions, MAX_PIXELS, readImageSource } from '../desktop/image-files.cjs';
import { createRendererRecovery } from '../desktop/renderer-recovery.cjs';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { createCallLedger, normalizedCost } from '../desktop/call-ledger.cjs';
import { createConnectorService } from '../desktop/connector-service.cjs';
import { modelFetch } from '../server/modelFetch.mjs';

it('uses the approved 4K contract in the native Gemini request', () => {
  const asset = { width: 4096, height: 4096 };
  const request = buildModelRequest({ token: 'offline-contract-token', config: { id: 'g', baseUrl: 'https://generativelanguage.googleapis.com', modelId: 'gemini-3-pro-image-preview', protocol: 'gemini' }, action: 'image', prompt: 'local contract', size: '4096x4096', imageResolution: generationResolution(asset) });
  expect(JSON.parse(request.options.body).generationConfig.imageConfig.imageSize).toBe('4K');
  expect(generationResolution({width:1024,height:1024})).toBe('1K');
  expect(generationResolution(asset,'lovart')).toBe('2K');
  expect(()=>generationResolution({width:NaN,height:100})).toThrow();
});
it('checks decode dimensions before allocating a full raster', async () => {
  const bytes = await sharp({create:{width:2,height:2,channels:4,background:'#f00'}}).png().toBuffer();
  expect(await validateImageDimensions(bytes)).toMatchObject({width:2,height:2});
  const bomb = Buffer.from(bytes); bomb.writeUInt32BE(MAX_PIXELS,16); bomb.writeUInt32BE(1024,20);
  await expect(validateImageDimensions(bomb)).rejects.toThrow();
  const bmp=Buffer.alloc(58);bmp.write('BM');bmp.writeUInt32LE(40,14);bmp.writeInt32LE(1,18);bmp.writeInt32LE(1,22);
  expect(await validateImageDimensions(bmp)).toMatchObject({width:1,height:1});
  bmp.writeInt32LE(MAX_PIXELS,18);bmp.writeInt32LE(1000,22);await expect(validateImageDimensions(bmp)).rejects.toThrow('解码尺寸');
});
it('stops a streamed oversized image without allocating a multi-GB buffer',async()=>{
  const cancel=vi.fn();let chunks=0;
  const response=new Response(new ReadableStream({pull(controller){chunks++;controller.enqueue(new Uint8Array(1024*1024));},cancel}));
  await expect(readImageSource('https://example.invalid/image',async()=>response)).rejects.toThrow('64 MB');
  expect(cancel).toHaveBeenCalledOnce();expect(chunks).toBeLessThan(68);
});
it('offers renderer reload once per crash and never silently reloads when declined',async()=>{
  const reload=vi.fn(),report=vi.fn();let answer;
  const ask=vi.fn(()=>new Promise(resolve=>{answer=resolve}));
  const recover=createRendererRecovery({ask,reload,report,alive:()=>true});
  const pending=recover({reason:'oom'});await recover({reason:'oom'});
  expect(ask).toHaveBeenCalledOnce();
  expect(ask.mock.calls[0][0]).toMatchObject({ defaultId: 1, cancelId: 1 });
  expect(ask.mock.calls[0][0].detail).toContain('单个进程的内存上限');
  answer({response:1});await pending;expect(reload).not.toHaveBeenCalled();
  const again=recover({reason:'crashed'});answer({response:0});await again;expect(reload).toHaveBeenCalledOnce();expect(report).not.toHaveBeenCalled();
});
it('aborts one model run, records unknown outcome and never resubmits it',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'architecture-ledger-'));
  try {
    const ledger=createCallLedger(directory);let entered;
    const ready=new Promise(resolve=>{entered=resolve});
    const forward=vi.fn(async(_request,_fetch,signal)=>{entered();return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))});
    const models=createStudioModels({list:async()=>[]},forward,ledger);
    const config={id:'model',modelId:'fake',baseUrl:'https://example.invalid'};
    const pending=models.call(config,'image',{},undefined,undefined,{runId:'run-one',callId:'call-one'}).catch(error=>error);
    await ready;expect(models.abortRun('other')).toBe(0);expect(models.abortRun('run-one')).toBe(1);
    expect((await pending).name).toBe('AbortError');
    const usage=await ledger.list('run-one');expect(usage.uncertain).toBe(1);expect(usage.missingCost).toBe(1);expect(usage.knownCosts).toEqual({});
    await expect(models.call(config,'image',{},undefined,undefined,{runId:'run-one',callId:'call-one'})).rejects.toThrow('不会重复提交');
    expect(forward).toHaveBeenCalledOnce();
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});
it('records provider-reported costs by currency without treating missing cost as zero',async()=>{
  expect(normalizedCost({amount:2,currency:'USD',source:'estimate'})).toBeNull();
  expect(normalizedCost({amount:-1,currency:'USD',source:'provider'})).toBeNull();
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'architecture-cost-'));
  try{const ledger=createCallLedger(directory);
    for(const [index,cost] of [{amount:0,currency:'USD',source:'provider'},{amount:2,currency:'CNY',source:'provider'},null].entries())
      await ledger.run({modelId:'fake'},'chat',{callId:'c'+index},async()=>({ok:true,cost}));
    const usage=await ledger.list();expect(usage.knownCosts).toEqual({USD:0,CNY:2});expect(usage.missingCost).toBe(1);expect(usage.cost).toBeNull();
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});
it('disconnects a hanging API POST and propagates explicit fetch cancellation without retries',async()=>{
  let requests=0,entered;const ready=new Promise(resolve=>{entered=resolve});
  const server=http.createServer(()=>{requests++;entered()});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const connector={id:'hang',type:'API',endpoint:`http://127.0.0.1:${server.address().port}`},service=createConnectorService();
  try{await service.connect({connector});const pending=service.execute({connector,tool:'POST',confirmed:true,arguments:{}}).catch(error=>error);
    await ready;await service.disconnect({id:'hang'});expect((await pending).message).toContain('未自动重试');expect(requests).toBe(1);
    const abort=new AbortController();abort.abort();await expect(modelFetch(connector.endpoint,{signal:abort.signal})).rejects.toThrow();expect(requests).toBe(1);
  }finally{await service.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
