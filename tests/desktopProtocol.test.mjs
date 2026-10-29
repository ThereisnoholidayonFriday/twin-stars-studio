import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import {
  APP_URL,
  APP_ORIGIN,
  CSP,
  assetPath,
  canOpenExternal,
  desktopHandler,
  isAppUrl,
} from "../desktop/protocol.mjs";

const root = path.resolve("desktop-test-dist");
const post = (body, headers = {}) =>
  new Request(`${APP_URL}api/studio/hermes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-studio-request": "hermes",
      origin: APP_ORIGIN,
      ...headers,
    },
    body,
  });

describe("packaged desktop origin and files", () => {
  it("has a stable origin and resolves only packaged assets", () => {
    expect(isAppUrl(APP_URL)).toBe(true);
    expect(isAppUrl("https://studio/")).toBe(false);
    expect(isAppUrl("twin-stars://other/")).toBe(false);
    expect(assetPath(root, APP_URL)).toBe(path.join(root, "index.html"));
    expect(assetPath(root, `${APP_URL}assets/main.js`)).toBe(
      path.join(root, "assets", "main.js"),
    );
    for (const suffix of [
      "%2e%2e%2fsecret.json",
      "C:/secret.json",
      "assets%5csecret.js",
      "%00.js",
      "private.env",
      "bad%FF.js",
    ])
      expect(assetPath(root, APP_URL + suffix), suffix).toBeNull();
  });
  it("serves script MIME types and restricts executable content with CSP", async () => {
    const handler = desktopHandler(root, {
      loadAsset: vi.fn(async () => Buffer.from("export const ready = true;")),
    });
    const result = await handler(new Request(`${APP_URL}assets/app.js`));
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toContain("text/javascript");
    expect(result.headers.get("content-security-policy")).toBe(CSP);
    expect(CSP).not.toContain("unsafe-eval");
    expect(await result.text()).toContain("ready");
  });
  it("returns missing files as 404 and refuses writes to the application bundle", async () => {
    const handler = desktopHandler(root, {
      loadAsset: vi.fn(async () => {
        throw new Error("missing");
      }),
    });
    expect(
      (await handler(new Request(`${APP_URL}assets/missing.js`))).status,
    ).toBe(404);
    expect(
      (await handler(new Request(APP_URL, { method: "POST" }))).status,
    ).toBe(405);
    expect(
      (await handler(new Request("https://evil.example/index.html"))).status,
    ).toBe(403);
  });
  it("opens only web links and the local Hermes dashboard externally", () => {
    expect(canOpenExternal("https://github.com/")).toBe(true);
    expect(canOpenExternal("http://127.0.0.1:8080/")).toBe(true);
    for (const value of [
      "file:///C:/Windows/cmd.exe",
      "javascript:alert(1)",
      "ms-settings:privacy",
      "http://evil.example",
      "https://user:secret@example.com/",
    ])
      expect(canOpenExternal(value), value).toBe(false);
  });
});

describe("packaged Hermes adapter", () => {
  it("forwards same-origin authenticated operation payloads through the shared contract", async () => {
    const callHermes = vi.fn(async () => ({ status: "ok" }));
    const handler = desktopHandler(root, { callHermes });
    const response = await handler(
      post(
        JSON.stringify({
          action: "health",
          baseUrl: "http://127.0.0.1:8642",
          token: "test-token",
        }),
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { status: "ok" } });
    expect(callHermes).toHaveBeenCalledOnce();
  });
  it("refuses foreign origins, missing request markers and malformed bodies before calling Hermes", async () => {
    const callHermes = vi.fn(),
      handler = desktopHandler(root, { callHermes });
    expect(
      (await handler(post("{}", { origin: "https://evil.example" }))).status,
    ).toBe(403);
    expect((await handler(post("{}", { "x-studio-request": "" }))).status).toBe(
      403,
    );
    expect(
      (await handler(post("{}", { "content-type": "text/plain" }))).status,
    ).toBe(400);
    expect((await handler(post("not-json"))).status).toBe(400);
    expect(
      (await handler(post(JSON.stringify({ data: "x".repeat(32768) })))).status,
    ).toBe(413);
    expect(callHermes).not.toHaveBeenCalled();
  });
  it("does not expose arbitrary exception text or credentials", async () => {
    const handler = desktopHandler(root, {
      callHermes: async () => {
        throw new Error("secret-token");
      },
    });
    const result = await handler(post("{}"));
    expect(result.status).toBe(502);
    expect(await result.text()).not.toContain("secret-token");
  });
  it("keeps service-unavailable status and safe diagnostics for the settings UI", async () => {
    const handler = desktopHandler(root, {
      callHermes: async () => {
        throw Object.assign(new Error("无法连接 Hermes"), { status: 502 });
      },
    });
    const result = await handler(post("{}"));
    expect(await result.json()).toEqual({ error: "无法连接 Hermes" });
  });
});
