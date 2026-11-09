import { it, expect } from "vitest";
import { modelServiceError } from "../server/modelServiceError.mjs";
it("classifies unsupported channel paths even when provider returns HTTP 500", async () => {
  const result = await modelServiceError(
    new Response(
      JSON.stringify({
        error: {
          code: "do_request_failed",
          message: "unsupported request URL path for yunshu channel",
        },
      }),
      { status: 500 },
    ),
  );
  expect(result.category).toBe("configuration");
  expect(result.message).toContain("不支持此请求路径");
  expect(result.message).not.toContain("暂时不可用");
});
it.each([
  ["aspect_ratio", "画幅比例"],
  ["image_size", "清晰度"],
  ["image[]", "参考图片"],
  ["model", "模型 ID"],
])(
  "explains rejected %s without exposing echoed request data",
  async (param, hint) => {
    const result = await modelServiceError(
      new Response(
        JSON.stringify({
          error: {
            param,
            message: "secret-key-and-user-prompt",
          },
        }),
        { status: 400 },
      ),
    );
    expect(result.message).toContain(hint);
    expect(result.message).not.toContain("secret");
  },
);
it.each([
  [429, "insufficient_quota", "quota", "额度不足"],
  [429, "rate_limit_exceeded", "rate_limit", "并发数"],
  [400, "context_length_exceeded", "context_limit", "长度"],
  [401, "invalid_api_key", "authentication", "API Key"],
  [404, "model_not_found", "configuration", "模型 ID"],
  [504, "", "provider_timeout", "未主动设置"],
  [524, "", "provider_timeout", "网关等待模型响应超时"],
])(
  "distinguishes HTTP %i / %s without leaking provider echoes",
  async (status, code, category, hint) => {
    const result = await modelServiceError(
      new Response(
        JSON.stringify({
          error: { code, message: "secret-key-and-user-prompt" },
        }),
        { status },
      ),
    );
    expect(result.category).toBe(category);
    expect(result.message).toContain(hint);
    expect(result.message).not.toContain("secret");
  },
);
it("bounds error bodies and handles gateway HTML", async () => {
  const result = await modelServiceError(
    new Response("<html>" + "x".repeat(100000), { status: 502 }),
  );
  expect(result.message).toContain("502");
  expect(result.message.length).toBeLessThan(150);
});
