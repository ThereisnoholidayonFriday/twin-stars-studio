import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactFlowProvider, type Node, type NodeProps } from "@xyflow/react";
import CanvasNodeCard from "./CanvasNodeCard";
import type { CanvasNodeData } from "../types";
function render(extra: Partial<CanvasNodeData>, selected = false) {
  const props = {
    id: "result",
    selected,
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
it("keeps image cards uncluttered while providing the three named icon actions", () => {
  const html = render({ requestedOutput: "2048 × 2048 px", requestedCount: 1, returnedCount: 2, outputIndex: 1, outputWarning: "尺寸不符", stale: true }, true);
  for (const label of ['再次生成', '引用', '在画布打开']) expect(html).toContain(`aria-label="${label}"`);
  for (const label of ['1024 × 1024', '2048 × 2048', '本批', '尺寸不符', '保存原图']) expect(html).not.toContain(label);
  expect(html).toContain('react-flow__handle-left');
});
it("only exposes image actions when the canvas image is selected", () => {
  expect(render({})).not.toContain('image-result-actions');
  expect(render({}, true)).toContain('image-result-actions');
});
it("lets React Flow drag the image surface while keeping action buttons independent", () => {
  const html = render({}, true);
  expect(html).toContain('class="image-result-preview canvas-node-drag-surface"');
  expect(html).toMatch(/<div[^>]*class="image-result-preview canvas-node-drag-surface"[^>]*role="button"[^>]*tabindex="0"/);
  expect(html).not.toContain('class="image-result-preview nodrag');
  expect(html).toContain('class="image-result-actions nodrag nopan"');
  expect(html).toContain('draggable="false"');
});
it("keeps previous image results visible while new generations are running", () => {
  for (const data of [{producerRunning:true},{stale:true}]) {
    const html=render(data); expect(html).toContain('data:image/png;base64,AA==');
    expect(html).not.toContain('历史结果');
  }
});
