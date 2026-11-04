import { it, expect, vi } from "vitest";
import { forwardModel, buildModelRequest } from "../server/modelBridge.mjs";
import { describeModelRequest, describeModelResponse } from "../server/modelDiagnostics.mjs";
const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7L8AAAAASUVORK5CYII=";
const input = {
  action: "image",
  token: "private-test-key-value",
  prompt: "保留产品结构，背景改成浅灰。",
  size: "2048x880",
  imageResolution: "2K",
  images: [image, image, image],
  config: {
    baseUrl: "https://api.apilio.ai",
    modelId: "gemini-nano-banana-2.1-4k",
    protocol: "openai",
  },
};
it("captures HTTP 200 empty responses and business errors without logging bodies", async () => {
  const result = await forwardModel(input, async () => new Response(JSON.stringify({
    data: [], message: `no output ${input.prompt} ${input.token}`,
    revised_prompt: input.prompt, image,
  }), { headers: { "x-request-id": "empty-200" } }));
  expect(result.ok).toBe(false);
  expect(result.httpStatus).toBe(502); // local parsing status is distinct from upstream HTTP.
  expect(result.providerDetail).toContain("HTTP 200");
  expect(result.providerDetail).toContain("empty-200");
  expect(result.providerDetail).toContain("data:array(0)");
  for (const secret of [input.prompt, input.token, image, image.split(",")[1]])
    expect(result.providerDetail).not.toContain(secret);
});
it("summarizes nested task failures and result shape without storing generated content", () => {
  const detail = describeModelResponse({code: "success", data: {
    task_id: "known-task", status: "FAILURE", fail_reason: `quota ${input.token} ${input.prompt}`,
    data: { data: [{b64_json: image, revised_prompt: input.prompt}] },
  }}, new Response(), input);
  expect(detail).toContain("known-task");
  expect(detail).toContain("FAILURE");
  expect(detail).toContain("quota");
  expect(detail).toContain("b64_json:string(");
  for (const secret of [input.prompt, input.token, image]) expect(detail).not.toContain(secret);
});
it("records the final serialized model, parameters and ordered images without credentials or image payloads", () => {
  const request = buildModelRequest(input);
  const info = describeModelRequest(input, request);
  expect(info.requestDetails).toContain("配置模型：gemini-nano-banana-2.1-4k");
  expect(info.requestDetails).toContain("实际模型：gemini-nano-banana-2.1-2k");
  expect(info.requestDetails).toContain("21:9");
  expect(info.requestDetails).toContain("实际发送：3 张");
  expect(info.requestDetails).not.toContain(input.token);
  expect(info.requestDetails).not.toContain(image.split(",")[1]);
  expect(info.requestDetails).not.toContain(input.prompt);
  expect(info.requestPrompt).toBe(JSON.parse(request.options.body).prompt);
});
it("counts serialized references rather than assuming all input images were sent", () => {
  const request = buildModelRequest(input);
  const body = JSON.parse(request.options.body);
  body.image = body.image.slice(0, 1);
  request.options.body = JSON.stringify(body);
  expect(describeModelRequest(input, request).requestDetails).toContain(
    "输入图片：3 张 · 实际发送：1 张",
  );
});
it.each(["openai", "gemini", "anthropic", "responses"])(
  "counts %s chat image parts",
  (protocol) => {
    const chat = {
      ...input,
      action: "chat",
      images: [],
      messages: [{ role: "user", content: "看这张图", images: [image] }],
      config: { ...input.config, protocol },
    };
    const info = describeModelRequest(chat, buildModelRequest(chat));
    expect(info.requestDetails).toContain("输入图片：1 张 · 实际发送：1 张");
  },
);
it("keeps useful provider error evidence while removing echoed secrets and data", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "invalid_image",
            param: "image",
            message: `Invalid image: unable to parse base64; token=${input.token}; prompt=${input.prompt}; ${image}; https://example.com/result?api_key=hidden-secret`,
          },
        }),
        { status: 400, headers: { "x-request-id": "request-123" } },
      ),
  );
  const result = await forwardModel(input, fetcher);
  expect(result.ok).toBe(false);
  expect(result.providerDetail).toContain("unable to parse base64");
  expect(result.providerDetail).toContain("request-123");
  expect(result.requestDetails).toContain("实际发送：3 张");
  for (const value of [
    input.token,
    input.prompt,
    image,
    "hidden-secret",
    image.split(",")[1],
  ])
    expect(result.providerDetail).not.toContain(value);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("never renders upstream HTML as a provider explanation", async () => {
  const result = await forwardModel(
    input,
    async () => new Response("<html>private content</html>", { status: 502 }),
  );
  expect(result.providerDetail).toBe("服务商状态：HTTP 502");
});
it("retains details on a successful call as well as an error", async () => {
  const result = await forwardModel(
    input,
    async () =>
      new Response(
        JSON.stringify({ data: [{ b64_json: image.split(",")[1] }] }),
      ),
  );
  expect(result.ok).toBe(true);
  expect(result.requestPrompt).toBe(input.prompt);
  expect(result.requestDetails).toContain("image_size");
});
