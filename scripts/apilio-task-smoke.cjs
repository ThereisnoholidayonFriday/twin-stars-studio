const { app, BrowserWindow } = require("electron");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache/apilio-task-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let win, server;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = (code) => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(code)) return;
    await delay(100);
  }
  throw Error("Timed out: " + code);
}
const timer = setTimeout(() => app.exit(1), 90000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { forwardModel } = await import("../server/modelBridge.mjs");
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7L8AAAAASUVORK5CYII=";
    const input = {
      action: "image",
      token: "qa-private-key",
      prompt: "保持产品结构，改为浅灰背景。",
      size: "2048x880",
      imageResolution: "2K",
      images: [png, png, png],
      config: {
        baseUrl: "https://api.apilio.ai",
        protocol: "openai",
        modelId: "gemini-nano-banana-2.1-4k",
      },
    };
    let posts = 0, queries = 0;
    const result = await forwardModel(input, async (url, options) => {
      if (options.method === 'POST') {
        posts++; assert(url.endsWith('?async=true'));
        return new Response(JSON.stringify({task_id:'qa-task-01'}));
      }
      queries++; assert.equal(url, 'https://api.apilio.ai/v1/images/tasks/qa-task-01');
      return new Response(JSON.stringify({code:'success',data:{task_id:'qa-task-01',status:'FAILURE',fail_reason:'Provider generation failure; qa-private-key'}}),{headers:{'x-request-id':'qa-request-01'}});
    });
    assert.equal(posts, 1); assert.equal(queries, 1);
    assert.equal(result.taskId, 'qa-task-01');
    const record = require('../desktop/model-call-log.cjs').createModelCallLog(output);
    await record(result);
    const saved = await fs.readFile(path.join(output,'model-call-diagnostics.json'),'utf8');
    assert(saved.includes('qa-task-01')); assert(saved.includes('HTTP 200')); assert(!saved.includes(input.token));
    assert(!result.ok);
    assert(!result.providerDetail.includes(input.token));
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5206, strictPort: true },
    });
    await server.listen();
    win = new BrowserWindow({
      width: 1440,
      height: 1000,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
        backgroundThrottling: false,
      },
    });
    await win.loadURL("http://127.0.0.1:5206/?qa=call-details");
    await waitFor('document.querySelectorAll("button").length>10');
    const msg = {
      id: "failed",
      role: "model:qa",
      modelId: "qa",
      action: "image",
      delivery: "failed",
      time: "16:40",
      text: result.error,
      callDetails: [result.requestDetails, result.providerDetail].join("\n\n"),
      requestPrompt: result.requestPrompt,
    };
    await evaluate(
      `(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('调用参数核对','set');p.id='call-details';p.mode='workbench';p.autoRunPaused=true;p.messages=[${JSON.stringify(msg)}];p.tasks=[];p.assets=[];p.documents=[];p.participantModelIds=['qa'];s.models=[{id:'qa',name:'Nano Banana 2.1',provider:'Apilio',protocol:'openai',category:'image',baseUrl:'https://api.apilio.ai',modelId:'gemini-nano-banana-2.1-4k',status:'unverified',capabilities:['image','edit']}];s.projects=[p];s.personas=[];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.lastProjectByMode={workbench:p.id};await saveWorkspace(s)})()`,
    );
    await win.reload();
    await waitFor('!!document.querySelector(".model-call-details")');
    await evaluate(
      `document.querySelector('.model-call-details summary').click()`,
    );
    assert(
      await evaluate(`document.querySelector('.model-call-details').open`),
    );
    assert(
      (
        await evaluate(
          `document.querySelector('.model-call-details pre').innerText`,
        )
      ).includes("实际发送：3 张"),
    );
    await evaluate(
      `Object.defineProperty(navigator,'clipboard',{value:{writeText:async(text)=>{window.qaCopied=text}},configurable:true});document.querySelector('.model-call-details button').click()`,
    );
    await waitFor('typeof window.qaCopied === "string"');
    const copied = await evaluate("window.qaCopied");
    assert(copied.includes("qa-request-01")); assert(copied.includes("qa-task-01")); assert(copied.includes("FAILURE"));
    assert(!copied.includes(input.token));
    assert(!copied.includes(input.prompt));
    await evaluate(
      `document.querySelector('.model-call-details details summary').click()`,
    );
    assert(
      (
        await evaluate(
          `document.querySelector('.model-call-details details pre').innerText`,
        )
      ).includes(input.prompt),
    );
    await fs.writeFile(
      path.join(output, "desktop.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    win.setSize(820, 900);
    await delay(200);
    await fs.writeFile(
      path.join(output, "narrow.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(
        {
          ok: true,
          checks: [
            "one async submission and task query through real bridge", "HTTP 200 task failure and task ID retained in local log and UI",
            "outgoing model and image count visible",
            "copy excludes key and full prompt",
            "prompt expands separately",
            "desktop and narrow captures",
          ],
        },
        null,
        2,
      ),
    );
    console.log("Call details UI passed");
    await server.close();
    clearTimeout(timer);
    app.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await fs
      .writeFile(path.join(output, "error.txt"), String(error))
      .catch(() => {});
    await server?.close();
    clearTimeout(timer);
    app.exit(1);
  });
