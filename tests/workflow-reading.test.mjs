import { expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { readingContent, readingObservation } = require("../desktop/workflow-reading.cjs");
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");

it("preserves nested provider content and exact copy instead of reporting an empty result", () => {
  const content = {
    来源位置: { 工作表: "A+", 单元格: "B8 附近" },
    逐字文案: ["IOS/Android APP Control", "Multiple Colors Music Mode Timing Function Mic Mode"],
    尺寸: "未提供，无法确认",
  };
  expect(JSON.parse(readingContent(content, "需求.xlsx"))).toEqual(content);
  expect(readingContent("  原文\n保留  ", "来源")).toBe("  原文\n保留  ");
  expect(JSON.parse(readingContent([content, "补充文字"], "来源"))).toEqual([content, "补充文字"]);
});

it.each([undefined, null, "", "  ", {}, [], { content: [] }, { content: { value: null } }, true])(
  "rejects genuinely empty extraction %j with its exact source location",
  (value) => expect(() => readingContent(value, "需求.xlsx · A+ B8")).toThrow("需求.xlsx · A+ B8：模型未返回有效读取内容"),
);

it("preserves top-level extraction fields while keeping provider metadata out of trusted row fields", () => {
  const response = {
    source: { slide: 7 },
    text_content: { verbatim_text: "这个加粗腿脚是对的，但是夸张过头了" },
    image_content: { actual_image_visible: false },
    fileId: "untrusted-id",
    imageIds: ["untrusted-image"],
  };
  const result = readingObservation(response, "培训.pptx · 幻灯片 7");
  expect(Object.keys(result)).toEqual(["content"]);
  expect(JSON.parse(result.content)).toEqual(response);
  expect(readingObservation({ content: "正文", fileId: "untrusted" }, "来源")).toEqual({ content: "正文" });
});

it.each([
  {},
  { source: { slide: 7 }, extraction_metadata: { purpose: "training" } },
  { text_content: {}, image_content: null },
  { error: "服务错误", text_content: "不可用" },
  { status: "failed", text_content: "不可用" },
  { success: false, text_content: "不可用" },
  { content: "", text_content: "不能绕过显式空内容" },
])("does not turn an error or metadata-only response into evidence: %j", response => {
  expect(() => readingObservation(response, "培训.pptx · 幻灯片 7")).toThrow("模型未返回有效读取内容");
});

it("passes structured extraction into planning and reuses successful reads on a later analysis", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-reading-"));
  const f = await fixture();
  let reads = 0;
  const structured = { 逐字文案: ["IOS/Android APP Control"], 来源位置: "工作表 A+ · B8 附近" };
  const models = {
    ...f.models,
    async invoke(request) {
      if (request.payload.prompt?.startsWith("按原文")) {
        reads++;
        return { ok: true, text: JSON.stringify(reads === 1 ? { content: structured } : { text_content: structured, source: { slide: 7 } }) };
      }
      if (request.payload.prompt?.startsWith("任务：")) {
        expect(request.payload.prompt).toContain("IOS/Android APP Control");
        expect(request.payload.prompt).toContain("工作表 A+ · B8 附近");
      }
      return f.models.invoke(request);
    },
  };
  const service = createWorkflowService({ profile: root, ...f, models });
  try {
    await service.call("settings.save", settings);
    const p = await service.call("project.create", { name: "结构化读取验收" });
    const call = (action, input = {}) => service.call(action, { projectId: p.id, ...input });
    await call("files.import", { role: "product", files: [{ name: "产品.png", data: f.bytes.toString("base64") }] });
    await call("files.import", { role: "requirements", files: [{ name: "需求.md", data: Buffer.from("六张图，128×128").toString("base64") }] });
    for (let attempt = 0; attempt < 2; attempt++) {
      await call("task.submit", { text: "制作六张图", mode: "set" });
      await service.runner.idle(p.id);
      expect((await call("project.get")).run.state).toBe("awaiting_plan");
    }
    expect(reads).toBe(1); // Product pixels are read once; exact document text goes directly to planning.
  } finally {
    await service.close();
    if (!path.resolve(root).startsWith(path.join(os.tmpdir(), "twin-reading-"))) throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
