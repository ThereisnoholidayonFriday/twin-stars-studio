import path from "node:path";
import { readFile } from "node:fs/promises";
import { forwardHermes } from "../server/hermesBridge.mjs";
import { MODEL_BODY_LIMIT } from "../server/modelImages.mjs";
import { forwardModel } from "../server/modelBridge.mjs";
import { modelProgressStream } from "../server/modelProgress.mjs";

export const APP_URL = "twin-stars://studio/";
export const APP_ORIGIN = "twin-stars://studio";
export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http://127.0.0.1:* http://localhost:*; font-src 'self' data:; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; media-src 'self' blob: data: https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};
export function isAppUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "twin-stars:" &&
      url.host === "studio" &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
export function canOpenExternal(value) {
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}
export function assetPath(root, requestUrl) {
  if (!isAppUrl(requestUrl)) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch {
    return null;
  }
  if (/[\\\0:]/.test(pathname) || pathname.split("/").includes(".."))
    return null;
  const file = path.resolve(
    root,
    `.${pathname === "/" ? "/index.html" : pathname}`,
  );
  const relative = path.relative(root, file);
  if (
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !mime[path.extname(file).toLowerCase()]
  )
    return null;
  return file;
}
function response(body, status, contentType) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": contentType,
      "Content-Security-Policy": CSP,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
const json = (payload, status = 200) =>
  response(JSON.stringify(payload), status, "application/json; charset=utf-8");

export function desktopHandler(
  root,
  {
    loadAsset = readFile,
    callHermes = forwardHermes,
    callModel = forwardModel,
    materialImage,
  } = {},
) {
  return async (request) => {
    if (!isAppUrl(request.url)) return json({ error: "来源无效" }, 403);
    const url = new URL(request.url);
    if (url.pathname.startsWith('/material-images/'))
      return materialImage ? materialImage(request) : response('Not found', 404, 'text/plain');
    if (["/api/studio/hermes", "/api/studio/model"].includes(url.pathname)) {
      const isModel = url.pathname === "/api/studio/model";
      const origin = request.headers.get("origin");
      if (
        request.method !== "POST" ||
        request.headers.get("x-studio-request") !==
          (isModel ? "model" : "hermes") ||
        (origin && origin !== APP_ORIGIN)
      )
        return json({ error: "仅允许软件内的接口请求" }, 403);
      if (!request.headers.get("content-type")?.startsWith("application/json"))
        return json({ error: "请使用 JSON 请求" }, 400);
      try {
        const reader = request.body?.getReader();
        if (!reader) return json({ error: "请求格式不正确" }, 400);
        const chunks = [];
        let bytes = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > (isModel ? MODEL_BODY_LIMIT : 32768)) {
              await reader.cancel();
              return json({ error: "请求内容过大" }, 413);
            }
            chunks.push(Buffer.from(value));
          }
        } finally {
          reader.releaseLock();
        }
        let input;
        try {
          input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return json({ error: "请求格式不正确" }, 400);
        }
        if (
          isModel &&
          input.streamProgress === true &&
          input.action === "image"
        )
          return response(
            modelProgressStream(input, callModel, request.signal),
            200,
            "application/x-ndjson; charset=utf-8",
          );
        return json({
          data: isModel
            ? await callModel(input, undefined, request.signal)
            : await callHermes(input),
        });
      } catch (error) {
        return json(
          {
            error: error.status ? error.message : "模型或 Hermes 接口处理失败",
          },
          error.status || 502,
        );
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD")
      return response("Method not allowed", 405, "text/plain");
    const file = assetPath(root, request.url);
    if (!file) return response("Not found", 404, "text/plain");
    try {
      return response(
        request.method === "HEAD" ? null : await loadAsset(file),
        200,
        mime[path.extname(file).toLowerCase()],
      );
    } catch {
      return response("Not found", 404, "text/plain");
    }
  };
}
