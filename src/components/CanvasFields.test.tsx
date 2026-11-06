import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { CanvasOutputSettings, type OutputValue } from "./CanvasFields";

// Render the open popover on the server so its selected states can be checked.
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState: (initial: unknown) => react.useState(initial === false ? true : initial) };
});
vi.mock("react-dom", async importOriginal => ({
  ...await importOriginal<typeof import("react-dom")>(),
  createPortal: (children: ReactNode) => children,
}));
afterEach(() => vi.unstubAllGlobals());

function render(patch: Partial<OutputValue>, showSize = true) {
  vi.stubGlobal("document", { body: {} });
  const onChange = vi.fn();
  const html = renderToStaticMarkup(<CanvasOutputSettings
    value={{ sizeMode: "auto", resolution: "2K", ratio: "1:1", width: 1464, height: 600, count: 1, ...patch }}
    onChange={onChange} showSize={showSize}
  />);
  expect(onChange).not.toHaveBeenCalled();
  return html;
}

it("shows original image pixels without selecting Auto or a resolution tier", () => {
  for (const resolution of ["original", "2K"] as const) {
    const html = render({ sizeMode: "original", resolution });
    expect(html).toMatch(/aria-label="输出设置"[^>]*>原尺寸</);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Auto<\/button>/);
    for (const tier of ["1K", "2K", "4K"]) expect(html).toMatch(new RegExp(`<button[^>]*aria-pressed="false"[^>]*>${tier}<\\/button>`));
    expect(html).toContain("原尺寸 · 保留参考图片的实际像素");
  }
  expect(render({ sizeMode: "original", resolution: "original" }, false)).toMatch(/aria-label="输出设置"[^>]*>原尺寸</);
});

it("only highlights the actual Auto mode and chosen resolution", () => {
  const auto = render({ sizeMode: "auto", resolution: "4K" });
  expect(auto).toMatch(/aria-label="输出设置"[^>]*>Auto · 4K</);
  expect(auto).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Auto<\/button>/);
  expect(auto).toMatch(/<button[^>]*aria-pressed="true"[^>]*>4K<\/button>/);
  const legacy = render({ sizeMode: "ratio", ratio: "4:3", resolution: "original" });
  expect(legacy).toMatch(/aria-label="输出设置"[^>]*>4:3 · 原始像素</);
  expect(legacy).toMatch(/<button[^>]*aria-pressed="false"[^>]*>2K<\/button>/);
});
