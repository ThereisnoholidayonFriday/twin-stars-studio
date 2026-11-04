const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/workbench-cleanup-smoke');
app.setPath('userData', path.join(output, 'profile'));
app.disableHardwareAcceleration();
let win, server;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = async code => {
  try { return await win.webContents.executeJavaScript(code); }
  catch(error) { console.error('Failed UI check:', code); throw error; }
};
async function waitFor(code) {
  for(let i=0;i<150;i++) { if(await evaluate(code)) return; await delay(100); }
  throw Error('Timed out: '+code);
}
async function rename(name) {
  await waitFor("!!document.querySelector('.project-rename-dialog[open] input')");
  await evaluate(`{const input=document.querySelector('.project-rename-dialog input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(name)});input.dispatchEvent(new Event('input',{bubbles:true}));}`);
  await delay(30);
  await evaluate("document.querySelector('.project-rename-dialog form').requestSubmit()");
  await waitFor("!document.querySelector('.project-rename-dialog')");
}
const timer=setTimeout(()=>app.exit(1),90000);
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  const {createServer}=await import('vite');
  server=await createServer({root,server:{host:'127.0.0.1',port:5207,strictPort:true}}); await server.listen();
  win=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  win.webContents.on('console-message', (_event, level, message) => { if(level >= 2) console.error(message); });
  await win.loadURL('http://127.0.0.1:5207/?qa=workbench-cleanup');
  await waitFor('document.querySelectorAll("button").length>10');
  await evaluate(`(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('未命名套图设计项目','set'),c=makeProject('待命名画布','set');p.id='rename-workbench';p.mode='workbench';p.autoRunPaused=true;p.messages=[{id:'visible',role:'user',text:'保留已有对话内容',time:'17:00'},{id:'deleted',role:'user',text:'待恢复的历史消息',time:'16:00',deletedAt:new Date().toISOString()}];p.tasks=[];p.assets=[];p.documents=[];p.maxWorkflow={inputKey:'old',status:'failed',enabled:false,label:'流程已停在当前阶段',error:'不应出现在对话顶部的长错误说明'.repeat(50),jobs:[],items:[]};c.id='rename-canvas';c.mode='canvas';c.autoRunPaused=true;s.projects=[p,c];s.models=[];s.personas=[];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.lastProjectByMode={workbench:p.id,canvas:c.id};await saveWorkspace(s)})()`);
  await win.reload();
  await waitFor("!!document.querySelector('[aria-label=\"重命名当前项目\"]')");
  await waitFor("!!document.querySelector('.wb-chat > .management-actions')");
  assert.equal(await evaluate("!!document.querySelector('.wb-chat > .max-flow')"),false);
  assert.equal(await evaluate("document.querySelector('.wb-chat').innerText.includes('不应出现在对话顶部')"),false);
  assert.equal(await evaluate("document.querySelector('.wb-composer').innerText.includes('联网可用')"),false);
  assert.equal(await evaluate("document.querySelector('.wb-chat > .management-actions').innerText.includes('已删除消息')"),false);
  await evaluate("document.querySelector('[aria-label=\"重命名当前项目\"]').click()");
  await rename('春日产品设计');
  await waitFor("document.querySelector('.wb-chat-topic').innerText==='春日产品设计' && document.querySelector('.recent-project-row.selected .recent-nav').innerText==='春日产品设计'");
  await evaluate("document.querySelector('.recent-project-row.selected .project-rename-shortcut').click()");
  await waitFor("!!document.querySelector('.project-rename-dialog[open]')");
  assert.equal(await evaluate("document.querySelector('.project-rename-dialog input').value"),'春日产品设计');
  await evaluate("document.querySelector('.project-rename-dialog').dispatchEvent(new Event('cancel',{cancelable:true}))");
  await waitFor("!document.querySelector('.project-rename-dialog')");
  await evaluate("document.querySelector('.recent-project-row.selected .project-rename-shortcut').click()");
  await rename('灯珠产品 · 春日设计');
  await evaluate("[...document.querySelectorAll('.wb-project-actions button')].find(b=>b.textContent.trim()==='资料').click()");
  await waitFor("!!document.querySelector('.wb-restore-messages')");
  await evaluate("document.querySelector('.wb-restore-messages').click()");
  await waitFor("document.querySelector('.wb-chat-messages').innerText.includes('待恢复的历史消息')");
  await evaluate("document.querySelector('[aria-label=\"恢复消息\"]').click()");
  await waitFor("!document.querySelector('[data-message-id=\"deleted\"]')");
  await evaluate("[...document.querySelectorAll('.wb-chat > .management-actions button')].find(b=>b.textContent.trim()==='返回对话').click()");
  await waitFor("document.querySelector('.wb-chat-messages').innerText.includes('待恢复的历史消息')");
  await delay(700);
  await win.reload();
  await waitFor("document.querySelector('.project-title-rename')?.innerText==='灯珠产品 · 春日设计'");
  await waitFor("!!document.querySelector('.wb-chat-messages')");
  assert(await evaluate("document.querySelector('.wb-chat-messages').innerText.includes('待恢复的历史消息')"));
  await fs.writeFile(path.join(output,'desktop.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(900,900); await delay(250);
  assert(await evaluate("document.documentElement.scrollWidth<=window.innerWidth"));
  assert(await evaluate("{const a=document.querySelector('.mode-switch').getBoundingClientRect(),b=document.querySelector('.topbar-right').getBoundingClientRect();a.right<=b.left}"));
  await fs.writeFile(path.join(output,'narrow.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(1440,1000);
  await evaluate("[...document.querySelectorAll('.mode-switch button')].find(b=>b.textContent.trim()==='无限画布').click()");
  await waitFor("document.querySelector('.project-title-rename')?.innerText==='待命名画布'");
  await evaluate("document.querySelector('.recent-project-row.selected .project-rename-shortcut').click()");
  await rename('灯珠设计画布');
  await waitFor("document.querySelector('.project-title-rename')?.innerText==='灯珠设计画布'");
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:true,checks:['top and sidebar rename, immediate synchronized names','cancel preserves name','reload persists rename and restored message','canvas shares rename entry','removed banner, deleted counter and web availability badge','desktop and narrow layout verified']},null,2));
  console.log('Workbench cleanup verified'); await server.close();clearTimeout(timer);app.exit(0);
}).catch(async error=>{console.error(error);await fs.writeFile(path.join(output,'error.txt'),String(error)).catch(()=>{});await server?.close();clearTimeout(timer);app.exit(1);});
