// Run with: node node_modules/electron/cli.js scripts/canvas-history-smoke.cjs
// Uses synthetic data and port 5243; run these canvas audit scripts sequentially.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache/canvas-session-audit");
app.setPath("userData", path.join(output, "history-profile-" + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const evaluate = (c) => win.webContents.executeJavaScript(c),
  delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(c) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(c)) return;
    await delay(100);
  }
  throw new Error(c);
}
const timer = setTimeout(() => app.exit(1), 90000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(
      path.join(output, "history.html"),
      '<html><div id="root"></div><script type="module" src="./history.tsx"></script></html>',
    );
    await fs.writeFile(
      path.join(output, "history.tsx"),
      `import React,{useState}from'react';import{createRoot}from'react-dom/client';import ProjectConversations from'/src/components/ProjectConversations.tsx';import{makeProject}from'/src/data.ts';import'/src/styles.css';const p=makeProject('历史验收','fine');p.rootConversationState={purgedAt:'2026-11-06T00:00:00Z'};p.conversations=[{id:'archive',name:'已归档子对话',archivedAt:'2026-11-06T00:00:00Z',messages:[{id:'m',role:'user',text:'保留的对话正文',time:'now'}]}];p.canvases=[{id:'purged',name:'已彻底删除画布',purgedAt:'2026-11-06T00:00:00Z',nodes:[],edges:[]},{id:'trash',name:'回收站画布',deletedAt:'2026-11-06T00:00:00Z',nodes:[],edges:[],canvasChat:[{id:'c',role:'user',content:'回收站正文',time:'now'}]}];function Fixture(){const[project,setProject]=useState(p);window.qaSet=setProject;window.qaInitial=p;return <ProjectConversations project={project}/>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
    );
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      cacheDir: path.join(output, "vite-history-cache"),
      server: {
        host: "127.0.0.1",
        port: 5243,
        strictPort: true,
        hmr: false,
        watch: null,
      },
    });
    await server.listen();
    win = new BrowserWindow({
      show: false,
      width: 1100,
      height: 800,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
      },
    });
    await win.loadURL(
      "http://127.0.0.1:5243/build-cache/canvas-session-audit/history.html",
    );
    await waitFor(`!!document.querySelector('button')`);
    await evaluate(`document.querySelector('button').click()`);
    await waitFor(`!!document.querySelector('select')`);
    assert.deepEqual(
      await evaluate(
        `Array.from(document.querySelector('select').options).map(o=>o.textContent)`,
      ),
      ["已归档子对话 · Chat（已归档）", "回收站画布 · Canvas（回收站）"],
    );
    assert(
      await evaluate(`document.body.textContent.includes('保留的对话正文')`),
    );
    await evaluate(`window.qaSet({...window.qaInitial,conversations:[]})`);
    await waitFor(`document.querySelector('select').value==='trash'`);
    assert(await evaluate(`document.body.textContent.includes('回收站正文')`));
    await evaluate(
      `window.qaSet({...window.qaInitial,conversations:[],canvases:[]})`,
    );
    await waitFor(`document.querySelector('select').disabled`);
    const report = {
      ok: true,
      checks: [
        "purged default and canvas absent",
        "archived/deleted labels",
        "invalid selection falls back to retained history",
        "empty history disables selector",
      ],
    };
    await fs.writeFile(
      path.join(output, "history-report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
    clearTimeout(timer);
    win.destroy();
    app.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await fs.writeFile(
      path.join(output, "history-report.json"),
      JSON.stringify({ ok: false, error: String(error) }),
    );
    clearTimeout(timer);
    win?.destroy();
    app.exit(1);
  });
