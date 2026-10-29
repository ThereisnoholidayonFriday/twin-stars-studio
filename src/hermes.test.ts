import { afterEach, describe, expect, it, vi } from "vitest";
import { weixinDiagnostic } from "./hermes";
import {
  apiHealth,
  cleanHermesConnection,
  defaultHermesConnection,
  hermesRequest,
  hermesSetupSnippet,
  normalizeHermesUrl,
  weixinCatalog,
  weixinPayload,
  weixinStatus,
} from "./hermes";
afterEach(() => vi.unstubAllGlobals());
describe("Hermes client contracts", () => {
  it("keeps connected but unauthorized channels distinct", () => {
    expect(
      weixinDiagnostic({
        ok: true,
        state: "connected",
        auth_posture: "deny_all",
      }).state,
    ).toBe("restricted");
    expect(weixinDiagnostic({ ok: false, state: "not_configured" }).ok).toBe(
      false,
    );
  });
  it("normalizes the root API address and rejects token-bearing URLs", () => {
    expect(normalizeHermesUrl("http://127.0.0.1:8642/v1/")).toBe(
      "http://127.0.0.1:8642",
    );
    expect(() =>
      normalizeHermesUrl("https://example.com/?key=secret"),
    ).toThrow();
  });
  it("distinguishes a real Hermes health response from a generic OK page", () => {
    expect(
      apiHealth({ platform: "hermes-agent", status: "ok", version: "fixture" })
        .version,
    ).toBe("fixture");
    expect(() => apiHealth({ status: "ok" })).toThrow();
  });
  it("never treats successful API access or absent Weixin data as a logged-in WeChat account", () => {
    expect(
      weixinStatus({ platforms: { api_server: { state: "connected" } } }, "api")
        .state,
    ).toBe("unknown");
    expect(
      weixinStatus(
        { platforms: { weixin: { state: "pending_restart" } } },
        "api",
      ).state,
    ).toBe("pending_restart");
    expect(
      weixinStatus(
        { platforms: [{ id: "weixin", state: "connected", configured: true }] },
        "dashboard",
      ).state,
    ).toBe("connected");
  });
  it("only accepts the Weixin catalog and ignores redacted credentials", () => {
    const c = weixinCatalog({
      platforms: [
        {
          id: "weixin",
          env_vars: [
            { key: "WEIXIN_TOKEN", redacted_value: "***secret" },
            { key: "WEIXIN_ALLOWED_USERS", value: "user1" },
          ],
        },
      ],
    });
    expect(c.allowedUsers).toBe("user1");
    expect(JSON.stringify(c)).not.toContain("secret");
    expect(() => weixinCatalog({ platforms: [] })).toThrow();
  });
  it("preserves existing token when blank and refuses unsupported configuration fields", () => {
    const c = { ...defaultHermesConnection, allowedUsers: "user1" };
    const keys = ["WEIXIN_DM_POLICY", "WEIXIN_ALLOWED_USERS"];
    expect(weixinPayload(c, "", keys, true).env).not.toHaveProperty(
      "WEIXIN_TOKEN",
    );
    expect(() => weixinPayload(c, "token", keys, true)).toThrow("WEIXIN_TOKEN");
    expect(() =>
      weixinPayload(defaultHermesConnection, "", keys, true),
    ).toThrow("授权用户");
  });
  it("persists only public configuration and builds merge snippets without credentials", () => {
    const input = {
      ...defaultHermesConnection,
      accountId: "bot@im.bot",
      apiToken: "not-persisted",
      dashboardToken: "not-persisted",
      weixinToken: "not-persisted",
    };
    const result = cleanHermesConnection(input);
    expect(JSON.stringify(result)).not.toContain("not-persisted");
    const snippet = hermesSetupSnippet(result);
    expect(snippet).toContain("WEIXIN_ACCOUNT_ID=bot@im.bot");
    expect(snippet).not.toContain("not-persisted");
    expect(() =>
      cleanHermesConnection({
        ...input,
        accountId: "bot\nWEIXIN_DM_POLICY=open",
      }),
    ).toThrow();
  });
  it("sends credentials only through the explicit local bridge operation", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({ data: { status: "ok" } }),
      });
    vi.stubGlobal("fetch", fetcher);
    await hermesRequest(defaultHermesConnection, "health", "fixture");
    expect(fetcher.mock.calls[0][0]).toBe("/api/studio/hermes");
    expect(fetcher.mock.calls[0][1].headers["X-Studio-Request"]).toBe("hermes");
  });
  it("fails clearly if a static deployment has no bridge backend", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw Error("HTML");
        },
      }),
    );
    await expect(
      hermesRequest(defaultHermesConnection, "health", ""),
    ).rejects.toThrow("本地 Hermes 接入服务未就绪");
  });
});
