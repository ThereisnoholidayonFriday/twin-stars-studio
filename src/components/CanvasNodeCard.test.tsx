import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactFlowProvider, type Node, type NodeProps } from "@xyflow/react";
import CanvasNodeCard from "./CanvasNodeCard";
import type { CanvasNodeData } from "../types";
function render(extra: Partial<CanvasNodeData>) {
  const props = {
    id: "result",
    selected: false,
    data: {
      kind: "result",
      label: "图片",
      url: "data:image/png;base64,AA==",
      width: 1024,
      height: 1024,
      ...extra,
    },
  } as NodeProps<Node<CanvasNodeData>>;
  return renderToStaticMarkup(
    <ReactFlowProvider>
      <CanvasNodeCard {...props} />
    </ReactFlowProvider>,
  );
}
it("shows actual dimensions alongside the request and batch counts when a provider ignores size", () => {
  const html = render({
    requestedOutput: "2048 × 2048 px",
    requestedCount: 1,
    returnedCount: 2,
    outputIndex: 1,
    outputWarning: "尺寸不符",
    stale: true,
  });
  expect(html).toContain("1024 × 1024 px");
  expect(html).toContain("目标 2048 × 2048 px");
  expect(html).toContain("本批 1/2 · 要求 1 张");
  expect(html).toContain("返回结果不符");
  expect(html).toContain("保存原图");
});
it("distinguishes previous outputs both during a new run and after replacement", () => {
  expect(render({ producerRunning: true })).toContain(
    "上次结果 · 正在生成新一批",
  );
  expect(render({ stale: true })).toContain("历史结果 · 不计入本次生成");
});
