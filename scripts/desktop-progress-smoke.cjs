// Exercise Electron's actual custom-protocol response streaming with no provider calls.
const { app, BrowserWindow, protocol } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "desktop-progress-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "twin-stars",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);
let window, finish;
let upstreamSignal;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const timer = setTimeout(() => {
  console.error("desktop stream timeout");
  app.exit(1);
}, 30000);
app
  .whenReady()
  .then(async () => {
    const { desktopHandler, APP_URL } = await import("../desktop/protocol.mjs");
    const script = String.raw`window.framesSeen=[];window.runProbe=async()=>{window.probeAbort=new AbortController();const response=await fetch('/api/studio/model',{method:'POST',headers:{'content-type':'application/json','x-studio-request':'model'},body:JSON.stringify({action:'image',streamProgress:true}),signal:window.probeAbort.signal});const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';try{while(true){const {done,value}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});let end;while((end=pending.indexOf(String.fromCharCode(10)))>=0){window.framesSeen.push(JSON.parse(pending.slice(0,end)));pending=pending.slice(end+1)}}}catch(error){window.probeError=error.name}};window.runProbe();`;
    protocol.handle(
      "twin-stars",
      desktopHandler(root, {
        loadAsset: async (file) =>
          Buffer.from(
            file.endsWith("index.html")
              ? '<html><body><script src="/assets/probe.js"></script></body></html>'
              : script,
          ),
        callModel: async (_input, _fetcher, signal, report) => {
          upstreamSignal = signal;
          report({ stage: "generating", percent: 27 });
          await new Promise((resolve) => {
            finish = resolve;
            signal.addEventListener("abort", resolve, { once: true });
          });
          return {
            ok: !signal.aborted,
            images: ["https://example.com/fixture.png"],
          };
        },
      }),
    );
    window = new BrowserWindow({
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    await window.loadURL(APP_URL);
    const waitFor = async (expression) => {
      for (let i = 0; i < 100; i++) {
        if (await window.webContents.executeJavaScript(expression)) return;
        await delay(50);
      }
      throw new Error("Timed out " + expression);
    };
    await waitFor("window.framesSeen?.length===1");
    assert.equal(
      await window.webContents.executeJavaScript(
        "window.framesSeen[0].progress.percent",
      ),
      27,
    );
    finish();
    await waitFor("window.framesSeen.length===2");
    assert.equal(
      await window.webContents.executeJavaScript(
        "window.framesSeen[1].data.ok",
      ),
      true,
    );
    await window.webContents.executeJavaScript(
      "window.framesSeen=[];void window.runProbe()",
    );
    await waitFor("window.framesSeen.length===1");
    await window.webContents.executeJavaScript("window.probeAbort.abort()");
    for (let i = 0; i < 100 && !upstreamSignal.aborted; i++) await delay(50);
    assert(upstreamSignal.aborted);
    const report = {
      ok: true,
      liveProgressBeforeCompletion: true,
      cancelAbortsUpstream: true,
    };
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
    clearTimeout(timer);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    clearTimeout(timer);
    app.exit(1);
  });
