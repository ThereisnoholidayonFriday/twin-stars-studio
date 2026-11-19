const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const { createFolderService } = require("../desktop/folder-service.cjs");
const { createGlmOcr, configureOcr } = require('../desktop/glm-ocr.cjs');
// Offline UI coverage; scripts/configure-glm-ocr.cjs --verify covers live OCR separately.
configureOcr(createGlmOcr({ getKey: () => 'offline-ui-fixture', fetch: async () => new Response(JSON.stringify({ md_results: '产品规格：包装尺寸 42 cm\nProduct width 42 cm' })) }));
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "document-resources-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let win, server, reader;
const checks = [],
  errors = [];
let choices = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = (code) => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 180; i++) {
    if (await evaluate(code)) return;
    await delay(100);
  }
  throw Error("Timed out: " + code);
}
async function click(selector) {
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(100);
}
async function button(text, scope = "document") {
  const expr = `Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
  await waitFor(`!!(${expr})`);
  await evaluate(`(${expr}).click()`);
  await delay(120);
}
async function fill(selector, value) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await delay(80);
}
async function state() {
  await evaluate(
    "new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))",
  );
  return evaluate("import('/src/storage.ts').then(m=>m.loadWorkspace())");
}
async function screenshot(name) {
  win.webContents.invalidate();
  await delay(150);
  await fs.writeFile(
    path.join(output, name + ".png"),
    (await win.webContents.capturePage()).toPNG(),
  );
}
async function mock() {
  await evaluate(
    `window.__calls=[];const actual=window.fetch.bind(window);window.fetch=async(...args)=>{if(String(args[0]).includes('/api/studio/model')){const body=JSON.parse(args[1].body);window.__calls.push(body);const isRead=body.messages.some(m=>m.content.includes('工具返回')&&m.content.includes('42 × 18'));const action=isRead?{answer:'资料要求包装尺寸 42 × 18 cm。来源：规格.txt',note:'包装尺寸 42 × 18 cm，保留产品结构。',updates:[]}:{tool:'search_content',folderId:window.__folderId,query:'包装尺寸'};return new Response(JSON.stringify({data:{ok:true,text:JSON.stringify(action),elapsedMs:1,checkedAt:new Date().toISOString()}}));}return actual(...args)};true`,
  );
}
const timeout = setTimeout(() => app.exit(1), 200000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const product = path.join(output, "产品资料"),
      brand = path.join(output, "品牌规范");
    await fs.mkdir(product, { recursive: true });
    await fs.mkdir(brand, { recursive: true });
    await fs.writeFile(
      path.join(product, "规格.txt"),
      "包装尺寸 42 × 18 cm。保留产品结构。",
    );
    await fs.writeFile(path.join(brand, "品牌.md"), "品牌用色为系统蓝色。");
    await fs.writeFile(
      path.join(product, "售后.txt"),
      "本产品一年内出现质量故障，厂家提供免费维修服务。",
    );
    await fs.writeFile(
      path.join(product, "document.pdf"),
      require("../desktop/document-fixture.cjs").pdfFixture({ scan: true }),
    );
    const { zipSync, strToU8 } = require("fflate"),
      sharp = require("sharp");
    const picture = await sharp({
      create: { width: 800, height: 500, channels: 3, background: "#c8dafa" },
    })
      .png()
      .toBuffer();
    await fs.writeFile(
      path.join(product, "embedded.docx"),
      zipSync({
        "word/document.xml": strToU8(
          '<w:document><w:p><w:r><w:t>内嵌图片测试</w:t><a:blip r:embed="r1"/></w:r></w:p></w:document>',
        ),
        "word/_rels/document.xml.rels": strToU8(
          '<Relationships><Relationship Id="r1" Target="media/image1.png"/></Relationships>',
        ),
        "word/media/image1.png": picture,
        "word/media/image2.png": picture,
      }),
    );
    choices = [product, brand];
    reader = createFolderService(path.join(output, "grants"));
    ipcMain.handle("qa:choose", async (_e, scope) => ({
      ok: true,
      folder: await reader.grant(choices.shift(), scope),
    }));
    ipcMain.handle("qa:tool", async (_e, id, input, scope) => {
      try {
        return { ok: true, ...(await reader.tool(id, input, scope)) };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    });
    ipcMain.handle("qa:manage", async (_e, id, input) => {
      try {
        return { ok: true, ...(await reader.manage(id, input)) };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    });
    const preload = path.join(output, "preload.cjs");
    await fs.writeFile(
      preload,
      `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{updates:{getState:async()=>({status:'idle',version:'test',autoCheck:false,progress:0,availableVersion:'',releaseNotes:'',lastChecked:'',error:''}),onState:()=>()=>{}},folder:{choose:(_path,scope)=>ipcRenderer.invoke('qa:choose',scope),tool:(id,input,scope)=>ipcRenderer.invoke('qa:tool',id,input,scope),manage:(id,input)=>ipcRenderer.invoke('qa:manage',id,input)}});`,
    );
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5207, strictPort: true },
    });
    await server.listen();
    win = new BrowserWindow({
      width: 1340,
      height: 940,
      show: false,
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
        backgroundThrottling: false,
      },
    });
    win.webContents.on("console-message", (e) => {
      if (e.level === "error" && !e.message.startsWith("ResizeObserver loop"))
        errors.push(e.message);
    });
    const url = "http://127.0.0.1:5207/?qa=project-resources";
    await win.loadURL(url);
    await waitFor("document.querySelectorAll('button').length>10");
    await evaluate(
      `(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('资料库验收','quick');p.id='resources';p.mode='workbench';p.autoRunPaused=true;p.participantModelIds=['text'];p.messages=[];p.nodes=[];p.assets=[];s.projects=[p];s.models=[{id:'text',name:'资料助理',provider:'test',protocol:'openai',baseUrl:'https://example.invalid/v1',modelId:'text',category:'reasoning',capabilities:['text','vision'],status:'unverified',concurrency:1}];s.personas=[];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;await saveWorkspace(s);})()`,
    );
    await win.loadURL(url);
    await waitFor("!!document.querySelector('.project-resources-button')");
    await click(".project-resources-button");
    await button("关联文件夹");
    await waitFor("document.querySelectorAll('.resource-folder').length===1");
    await button("关联文件夹");
    await waitFor("document.querySelectorAll('.resource-folder').length===2");
    await fill('[aria-label="搜索项目资料正文"]', "包装尺寸");
    await button("搜索");
    await waitFor(
      "document.querySelector('.resource-results')?.textContent.includes('42 × 18')",
    );
    await screenshot("library-search");
    await click(".resource-results>button");
    await waitFor(
      "document.querySelector('.resource-preview pre')?.textContent.includes('42 × 18')",
    );
    await click('[aria-label="关闭资料预览"]');
    await button("暂停同步", "document.querySelector('.resource-folder')");
    await waitFor(
      "document.querySelector('.resource-folder')?.textContent.includes('已暂停自动同步')",
    );
    await button("恢复同步", "document.querySelector('.resource-folder')");
    checks.push("多目录关联、正文检索、来源预览、暂停与恢复同步");
    await waitFor(
      "document.querySelector('.resource-folder')?.textContent.includes('语义索引 · 已就绪')",
    );
    await fill('[aria-label="搜索项目资料正文"]', "坏了修理要钱吗");
    await button("搜索");
    await waitFor(
      "document.querySelector('.resource-results>button')?.textContent.includes('售后.txt')",
    );
    await screenshot("semantic-search");
    checks.push("真实本机语义模型检索中文改述，首条命中售后说明");
    await fill('[aria-label="搜索项目资料正文"]', "document.pdf");
    await button("搜索");
    await waitFor(
      "document.querySelector('.resource-results')?.textContent.includes('document.pdf')",
    );
    await click(".resource-results > button");
    await waitFor(
      "document.querySelector('.resource-preview pre')?.textContent.includes('specification')",
    );
    await button("下一页", "document.querySelector('.resource-preview')");
    await waitFor(
      "document.querySelector('.resource-preview pre')?.textContent.includes('42')",
    );
    assert(
      (
        await evaluate(
          "document.querySelector('.resource-preview .resource-location').textContent",
        )
      ).includes("OCR"),
    );
    await screenshot("pdf-ocr");
    await button("查看原页", "document.querySelector('.resource-preview')");
    await waitFor("!!document.querySelector('.resource-original')?.complete");
    await screenshot("pdf-original");
    await button("读取文字", "document.querySelector('.resource-preview')");
    await waitFor(
      "document.querySelector('.resource-preview .resource-location')?.textContent.includes('已缓存')",
    );
    await click('[aria-label="关闭资料预览"]');
    await fill('[aria-label="搜索项目资料正文"]', "embedded.docx");
    await button("搜索");
    await waitFor(
      "document.querySelector('.resource-results')?.textContent.includes('embedded.docx')",
    );
    await click(".resource-results > button");
    await waitFor(
      "document.querySelectorAll('.resource-image-grid img').length===2",
    );
    await screenshot("embedded-gallery");
    win.setSize(640, 740);
    await delay(200);
    await screenshot("reader-narrow");
    assert(
      await evaluate(
        "(()=>{const r=document.querySelector('.resource-preview').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()",
      ),
    );
    win.setSize(1340, 940);
    await click('[aria-label="关闭资料预览"]');
    checks.push(
      "真实 PDF 翻页、中英文扫描识别与缓存、原页预览、内嵌图片缩略图、窄窗口布局",
    );

    win.setSize(720, 740);
    await delay(150);
    await screenshot("library-narrow");
    assert(
      await evaluate(
        "(()=>{const r=document.querySelector('.resource-dialog').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;})()",
      ),
    );
    win.setSize(1340, 940);
    await click('[aria-label="关闭项目资料"]');
    let p = (await state()).projects[0];
    const folderId = p.linkedFolders[0].id;
    await evaluate(`window.__folderId=${JSON.stringify(folderId)};true`);
    await mock();
    await fill(".wb-composer textarea", "根据项目资料核对包装尺寸");
    await click(".wb-send");
    await waitFor(
      "document.querySelector('.resource-sources')?.textContent.includes('规格.txt')",
    );
    checks.push("工作台真实读取本地文件并保存来源（模型回复为本地模拟）");
    await screenshot("workbench-sources");
    await click(".project-memory-button");
    await evaluate(
      "Array.from(document.querySelectorAll('.project-memory-dialog details')).find(d=>d.querySelector('summary')?.textContent==='资料阅读记录').open=true",
    );
    await waitFor(
      "document.querySelector('.project-memory-dialog')?.textContent.includes('来源有效')",
    );
    await screenshot("reading-notes");
    await click('[aria-label="关闭项目记忆"]');
    await state();
    await win.loadURL(url);
    await waitFor("!!document.querySelector('.project-memory-button')");
    await click(".project-memory-button");
    await evaluate(
      "Array.from(document.querySelectorAll('.project-memory-dialog details')).find(d=>d.querySelector('summary')?.textContent==='资料阅读记录').open=true",
    );
    await waitFor(
      "document.querySelector('.project-memory-dialog')?.textContent.includes('来源有效')",
    );
    assert(
      (await state()).projects[0].folderMemories.text.readingNotes.length > 0,
    );

    await button(
      "移除阅读笔记",
      "document.querySelector('.project-memory-dialog')",
    );
    await button("保存", "document.querySelector('.project-memory-dialog')");
    const memoryState = (await state()).projects[0].folderMemories;
    assert(
      Object.values(memoryState).every(
        (m) => m.readingNotes.length === 0 && m.messages.length === 0,
      ),
    );
    checks.push("逐条显示阅读笔记和有效来源，移除后清理旧对话缓存");
    await state();
    await evaluate(
      `(async()=>{const {loadWorkspace,saveWorkspace}=await import('/src/storage.ts');const s=await loadWorkspace();s.projects[0].mode='canvas';s.view='canvas';s.activeMode='canvas';s.lastProjectByMode={canvas:'resources'};await saveWorkspace(s);})()`,
    );
    await win.loadURL(url);
    await waitFor("!!document.querySelector('.project-resources-button')");
    await evaluate(`window.__folderId=${JSON.stringify(folderId)};true`);
    await mock();
    await button("画布对话");
    await waitFor("!!document.querySelector('[aria-label=\"画布对话内容\"]')");
    await fill('[aria-label="画布对话内容"]', "查项目资料，包装尺寸是多少");
    await button("发送", "document.querySelector('.canvas-assistant')");
    await waitFor(
      "document.querySelector('.canvas-assistant .resource-sources')?.textContent.includes('规格.txt')",
    );
    checks.push("画布无节点也能查资料，与工作台共用授权和来源");
    await screenshot("canvas-sources");
    await click(".project-resources-button");
    await button("解除关联", "document.querySelector('.resource-folder')");
    await waitFor("document.querySelectorAll('.resource-folder').length===1");
    await assert.rejects(
      reader.tool(
        folderId,
        { tool: "read_file", path: "规格.txt" },
        "resources",
      ),
    );
    await click('[aria-label="关闭项目资料"]');
    await state();
    await win.loadURL(url);
    await waitFor("!!document.querySelector('.project-resources-button')");
    assert.equal((await state()).projects[0].linkedFolders.length, 1);
    checks.push("解除关联后后台拒绝旧授权，重启后目录状态保留");
    assert.deepEqual(errors, []);
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify({ ok: true, checks, errors }, null, 2),
    );
    clearTimeout(timeout);
    await reader.close();
    await server.close();
    app.exit(0);
  })
  .catch(async (e) => {
    console.error(e);
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify({ ok: false, error: String(e), checks, errors }, null, 2),
    );
    if (win) await screenshot("failure").catch(() => {});
    clearTimeout(timeout);
    await reader?.close();
    await server?.close();
    app.exit(1);
  });
