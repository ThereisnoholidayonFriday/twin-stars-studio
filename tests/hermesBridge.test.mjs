import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import {
  buildHermesRequest,
  hermesBaseUrl,
  hermesMiddleware,
} from "../server/hermesBridge.mjs";
describe("Hermes request boundary", () => {
  it("routes API and Dashboard credentials separately and scopes profiles", () => {
    const api = buildHermesRequest({
      action: "details",
      baseUrl: "http://127.0.0.1:8642/v1/",
      token: "api-fixture",
      profile: "studio",
    });
    expect(api.url).toBe("http://127.0.0.1:8642/p/studio/health/detailed");
    expect(api.options.headers.Authorization).toBe("Bearer api-fixture");
    expect(api.options.headers["X-Hermes-Session-Token"]).toBeUndefined();
    const dashboard = buildHermesRequest({
      action: "channels",
      baseUrl: "http://127.0.0.1:8080",
      token: "dashboard-fixture",
      profile: "studio",
    });
    expect(dashboard.url).toBe(
      "http://127.0.0.1:8080/api/messaging/platforms?profile=studio",
    );
    expect(dashboard.options.headers["X-Hermes-Session-Token"]).toBe(
      "dashboard-fixture",
    );
    expect(dashboard.options.headers.Authorization).toBeUndefined();
  });
  it("rejects credentials in URLs, unsupported protocols, remote plaintext and arbitrary paths", () => {
    for (const url of [
      "file:///tmp/a",
      "http://u:password@localhost:8642",
      "http://localhost:8642?token=secret",
      "http://example.com:8642",
    ])
      expect(() => hermesBaseUrl(url)).toThrow();
    expect(() =>
      buildHermesRequest({
        action: "/api/terminal",
        baseUrl: "http://localhost",
        token: "",
      }),
    ).toThrow();
    expect(() =>
      buildHermesRequest({
        action: "health",
        baseUrl: "http://localhost",
        token: "secret\r\nX-Test:1",
      }),
    ).toThrow();
  });
  it("sends only supported Weixin configuration fields and requires a nonempty allowlist", () => {
    const base = {
      action: "configure",
      baseUrl: "http://localhost:8080",
      token: "fixture",
    };
    expect(() =>
      buildHermesRequest({
        ...base,
        payload: { enabled: true, env: { WEIXIN_DM_POLICY: "allowlist" } },
      }),
    ).toThrow("授权用户");
    expect(() =>
      buildHermesRequest({
        ...base,
        payload: { enabled: true, env: { OPENAI_API_KEY: "secret" } },
      }),
    ).toThrow();
    const req = buildHermesRequest({
      ...base,
      payload: {
        enabled: true,
        env: {
          WEIXIN_DM_POLICY: "allowlist",
          WEIXIN_ALLOWED_USERS: "user1",
          WEIXIN_TOKEN: "wechat-fixture",
        },
      },
    });
    expect(req.options.method).toBe("PUT");
    expect(JSON.parse(req.options.body).env.WEIXIN_TOKEN).toBe(
      "wechat-fixture",
    );
    expect(req.options.redirect).toBe("error");
  });
});
describe("local Hermes bridge HTTP integration", () => {
  let server,
    url,
    upstream,
    upstreamUrl,
    received = [];
  beforeAll(async () => {
    upstream = createServer(async (req, res) => {
      const chunks = [];
      for await (const p of req) chunks.push(p);
      received.push({
        path: req.url,
        method: req.method,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.setHeader("Content-Type", "application/json");
      if (req.headers.authorization === "Bearer invalid") {
        res.statusCode = 401;
        res.end(JSON.stringify({ secret: "never reflect upstream body" }));
        return;
      }
      if (req.url === "/health")
        res.end(
          JSON.stringify({
            status: "ok",
            platform: "hermes-agent",
            version: "test-fixture",
          }),
        );
      else res.end(JSON.stringify({ ok: true }));
    });
    await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
    upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
    const middleware = hermesMiddleware();
    server = createServer((req, res) =>
      middleware(req, res, () => {
        res.statusCode = 404;
        res.end();
      }),
    );
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${server.address().port}/api/studio/hermes`;
  });
  afterAll(async () => {
    await Promise.all([
      new Promise((r) => server.close(r)),
      new Promise((r) => upstream.close(r)),
    ]);
  });
  const request = (body, headers = {}) =>
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Request": "hermes",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  it("performs a real local health request without invoking agent or sending messages", async () => {
    const res = await request({
      action: "health",
      baseUrl: upstreamUrl,
      token: "",
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.platform).toBe("hermes-agent");
    expect(received.at(-1).path).toBe("/health");
  });
  it("writes the selected Weixin settings to the documented Dashboard route", async () => {
    const res = await request({
      action: "configure",
      baseUrl: upstreamUrl,
      token: "dashboard-fixture",
      payload: {
        enabled: true,
        env: { WEIXIN_ALLOWED_USERS: "设计师", WEIXIN_DM_POLICY: "allowlist" },
      },
    });
    expect(res.status).toBe(200);
    const r = received.at(-1);
    expect(r.path).toBe("/api/messaging/platforms/weixin");
    expect(r.method).toBe("PUT");
    expect(JSON.parse(r.body).env.WEIXIN_ALLOWED_USERS).toBe("设计师");
    expect(r.headers["x-hermes-session-token"]).toBe("dashboard-fixture");
  });
  it("reports authentication failures without echoing response content or secrets", async () => {
    const res = await request({
      action: "details",
      baseUrl: upstreamUrl,
      token: "invalid",
    });
    expect(res.status).toBe(401);
    const body = await res.text();
    expect(body).toContain("认证失败");
    expect(body).not.toContain("never reflect");
    expect(body).not.toContain("invalid");
  });
  it("rejects foreign browser origins and cross-origin simple requests before contacting Hermes", async () => {
    const before = received.length;
    expect(
      (
        await request(
          { action: "health", baseUrl: upstreamUrl, token: "" },
          { Origin: "https://evil.example" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: "{}",
        })
      ).status,
    ).toBe(403);
    expect(received.length).toBe(before);
  });
  it("rejects requests larger than the configuration limit", async () => {
    const res = await request({
      action: "health",
      baseUrl: upstreamUrl,
      token: "a".repeat(40000),
    });
    expect(res.status).toBe(413);
  });
});
describe("Hermes upstream errors", () => {
  it("does not mistake network errors for successful connection", async () => {
    const middleware = hermesMiddleware(
      vi.fn().mockRejectedValue(new TypeError("secret-token")),
    );
    const server = createServer((req, res) =>
      middleware(req, res, () => res.end()),
    );
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      const res = await fetch(
        `http://127.0.0.1:${server.address().port}/api/studio/hermes`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Studio-Request": "hermes",
          },
          body: JSON.stringify({
            action: "health",
            baseUrl: "http://localhost:8642",
            token: "",
          }),
        },
      );
      expect(res.status).toBe(502);
      expect(await res.text()).not.toContain("secret-token");
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
