const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/model-setup-smoke');
app.setPath('userData', path.join(output, 'profile'));
app.disableHardwareAcceleration();
let win, server;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = async code => {try {return await win.webContents.executeJavaScript(code)} catch(error){console.error('UI check failed:',code);throw error}};
async function waitFor(code) {
  for(let i=0;i<150;i++) { if(await evaluate(code)) return; await delay(100); }
  throw Error('Timed out: '+code);
}
async function fill(label,value) {
  await evaluate(`{const input=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));}`);
  await delay(40);
}
const timer=setTimeout(()=>app.exit(1),90000);
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  const {createServer}=await import('vite');
  server=await createServer({root,server:{host:'127.0.0.1',port:5208,strictPort:true}}); await server.listen();
  win=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  await win.loadURL('http://127.0.0.1:5208/?qa=model-setup');
  await waitFor('document.querySelectorAll("button").length>10');
  await evaluate(`(async()=>{const{initialState}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState();s.models=[];s.projects=[];s.view='settings';await saveWorkspace(s)})()`);
  await win.reload();
  await waitFor(`!!document.querySelector('[aria-label="图像模型"] .settings-action')`);
  await evaluate(`document.querySelector('[aria-label="图像模型"] .settings-action').click()`);
  await waitFor(`!!document.querySelector('.api-setup')`);
  await fill('接口地址','https://api.xunkecloud.cn');
  await fill('API Key','mock-key-for-isolated-ui-test');
  await fill('模型 ID','nano-banana-2.1');
  await fill('昵称','小九');
  assert.equal(await evaluate(`document.querySelectorAll('.api-setup select, .api-setup input[type="checkbox"]').length`),0);
  assert.equal(await evaluate(`document.querySelector('.api-advanced').open`),false);
  assert.equal(await evaluate(`document.querySelector('.api-setup').innerText.includes('请求等待')`),false);
  await fs.writeFile(path.join(output,'desktop.png'),(await win.webContents.capturePage()).toPNG());
  await evaluate(`{window.__modelCalls=[];const original=window.fetch;window.fetch=async (url,options)=>{if(url==='/api/studio/model'){const body=JSON.parse(options.body);window.__modelCalls.push(body);return new Response(JSON.stringify({data:{ok:true,connectionOnly:true,modelAvailable:true,httpStatus:200,elapsedMs:12,checkedAt:new Date().toISOString()}}),{status:200,headers:{'Content-Type':'application/json'}})}return original(url,options)};void 0}`);
  await evaluate(`[...document.querySelectorAll('.model-connection button')].find(b=>b.textContent==='测试连接').click()`);
  await waitFor(`document.querySelector('.model-test-result')?.textContent.includes('尚未验证')`);
  assert.deepEqual(await evaluate(`window.__modelCalls.map(c=>c.action)`),['connection']);
  assert.equal(await evaluate(`window.__modelCalls[0].config.modelId`),'nano-banana-2.1');
  await evaluate(`document.querySelector('.settings-modal form').requestSubmit()`);
  await waitFor(`!document.querySelector('.settings-modal')`);
  await delay(700);
  const saved=await evaluate(`(async()=>{const{loadWorkspace}=await import('/src/storage.ts');const s=await loadWorkspace();return s.models[0]})()`);
  assert.equal(saved.name,'小九');assert.equal(saved.modelId,'nano-banana-2.1');assert.equal(saved.connectionMode,'auto');assert.equal(saved.protocol,'openai');assert(saved.capabilities.includes('edit'));
  await win.reload();
  await waitFor(`document.querySelector('.settings-model-card')?.textContent.includes('小九')`);
  await evaluate(`document.querySelector('[aria-label="编辑 小九"]').click()`);
  await waitFor(`!!document.querySelector('.api-setup')`);
  assert.equal(await evaluate(`document.querySelector('[aria-label="模型 ID"]').value`),'nano-banana-2.1');
  win.setSize(720,900);await delay(200);
  assert(await evaluate(`{const r=document.querySelector('.settings-modal').getBoundingClientRect();r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}`));
  await fs.writeFile(path.join(output,'narrow.png'),(await win.webContents.capturePage()).toPNG());
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:true,checks:['essential fields and optional nickname','advanced paths collapsed; removed manual protocol and capabilities','connection uses only connection action; no image request','exact model ID and automatic profile persist','desktop and narrow modal fit']},null,2));
  console.log('Model setup UI verified');await server.close();clearTimeout(timer);app.exit(0);
}).catch(async error=>{console.error(error);await fs.writeFile(path.join(output,'error.txt'),String(error)).catch(()=>{});await server?.close();clearTimeout(timer);app.exit(1);});


