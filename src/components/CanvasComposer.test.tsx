import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactFlowProvider } from "@xyflow/react";
import CanvasComposer, { type CanvasComposerProps } from "./CanvasComposer";
import { createOperationParams } from "../canvasOperations";

function render(patch: Partial<CanvasComposerProps> = {}) {
  const noop = () => {};
  const props: CanvasComposerProps = {
    operation: "generate",
    value: { prompt: "", modelId: "image", language: "简体中文", params: createOperationParams("generate"), sizeMode: "auto", ratio: "1:1", width: 1024, height: 1024, resolution: "2K", count: 1 },
    refs: [],
    models: [{ id: "image", name: "Image", provider: "custom", protocol: "openai", baseUrl: "https://example.test", modelId: "image", category: "image", capabilities: ["image", "edit"], status: "unverified", concurrency: 1 }],
    onChange: noop, onOperationChange: noop, onSubmit: noop, onImportImages: noop,
    onImportAttachment: noop, onEditReference: noop, onAngleReference: noop, onDetail: noop,
    ...patch,
  };
  return renderToStaticMarkup(<ReactFlowProvider><CanvasComposer {...props}/></ReactFlowProvider>);
}

it("uses a connected text prompt without requiring duplicate composer text or exposing operation switching", () => {
  const html = render({ connectedPrompt: "输出 1464×600 的完整商业横幅" });
  expect(html).toContain("已连接文本提示词");
  expect(html).toContain('aria-label="生成图片" title="生成图片"');
  expect(html).not.toMatch(/aria-label="生成图片"[^>]*disabled/);
  expect(html).not.toContain("cc-operation-trigger");
  expect(html).not.toContain("选择创作功能");
});

it("shows the detail page settings and separate image roles without an extra planning action", () => {
  const html = render({ operation: "detail", referenceRoles: { product: [], reference: [] } });
  for (const name of ["产品名称", "销售平台", "计划图片数量", "图内文字", "语种", "模特设置", "字体风格", "色彩节奏", "详情页比例", "详情页画质", "上传产品身份参考", "上传风格参考"]) {
    expect(html).toContain(`aria-label="${name}"`);
  }
  expect(html).not.toContain("图需策划");
  expect(html).not.toContain("AI 策划");
});
