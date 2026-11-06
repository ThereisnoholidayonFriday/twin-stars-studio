import { describe, it, expect } from "vitest";
import { initialState, makeProject } from "./data";
import { addCanvas, canvasProject, normalizeProject } from "./projectCanvases";
import {
  createPromptEntry,
  savePromptEntry,
  libraryEntries,
  exportPromptEntries,
  importPromptEntries,
  promptFromNode,
  usePromptOnCanvas,
} from "./promptLibrary";

describe("portable prompt collections", () => {
  it("keeps templates separate from captured results, and supports local edit, favorite and recovery", () => {
    let state = initialState();
    const entry = createPromptEntry({
      title: "逆光椅子",
      prompt: "完整\n中文提示词",
      tags: ["椅子"],
      category: "家居",
    });
    state = savePromptEntry(state, entry);
    expect(
      libraryEntries(state).filter((e) => e.kind === "template"),
    ).toHaveLength(3);
    state = savePromptEntry(state, {
      ...entry,
      favorite: true,
      deletedAt: "2026-11-06",
    });
    expect(libraryEntries(state).find((e) => e.id === entry.id)).toMatchObject({
      favorite: true,
      deletedAt: "2026-11-06",
    });
    state = savePromptEntry(state, { ...entry, deletedAt: undefined });
    expect(libraryEntries(state).filter((e) => e.id === entry.id)).toHaveLength(
      1,
    );
  });
  it("imports Prompt Vault cards without executing paths or treating arbitrary fields as configuration", () => {
    const card = {
      prompt: "椅子实拍",
      negativePrompt: "水印",
      sourceTool: "Lovart",
      pageUrl: "https://example.com/art",
      category: "摄影",
      tags: '["光影","木材"]',
      imageFile: "C:\\private\\secret.png",
      apiKey: "not-a-setting",
      __proto__: { polluted: true },
    };
    const result = importPromptEntries(
      JSON.stringify({ cards: [card, card] }),
      [],
    );
    expect(result.entries).toHaveLength(1);
    expect(result.skipped).toBe(1);
    expect(result.entries[0]).toMatchObject({
      prompt: card.prompt,
      negativePrompt: "水印",
      tags: ["光影", "木材"],
      preview: "",
      sourceUrl: card.pageUrl,
    });
    expect(result.entries[0]).not.toHaveProperty("apiKey");
  });
  it("exports complete text with metadata and round trips embedded references", () => {
    const entry = createPromptEntry({
      title: "完整模板",
      kind: "template",
      prompt: "第一行\n第二行",
      negativePrompt: "不要水印",
      notes: "审核过",
      preview: "data:image/png;base64,YQ==",
      sourceUrl: "https://example.com",
      tags: ["纸张"],
    });
    const json = exportPromptEntries([entry], "json");
    expect(importPromptEntries(json, []).entries[0]).toMatchObject({
      kind: "template",
      prompt: entry.prompt,
      negativePrompt: entry.negativePrompt,
      preview: entry.preview,
      tags: entry.tags,
    });
    for (const format of ["md", "txt"] as const) {
      const text = exportPromptEntries([entry], format);
      expect(text).toContain(entry.prompt);
      expect(text).toContain(entry.negativePrompt);
      expect(text).toContain(entry.sourceUrl);
    }
  });
  it("rejects malformed batches atomically and rejects unsafe image/URL schemes", () => {
    const existing = [createPromptEntry({ title: "旧", prompt: "旧" })];
    expect(() =>
      importPromptEntries('[{"prompt":"新"},{"prompt":false}]', existing),
    ).toThrow("第 2 条");
    expect(existing).toHaveLength(1);
    const row = importPromptEntries(
      JSON.stringify([
        {
          prompt: "安全",
          sourceUrl: "javascript:alert(1)",
          preview: "data:image/svg+xml,<svg/>",
        },
      ]),
      [],
    ).entries[0];
    expect(row.sourceUrl).toBe("");
    expect(row.preview).toBe("");
  });
  it("captures actual generated text and provenance, and adds reusable nodes to the selected child canvas only", () => {
    let project = normalizeProject(makeProject("设计项目"));
    project = addCanvas(project, "child", "试稿");
    const child = canvasProject(project, "child");
    child.nodes = [
      {
        id: "result",
        position: { x: 0, y: 0 },
        data: {
          kind: "prompt",
          label: "反推结果",
          prompt: "精确的结果",
          generatedByModelId: "vision",
        },
      },
    ];
    const entry = promptFromNode(child, "result");
    expect(entry.source).toMatchObject({
      canvasId: "child",
      nodeId: "result",
      modelId: "vision",
    });
    const state = { ...initialState(), projects: [project] };
    const next = usePromptOnCanvas(state, entry, project.id);
    expect(next.view).toBe("canvas");
    expect(next.projects[0].nodes).toEqual(project.nodes);
    expect(
      canvasProject(next.projects[0], "child").nodes.at(-1)?.data,
    ).toMatchObject({ kind: "prompt", prompt: "精确的结果" });
    const template = usePromptOnCanvas(
      next,
      { ...entry, kind: "template" },
      project.id,
    );
    expect(
      canvasProject(template.projects[0], "child").nodes.at(-1)?.data,
    ).toMatchObject({ kind: "generate", operation: "prompt-reverse" });
  });
});
