const {app,BrowserWindow}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
app.setPath('userData',path.join(root,'build-cache','apple-redesign-baseline-profile'));
app.disableHardwareAcceleration();
let server;
app.whenReady().then(async()=>{
  const {createServer}=await import('vite');
  server=await createServer({root,server:{host:'127.0.0.1',port:5197,strictPort:true}});
  await server.listen();
  const win=new BrowserWindow({width:1440,height:960,show:false,webPreferences:{offscreen:true,backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});
  await win.loadURL('http://127.0.0.1:5197');
  await win.webContents.executeJavaScript(`(async()=>{
    const {initialState,makeProject}=await import('/src/data.ts');
    const {saveWorkspace}=await import('/src/storage.ts');
    const s=initialState(),p=makeProject('秋日家居 · 产品视觉','set',true);
    p.id='design-baseline';p.mode='workbench';p.autoRunPaused=true;p.tasks=[];
    p.messages=[{id:'u1',role:'user',text:'为这把休闲椅制作一组秋日家居主图。保留产品原有结构，先确认视觉方向。',time:'10:30'}, {id:'a1',role:'assistant',text:'产品资料已整理。建议采用自然光与浅色背景，突出柔软材质和安静的居家氛围。你可以继续补充品牌规范，或选择一张场景参考。',delivery:'complete',time:'10:31'}];
    s.projects=[p];s.activeMode='workbench';s.activeProjectId=p.id;s.view='workbench';s.models=[];
    await saveWorkspace(s);
  })()`);
  await win.reload();
  await new Promise(r=>setTimeout(r,2200));
  await fs.writeFile(path.join(__dirname,'baseline-current.png'),(await win.webContents.capturePage()).toPNG());
  console.log('Captured current UI with isolated demo data.');
  await server.close();win.destroy();app.quit();
}).catch(async e=>{console.error(e);if(server)await server.close();app.exit(1);});
