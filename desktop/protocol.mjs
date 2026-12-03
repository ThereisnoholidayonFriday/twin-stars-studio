import path from "node:path";
import { readFile } from "node:fs/promises";
export const APP_URL = "twin-stars://studio/";
export const APP_ORIGIN = "twin-stars://studio";
export const CSP =
  "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'none'";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
export function isAppUrl(value) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "twin-stars:" &&
      u.host === "studio" &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}
export function canOpenExternal(value) {
  try {
    const u = new URL(value);
    return (
      !u.username &&
      !u.password &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)))
    );
  } catch {
    return false;
  }
}
export function assetPath(root, url) {
  if (!isAppUrl(url)) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (/[\\\0:]/.test(pathname) || pathname.split("/").includes(".."))
    return null;
  const file = path.resolve(
      root,
      "." + (pathname === "/" ? "/index.html" : pathname),
    ),
    relative = path.relative(root, file);
  return relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !mime[path.extname(file)]
    ? null
    : file;
}
export function desktopHandler(root, { loadAsset = readFile } = {}) {
  return async (request) => {
    const file = assetPath(root, request.url);
    if (!file || !["GET", "HEAD"].includes(request.method))
      return new Response("Not found", { status: 404 });
    try {
      return new Response(
        request.method === "HEAD" ? null : await loadAsset(file),
        {
          headers: {
            "Content-Type": mime[path.extname(file)],
            "Content-Security-Policy": CSP,
            "X-Content-Type-Options": "nosniff",
          },
        },
      );
    } catch {
      return new Response("Not found", { status: 404 });
    }
  };
}
