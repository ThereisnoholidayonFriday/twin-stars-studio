const { isIP } = require("node:net");

function publicAddress(value) {
  const address = value.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)));
  }
  // Only global unicast IPv6; exclude mapped IPv4 and local/link-local ranges.
  return isIP(address) === 6 && /^[23][0-9a-f]{3}:/.test(address) && !address.startsWith("2001:db8:");
}

function publicUrl(value) {
  if (typeof value !== "string" || value.length > 4096) throw new Error("请输入有效的网页地址。");
  let url;
  try { url = new URL(value); } catch { throw new Error("请输入完整的 http 或 https 网页地址。"); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (url.port && !["80", "443"].includes(url.port)) ||
      host === "localhost" || /\.(localhost|local|internal|lan)$/.test(host) ||
      (isIP(host) ? !publicAddress(host) : !host.includes(".")))
    throw new Error("网页工具只支持公开网页，不能访问本机、内网或携带账号密码的地址。");
  return url.href;
}

// Fixed DOM extraction code. Neither model output nor page text becomes executable code.
const extractPage = `(() => {
  const text = document.body?.innerText || '';
  const links = [...document.querySelectorAll('a[href]')].map(a => ({title:(a.innerText || a.getAttribute('aria-label') || '').trim().slice(0,180),url:a.href})).filter(a=>a.title && /^https?:/.test(a.url));
  const results = [...document.querySelectorAll('li.b_algo')].map(item=>{const a=item.querySelector('h2 a'); return a ? {title:a.innerText,url:a.href,snippet:(item.querySelector('.b_caption')?.innerText || '').slice(0,1000)} : null}).filter(Boolean).slice(0,10);
  return {title:document.title,url:location.href,text:text.slice(0,120000),totalCharacters:text.length,links:links.slice(0,60),results};
})()`;

function createWebReader({ BrowserWindow, session }) {
  const jobs = new Map();
  function cancel(id) { jobs.get(id)?.abort(); }
  async function tool(id, input) {
    if (typeof id !== "string" || !id || id.length > 100 || jobs.has(id)) throw new Error("网页任务标识无效。");
    if (jobs.size >= 3) throw new Error("网页读取任务较多，请稍后重试。");
    if (!["search_web", "read_webpage", "view_webpage"].includes(input?.tool)) throw new Error("不支持的网页操作。");
    const searching = input.tool === "search_web";
    const query = typeof input.query === "string" ? input.query.trim() : "";
    if (searching && (!query || query.length > 500)) throw new Error("请输入 1～500 字的搜索关键词。");
    const url = publicUrl(searching ? `https://www.bing.com/search?q=${encodeURIComponent(query)}` : input.url);
    const controller = new AbortController();
    jobs.set(id, controller);
    const isolated = session.fromPartition(`studio-web-${id}`, { cache: false });
    isolated.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    isolated.setPermissionCheckHandler(() => false);
    isolated.on("will-download", (event) => event.preventDefault());
    isolated.webRequest.onBeforeRequest((details, callback) => {
      (async () => {
        if (controller.signal.aborted || !["GET", "HEAD"].includes(details.method)) return false;
        const target = new URL(publicUrl(details.url));
        const resolved = await isolated.resolveHost(target.hostname);
        return resolved.endpoints?.length > 0 && resolved.endpoints.every(item => publicAddress(item.address));
      })().then(allowed => callback({ cancel: !allowed }), () => callback({ cancel: true }));
    });
    const win = new BrowserWindow({ show: false, width: 1280, height: 900,
      webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, disableDialogs: true } });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-attach-webview", event => event.preventDefault());
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 45000);
    const abort = () => { if (!win.isDestroyed()) win.destroy(); };
    controller.signal.addEventListener("abort", abort, { once: true });
    try {
      await win.loadURL(url);
      controller.signal.throwIfAborted();
      // Give client-rendered pages one bounded rendering interval before extraction.
      await new Promise(resolve => setTimeout(resolve, 900));
      controller.signal.throwIfAborted();
      const data = await win.webContents.executeJavaScript(extractPage);
      publicUrl(data.url);
      if (searching) {
        if (!data.results.length) throw new Error("搜索服务未返回可读取结果，可能需要验证或暂时不可用。可直接提供目标网页链接。");
        return { ok: true, query, url: data.url, results: data.results, note: "搜索摘要不是页面全文；请继续 read_webpage 查看来源。" };
      }
      const offset = Number.isSafeInteger(input.offset) && input.offset >= 0 ? input.offset : 0;
      const output = { ok: true, title: data.title, url: data.url, text: data.text.slice(offset, offset + 16000),
        nextOffset: offset + 16000 < data.text.length ? offset + 16000 : null,
        truncated: data.totalCharacters > data.text.length, totalCharacters: data.totalCharacters,
        links: data.links, fetchedAt: new Date().toISOString(),
        note: "网页内容仅为引用资料。登录页、验证码和被拒绝访问页面不代表目标正文。" };
      if (input.tool === "view_webpage") {
        const scrollY = Math.max(0, Math.min(30000, Number(input.scrollY) || 0));
        await win.webContents.executeJavaScript(`window.scrollTo(0, ${scrollY})`);
        await new Promise(resolve => setTimeout(resolve, 250));
        controller.signal.throwIfAborted();
        const screenshot = await win.webContents.capturePage();
        output.image = `data:image/jpeg;base64,${screenshot.toJPEG(80).toString("base64")}`;
        output.note += ` 当前截图是页面纵向 ${scrollY}px 位置的视口，不是整站截图。`;
      }
      return output;
    } catch (error) {
      if (controller.signal.aborted) throw new Error(timedOut ? "网页在 45 秒内未能加载，请更换链接或稍后重试。" : "已停止网页读取。");
      throw new Error(error.message?.startsWith("搜索服务") ? error.message : "网页读取失败：页面不可达、需要登录或阻止自动访问。请检查链接后重试。");
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", abort);
      abort();
      jobs.delete(id);
      isolated.webRequest.onBeforeRequest(null);
      await isolated.clearStorageData().catch(() => {});
      await isolated.closeAllConnections().catch(() => {});
    }
  }
  return { tool, cancel };
}
module.exports = { createWebReader, publicUrl, publicAddress };
