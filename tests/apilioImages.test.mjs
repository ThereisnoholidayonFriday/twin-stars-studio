import { describe, it, expect, vi } from "vitest";
import { buildModelRequest, forwardModel } from "../server/modelBridge.mjs";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7L8AAAAASUVORK5CYII=";
const request = (extra = {}, config = {}) => ({
  action: "image",
  token: "test-only",
  prompt: "三张参考图保持原顺序",
  size: "2048x880",
  imageResolution: "2K",
  images: [png, png, png],
  config: {
    baseUrl: "https://api.apilio.ai",
    modelId: "gemini-nano-banana-2.1-4k",
    protocol: "openai",
    ...config,
  },
  ...extra,
});
describe("Apilio Banana image contract", () => {
  it("preserves actionable configuration errors through the transport", async () => {
    const fetcher = vi.fn();
    const result = await forwardModel(
      request(
        {},
        {
          imageAdapter: "apilio-banana",
          protocol: "gemini",
        },
      ),
      fetcher,
    );
    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(400);
    expect(result.error).toContain("OpenAI 兼容协议");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("sends the screenshot's 21:9 / 2K / three references in the documented JSON fields", () => {
    const result = buildModelRequest(request());
    expect(result.url).toBe(
      "https://api.apilio.ai/v1/images/generations?async=true",
    );
    expect(JSON.parse(result.options.body)).toEqual({
      model: "gemini-nano-banana-2.1-2k",
      prompt: "三张参考图保持原顺序",
      aspect_ratio: "21:9",
      image_size: "2K",
      response_format: "b64_json",
      image: [png, png, png].map((url) => url.split(",")[1]),
    });
    expect(result.options.headers.Authorization).toBe("Bearer test-only");
  });
  it.each([
    ["1K", ""],
    ["2K", "-2k"],
    ["4K", "-4k"],
  ])("honors %s using an existing Banana 2.1 variant", (tier, suffix) => {
    const result = buildModelRequest(
      request({ imageResolution: tier, images: [] }),
    );
    const body = JSON.parse(result.options.body);
    expect(body.model).toBe(`gemini-nano-banana-2.1${suffix}`);
    expect(body.image_size).toBe(tier);
    expect(body.image).toBeUndefined();
    expect(body.size).toBeUndefined();
    expect(body.n).toBeUndefined();
  });
  it("preserves other model IDs and supports the explicit adapter", () => {
    const body = JSON.parse(
      buildModelRequest(
        request(
          {},
          {
            imageAdapter: "apilio-banana",
            modelId: "nano-banana-2",
          },
        ),
      ).options.body,
    );
    expect(body.model).toBe("nano-banana-2");
  });
  it.each(["https://example.com", "https://api.apilio.ai.example.com"])(
    "does not alter another provider %s",
    (baseUrl) => {
      const result = buildModelRequest(request({}, { baseUrl }));
      expect(result.options.body).toBeInstanceOf(FormData);
      expect(result.options.body.getAll("image[]")).toHaveLength(3);
    },
  );
  it("preserves Gemini native protocol", () => {
    const result = buildModelRequest(request({}, { protocol: "gemini" }));
    expect(result.url).toContain(":generateContent");
    expect(
      JSON.parse(result.options.body).generationConfig.imageConfig.imageSize,
    ).toBe("2K");
  });
  it("does not adapt ordinary chat or non-Banana images", () => {
    const chat = buildModelRequest(
      request({
        action: "chat",
        images: [],
        messages: [{ role: "user", content: "hi" }],
      }),
    );
    expect(chat.url).toContain("/chat/completions");
    const image = buildModelRequest(request({}, { modelId: "gpt-image-2" }));
    expect(image.options.body).toBeInstanceOf(FormData);
  });
  it("rejects an explicit adapter on other hosts and incompatible overrides", () => {
    expect(() =>
      buildModelRequest(
        request(
          {},
          { imageAdapter: "apilio-banana", baseUrl: "https://example.com" },
        ),
      ),
    ).toThrow("Apilio");
    expect(() =>
      buildModelRequest(request({}, { imagePath: "/custom" })),
    ).toThrow("自定义");
  });
  it("submits once and returns a normalized image", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: [{ b64_json: png.split(",")[1] }] }),
          { status: 200 },
        ),
    );
    const result = await forwardModel(request(), fetcher);
    expect(result.ok).toBe(true);
    expect(result.images).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("never retries a rejected image request", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { param: "aspect_ratio", message: "Invalid aspect_ratio" },
          }),
          { status: 400 },
        ),
    );
    const result = await forwardModel(request(), fetcher);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("画幅比例");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['insufficient_user_quota', '账户可用额度不足'],
    ['insufficient_token_quota', 'API Key 的可用额度不足'],
    ['insufficient_quota', '账户可用额度不足'],
  ])('classifies HTTP 403 %s as quota and does not resubmit', async (code, message) => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: {
      code, message: '预扣费额度失败, 剩余额度: 0.016394, 需要预扣费额度: 0.100000',
    } }), { status: 403 }));
    const result = await forwardModel(request(), fetcher);
    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(403);
    expect(result.error).toContain(message);
    expect(result.error).not.toContain('无访问权限');
    expect(result.providerDetail).toContain(code);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('keeps a genuine HTTP 403 permission failure distinct from quota', async () => {
    const result = await forwardModel(request(), async () => new Response(JSON.stringify({error:{code:'model_access_denied',message:'Forbidden'}}),{status:403}));
    expect(result.error).toContain('无访问权限');
    expect(result.error).not.toContain('额度不足');
  });
});
