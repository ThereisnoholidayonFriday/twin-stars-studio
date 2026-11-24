import { afterEach, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  detectModelCapabilities,
  inferModelCapabilities,
  canUseModelFor,
} from "../server/modelCapabilities.mjs";
import { normalizeModelResult, forwardModel } from "../server/modelBridge.mjs";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const opened = [];
afterEach(async () => {
  for (const { root, service } of opened.splice(0)) {
    await service.close();
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-capabilities-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
it("recognizes actual model IDs, differentiates related variants and does not default unknown IDs to text", () => {
  for (const id of [
    "mimo-v2.6-pro",
    "mimo-v2.6-flash",
    "mimo-v2.6-pro-ultraspeed",
    "glm-5.3-flash",
    "glm-5.3-flashx",
    "gpt-6.2-astra",
  ])
    expect(inferModelCapabilities(id), id).toEqual(["text", "vision"]);
  expect(inferModelCapabilities("glm-5.3")).toEqual(["text"]);
  expect(inferModelCapabilities("glm-ocr")).toEqual(["ocr"]);
  expect(inferModelCapabilities("gpt-image-2.5-sunburst")).toEqual([
    "image",
    "edit",
  ]);
  expect(inferModelCapabilities("my-private-model")).toEqual([]);
  expect(inferModelCapabilities("gpt-4o-transcribe")).toEqual([]);
  expect(
    detectModelCapabilities({
      name: "GPT",
      modelId: "glm-ocr",
      capabilities: ["text"],
    }).capabilities,
  ).toEqual(["ocr"]);
});
it("uses provider modalities bound to the exact model and endpoint, dropping stale metadata", () => {
  const model = {
    modelId: "private-vision",
    baseUrl: "https://example.invalid/v1",
    capabilities: [],
    capabilityMetadata: {
      modelId: "private-vision",
      baseUrl: "https://example.invalid/v1/",
      input: ["text", "image"],
      output: ["text"],
    },
  };
  expect(detectModelCapabilities(model)).toEqual({
    capabilities: ["text", "vision"],
    source: "provider",
  });
  expect(detectModelCapabilities({ ...model, modelId: "other" }).source).toBe(
    "unknown",
  );
  expect(
    detectModelCapabilities({ ...model, baseUrl: "https://other.invalid/v1" })
      .source,
  ).toBe("unknown");
  expect(
    canUseModelFor({ ...model, capabilityMetadata: undefined }, "image"),
  ).toBe(true);
  expect(
    canUseModelFor({ modelId: "glm-ocr", capabilities: ["text"] }, "text"),
  ).toBe(false);
  const audioOnly = {
    ...model,
    capabilityMetadata: { ...model.capabilityMetadata, output: ["audio"] },
  };
  expect(canUseModelFor(audioOnly, "text")).toBe(false);
});
it("retains only safe model modality metadata from list responses", () => {
  const result = normalizeModelResult(
    {
      data: [
        {
          id: "private-model",
          architecture: {
            input_modalities: ["text", "image", "untrusted"],
            output_modalities: ["image"],
          },
          api_key: "do-not-retain",
        },
        { id: "plain-model" },
      ],
    },
    "models",
    "openai",
  );
  expect(
    result.models.find((m) => m.id === "private-model").modalities,
  ).toEqual({ input: ["text", "image"], output: ["image"] });
  expect(
    result.models.find((m) => m.id === "plain-model").modalities,
  ).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain("do-not-retain");
});
it("updates saved and legacy capabilities without requests, clears prior model hints, and permits explicit use of an unclassified model", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "twin-capabilities-test-"),
  );
  const f = await fixture();
  const service = createWorkflowService({ profile: root, ...f });
  opened.push({ root, service });
  const custom = {
    ...settings.models[0],
    id: "automatic",
    name: "任意昵称",
    modelId: "mimo-v2.6-flash",
    capabilities: ["text"],
  };
  let saved = await service.call("settings.save", {
    ...settings,
    models: [...settings.models, custom],
  });
  expect(saved.models.at(-1).capabilities).toEqual(["text", "vision"]);
  await fs.writeFile(
    path.join(service.store.root, "settings.json"),
    JSON.stringify({
      ...saved,
      models: saved.models.map((m) =>
        m.id === custom.id ? { ...m, capabilities: ["text"] } : m,
      ),
    }),
  );
  expect(
    (await service.call("workspace.list")).settings.models.at(-1).capabilities,
  ).toEqual(["text", "vision"]);
  saved = await service.call("settings.save", {
    ...saved,
    models: saved.models.map((m) =>
      m.id === custom.id ? { ...m, modelId: "my-private-model" } : m,
    ),
  });
  expect(saved.models.at(-1).capabilities).toEqual([]);
  expect(f.calls).toHaveLength(0);
  const gpt = { ...custom, id: "chat-gpt", modelId: "gpt-6.2-astra" };
  await service.call("settings.save", { ...saved, models: [...saved.models, gpt] });
  await expect(service.call("settings.verify", { modelId: gpt.id, capability: "image" })).rejects.toThrow("未发起服务商调用");
  expect(f.calls).toHaveLength(0);
  const p = await service.call("project.create", { name: "自动能力验收" });
  await service.call("settings.save", {
    ...saved, models: [...saved.models, gpt],
    defaults: { ...saved.defaults, analysis: custom.id },
  });
  await service.call("task.chat", {
    projectId: p.id,
    text: "你好",
  });
  await service.runner.idle(p.id);
  expect(
    f.calls.some((c) => c.action === "text" && c.model.id === custom.id),
  ).toBe(true);
});

it("blocks a known text model on the image endpoint before any network request", async () => {
  let requests = 0;
  const result = await forwardModel({
    action: "image", token: "fixture-key", prompt: "test",
    config: { modelId: "gpt-6.2-astra", protocol: "openai", baseUrl: "https://api.openai.com/v1" },
  }, async () => { requests++; throw new Error("must not request"); });
  expect(result.ok).toBe(false);
  expect(result.error).toContain("未发送请求");
  expect(requests).toBe(0);
});
