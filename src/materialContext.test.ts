import { it, expect } from "vitest";
import {
  localFolderPath,
  materialContext,
  materialRequestCount,
} from "./materialContext";
it("recognizes a pasted Windows folder without treating prose or URLs as local paths", () => {
  expect(
    localFolderPath('"d:\\Documents\\2026-10月项目\\RZ-010红光垫02"'),
  ).toBe("d:\\Documents\\2026-10月项目\\RZ-010红光垫02");
  expect(localFolderPath("读取 D:\\test")).toBeNull();
  expect(localFolderPath("https://example.com")).toBeNull();
});
it("exposes only selected parsed content and refuses oversized context rather than silently losing files", () => {
  const file = {
    id: "1",
    name: "需求.txt",
    type: "text/plain",
    size: 10,
    status: "parsed" as const,
    content: "主体居中",
  };
  expect(materialContext([file])).toContain("主体居中");
  expect(materialContext([{ ...file, status: "attached" }])).toBe("");
  expect(() =>
    materialContext([{ ...file, content: "x".repeat(48000) }]),
  ).toThrow("48000");
  expect(materialRequestCount(104)).toBe(27);
});
