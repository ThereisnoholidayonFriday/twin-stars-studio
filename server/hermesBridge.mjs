const ROUTES = {
  health: ["GET", "/health", "api"],
  details: ["GET", "/health/detailed", "api"],
  models: ["GET", "/v1/models", "api"],
  channels: ["GET", "/api/messaging/platforms", "dashboard"],
  configure: ["PUT", "/api/messaging/platforms/weixin", "dashboard"],
  channelTest: ["POST", "/api/messaging/platforms/weixin/test", "dashboard"],
};
const ENV_KEYS = new Set([
  "WEIXIN_ACCOUNT_ID",
  "WEIXIN_TOKEN",
  "WEIXIN_BASE_URL",
  "WEIXIN_DM_POLICY",
  "WEIXIN_ALLOWED_USERS",
  "WEIXIN_GROUP_POLICY",
  "WEIXIN_HOME_CHANNEL",
  "WEIXIN_HOME_CHANNEL_NAME",
]);
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
export function hermesBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("请填写完整的 Hermes 服务地址");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    fail("接口地址只能包含 HTTP(S) 地址与路径，请将令牌填入专用输入框");
  if (
    url.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    fail("远程 Hermes 请使用 HTTPS 地址；本机服务可使用 HTTP");
  return url.href.replace(/\/+$/, "").replace(/\/v1$/, "");
}
export function buildHermesRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail("请求格式不正确");
  const route = ROUTES[input.action];
  if (!route) fail("不支持的 Hermes 操作");
  const base = hermesBaseUrl(input.baseUrl);
  if (
    typeof input.token !== "string" ||
    input.token.length > 8192 ||
    /[\r\n]/.test(input.token)
  )
    fail("令牌格式不正确");
  const [method, path, surface] = route;
  const url = new URL(base + path);
  const profile = typeof input.profile === "string" ? input.profile.trim() : "";
  if (profile && !/^[\w-]{1,80}$/.test(profile))
    fail("Profile 仅支持字母、数字、下划线与连字符");
  if (profile && profile !== "default") {
    if (surface === "api")
      url.pathname =
        new URL(base).pathname.replace(/\/$/, "") +
        `/p/${encodeURIComponent(profile)}` +
        path;
    else url.searchParams.set("profile", profile);
  }
  const headers = { Accept: "application/json" };
  if (input.token.trim())
    headers[surface === "api" ? "Authorization" : "X-Hermes-Session-Token"] =
      surface === "api" ? `Bearer ${input.token.trim()}` : input.token.trim();
  let body;
  if (input.action === "configure") {
    const data = input.payload;
    if (
      !data ||
      typeof data.enabled !== "boolean" ||
      !data.env ||
      typeof data.env !== "object" ||
      Array.isArray(data.env)
    )
      fail("微信通道配置不完整");
    const env = {};
    for (const [key, value] of Object.entries(data.env)) {
      if (
        !ENV_KEYS.has(key) ||
        typeof value !== "string" ||
        value.length > 8192 ||
        /[\r\n\0]/.test(value)
      )
        fail("微信参数格式不正确");
      env[key] = value.trim();
    }
    if (
      env.WEIXIN_DM_POLICY &&
      !["allowlist", "open", "disabled", "pairing"].includes(
        env.WEIXIN_DM_POLICY,
      )
    )
      fail("不支持的私聊策略");
    if (
      data.enabled &&
      env.WEIXIN_DM_POLICY === "allowlist" &&
      !env.WEIXIN_ALLOWED_USERS
    )
      fail("请填写至少一个授权用户 ID");
    body = JSON.stringify({
      enabled: data.enabled,
      env,
      ...(profile ? { profile } : {}),
    });
    headers["Content-Type"] = "application/json";
  }
  return {
    url: url.href,
    options: {
      method,
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(
        Math.max(3, Math.min(30, Number(input.timeoutSeconds) || 10)) * 1000,
      ),
    },
  };
}
async function readLimited(stream, limit) {
  const reader = stream.getReader();
  let size = 0;
  const parts = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        fail("Hermes 返回内容过大", 502);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.byteLength;
  }
  return new TextDecoder().decode(data);
}
function reply(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}
// Shared by the local development server and the packaged desktop protocol.
export async function forwardHermes(input, fetcher = fetch) {
  const { url, options } = buildHermesRequest(input);
  let upstream;
  try {
    upstream = await fetcher(url, options);
  } catch (e) {
    if (e?.name === "TimeoutError" || e?.name === "AbortError")
      fail("Hermes 请求超时，请检查服务是否运行", 504);
    fail("无法连接 Hermes，请检查地址、服务状态与证书", 502);
  }
  if (!upstream.ok) {
    const status = upstream.status;
    const message =
      status === 401
        ? "认证失败，请检查对应服务的令牌"
        : status === 403
          ? "Hermes 拒绝访问，请检查令牌及服务权限"
          : status === 404
            ? "当前 Hermes 服务或版本未提供此接口"
            : status === 429
              ? "Hermes 请求过于频繁，请稍后重试"
              : `Hermes 返回 HTTP ${status}`;
    await upstream.body?.cancel();
    fail(message, status);
  }
  const text = await readLimited(upstream.body, 1024 * 1024);
  try {
    return JSON.parse(text);
  } catch {
    fail("服务返回的不是 JSON，请确认地址没有指向网页首页或登录页", 502);
  }
}
export function hermesMiddleware(fetcher = fetch) {
  return async (req, res, next) => {
    if (req.url?.split("?")[0] !== "/api/studio/hermes") {
      next();
      return;
    }
    try {
      const origin = req.headers.origin;
      if (req.method !== "POST" || req.headers["x-studio-request"] !== "hermes")
        fail("仅允许软件内的 Hermes 请求", 403);
      if (
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
          req.socket.remoteAddress,
        )
      )
        fail("仅允许本机访问", 403);
      if (origin) {
        let u;
        try {
          u = new URL(origin);
        } catch {
          fail("来源无效", 403);
        }
        if (
          u.host !== req.headers.host ||
          !["http:", "https:"].includes(u.protocol)
        )
          fail("来源不匹配", 403);
      }
      if (!String(req.headers["content-type"]).startsWith("application/json"))
        fail("请使用 JSON 请求");
      const chunks = [];
      let bytes = 0;
      for await (const part of req) {
        bytes += part.length;
        if (bytes > 32768) fail("请求内容过大", 413);
        chunks.push(part);
      }
      let input;
      try {
        input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        fail("请求格式不正确");
      }
      const data = await forwardHermes(input, fetcher);
      reply(res, 200, { data });
    } catch (error) {
      reply(res, error.status || 502, {
        error: error.status ? error.message : "Hermes 接口处理失败",
      });
    }
  };
}
export default function hermesBridge() {
  const install = (server) => {
    server.middlewares.use(hermesMiddleware());
  };
  return {
    name: "studio-hermes-bridge",
    configureServer: install,
    configurePreviewServer: install,
  };
}
