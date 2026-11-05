import { it, expect, vi, afterEach } from "vitest";
import {
  readingNotes,
  removeReadingNotes,
  verifiedReadingNotes,
} from "./readingMemory";
import type { FolderMemory } from "./folderAgent";
import type { ResourceSource } from "./projectResources";
const folder = { id: "f", name: "资料", path: "D:/资料" };
const source = (path: string): ResourceSource => ({
  folderId: "f",
  folderName: "资料",
  path,
  version: "v1",
  readAt: "2026-11-05",
  location: "第1段",
});
const memory: FolderMemory = {
  folderId: "p:f",
  modelId: "a",
  messages: [{ role: "user", content: "旧的工具内容" }],
  sources: ["a", "b"],
  notes: ["旧的全文笔记"],
  sourceRecords: [source("a"), source("b")],
  readingNotes: [
    {
      id: "a",
      text: "保修一年",
      sources: [source("a")],
      createdAt: "2026-11-04",
    },
    {
      id: "b",
      text: "品牌颜色为蓝色",
      sources: [source("b")],
      createdAt: "2026-11-05",
    },
  ],
};
afterEach(() => vi.unstubAllGlobals());
it("one changed source does not invalidate other notes or revive removed records", async () => {
  vi.stubGlobal("window", {
    studioDesktop: {
      folder: {
        tool: vi.fn(async (_id, input) => ({
          ok: true,
          sources: input.sources.map((s: ResourceSource) => ({
            ...s,
            valid: s.path === "b",
          })),
        })),
      },
    },
  });
  const notes = await verifiedReadingNotes([folder], [memory], "p", "颜色");
  expect(notes.map((n) => n.id)).toEqual(["b"]);
  const removed = removeReadingNotes({ a: memory }, new Set(["b"]));
  expect(removed.a.messages).toEqual([]);
  expect(readingNotes(removed.a).map((n) => n.id)).toEqual(["a"]);
  expect(JSON.stringify(removed)).not.toContain("品牌颜色为蓝色");
});
it("legacy notes require their full actual source set and never acquire invented provenance", async () => {
  const old = { ...memory, readingNotes: undefined };
  expect(readingNotes(old)[0].sources).toEqual(memory.sourceRecords);
  vi.stubGlobal("window", {
    studioDesktop: {
      folder: {
        tool: vi.fn(async (_id, input) => ({
          ok: true,
          sources: input.sources.map((s: ResourceSource) => ({
            ...s,
            valid: s.path === "b",
          })),
        })),
      },
    },
  });
  expect(await verifiedReadingNotes([folder], [old], "p", "颜色")).toEqual([]);
});
it("validates more than one hundred distinct sources in bounded batches", async () => {
  const tool = vi.fn(async (_id, input) => ({
    ok: true,
    sources: input.sources.map((s: ResourceSource) => ({ ...s, valid: true })),
  }));
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  const m = {
    ...memory,
    readingNotes: [
      {
        id: "many",
        text: "汇总",
        createdAt: "now",
        sources: Array.from({ length: 150 }, (_, i) => source(String(i))),
      },
    ],
  };
  expect((await verifiedReadingNotes([folder], [m], "p", "汇总")).length).toBe(
    1,
  );
  expect(tool.mock.calls.map((c) => c[1].sources.length)).toEqual([100, 50]);
});
