import { afterEach, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  buildModelRequest,
  forwardModel,
  modelBaseUrl,
  normalizeModelResult,
} from "../server/modelBridge.mjs";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const config = {
  id: "ocr-test",
  name: "文档识别",
  modelId: "glm-ocr",
  baseUrl: "https://open.bigmodel.cn/api/paas/v4",
  protocol: "openai",
  capabilities: ["text"],
  concurrency: 1,
};
const source = "data:image/png;base64,aGVsbG8=";
const cleanups = [];
afterEach(async () => {
  for (const { root, service } of cleanups.splice(0)) {
    await service.close();
    if (
      !path.resolve(root).startsWith(path.join(os.tmpdir(), "twin-ocr-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
it("uses the dedicated OCR contract and never sends OCR to chat or image routes", () => {
  const request = buildModelRequest({
    config,
    token: "fixture-key",
    action: "ocr",
    file: source,
  });
  expect(request.url).toBe(config.baseUrl + "/layout_parsing");
  expect(request.options.headers.Authorization).toBe("fixture-key");
  expect(JSON.parse(request.options.body)).toEqual({
    model: "glm-ocr",
    file: source,
  });
  expect(
    JSON.parse(
      buildModelRequest({
        config: { ...config, modelId: "GLM-OCR" },
        token: "fixture-key",
        action: "ocr",
        file: source,
      }).options.body,
    ).model,
  ).toBe("glm-ocr");
  expect(modelBaseUrl(request.url)).toBe(config.baseUrl);
  for (const action of ["chat", "image"])
    expect(() =>
      buildModelRequest({
        config,
        token: "fixture-key",
        action,
        prompt: "test",
        messages: [{ role: "user", content: "test" }],
      }),
    ).toThrow("文字识别模型");
  expect(() =>
    buildModelRequest({
      config: { ...config, baseUrl: "https://wrong.example/v1" },
      token: "fixture-key",
      action: "ocr",
      file: source,
    }),
  ).toThrow("智谱官方地址");
});
it("keeps discovery read-only when the provider omits a manually configured OCR model", async () => {
  const fetcher = vi.fn(
    async () => new Response(JSON.stringify({ data: [{ id: "glm-5" }] })),
  );
  const result = await forwardModel(
    { config, token: "fixture-key", action: "connection" },
    fetcher,
  );
  expect(result.modelAvailable).toBe(false);
  expect(result.error).toContain("不会列出全部");
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][1].method).toBe("GET");
  expect(config.modelId).toBe("glm-ocr");
});
it("normalizes dedicated OCR text and rejects malformed responses without leaking credentials", async () => {
  expect(
    normalizeModelResult({ md_results: " # 图需\n六张图片 " }, "ocr", "openai")
      .text,
  ).toBe("# 图需\n六张图片");
  expect(
    normalizeModelResult(
      { layout_details: [[{ content: "第一行" }, { content: "第二行" }]] },
      "ocr",
      "openai",
    ).text,
  ).toBe("第一行\n第二行");
  expect(() => normalizeModelResult({}, "ocr", "openai")).toThrow("版面信息");
  const result = await forwardModel(
    { config, token: "fixture-secret", action: "ocr", file: source },
    async () => new Response(JSON.stringify({ md_results: "OCR 2026" })),
  );
  expect(result.ok).toBe(true);
  expect(result.text).toBe("OCR 2026");
  expect(JSON.stringify(result)).not.toContain("fixture-secret");
});
it("runs document OCR only after task submission, retains product vision, and freezes OCR settings", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-ocr-test-"));
  const f = await fixture();
  const ocrCalls = [];
  const models = {
    ...f.models,
    async invoke(request) {
      if (request.action === "ocr") {
        ocrCalls.push(request);
        return {
          ok: true,
          text:
            request.projectId === "capability-check"
              ? "Twin Stars OCR 2026"
              : "六张图片，128 × 128，绿色，无图内文字。",
        };
      }
      return f.models.invoke(request);
    },
  };
  const service = createWorkflowService({ profile: root, ...f, models });
  cleanups.push({ root, service });
  const saved = await service.call("settings.save", {
    ...settings,
    models: [...settings.models, config],
    defaults: { ...settings.defaults, ocr: config.id },
  });
  expect(saved.models.at(-1).capabilities).toEqual(["ocr"]);
  await fs.writeFile(
    path.join(service.store.root, "settings.json"),
    JSON.stringify({
      ...saved,
      models: saved.models.map((m) =>
        m.id === config.id
          ? { ...m, modelId: "GLM-OCR", capabilities: ["text"] }
          : m,
      ),
    }),
  );
  const reloaded = (await service.call("workspace.list")).settings.models.find(
    (m) => m.id === config.id,
  );
  expect(reloaded.modelId).toBe("glm-ocr");
  expect(reloaded.capabilities).toEqual(["ocr"]);
  const verification = await service.call("settings.verify", {
    modelId: config.id,
    capability: "ocr",
  });
  expect(verification.passed).toBe(true);
  expect(ocrCalls).toHaveLength(1);
  expect(ocrCalls[0].payload.file).toMatch(/^data:image\/png;base64,/);
  ocrCalls.length = 0;
  const p = await service.call("project.create", { name: "扫描图需 OCR 验收" });
  for (const [role, name] of [
    ["product", "产品.png"],
    ["requirements", "扫描图需.png"],
  ])
    await service.call("files.import", {
      projectId: p.id,
      role,
      files: [{ name, data: f.bytes.toString("base64") }],
    });
  expect(ocrCalls).toHaveLength(0);
  await service.call("task.submit", {
    projectId: p.id,
    text: "制作六张图",
    mode: "set",
  });
  await service.runner.idle(p.id);
  const result = await service.call("project.get", { projectId: p.id });
  expect(result.run.state).toBe("awaiting_plan");
  expect(ocrCalls).toHaveLength(1);
  expect(result.run.modelConfigs.reading.id).toBe(config.id);
  expect(
    f.calls.some((c) => c.action === "text" && c.payload.images?.length),
  ).toBe(true);
  expect(
    f.calls.some(
      (c) =>
        c.payload.prompt?.includes("以下为 OCR 转写") &&
        !c.payload.images?.length,
    ),
  ).toBe(true);
  await service.call("settings.save", {
    ...saved,
    defaults: { ...saved.defaults, reading: "" },
  });
  expect(
    (await service.call("project.get", { projectId: p.id })).run.modelConfigs
      .reading.id,
  ).toBe(config.id);
});
