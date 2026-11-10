import { describe, expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import {
  createProjectExport,
  recoverState,
  resolveSize,
  validateImportedProject,
} from "./utils";
import type { Project, Task } from "./types";

const reference = { width: 1400, height: 2103 };
const defaults = { width: 1200, height: 1600 };
const projectDocument = () => ({
  format: "twin-stars-project",
  version: 1,
  project: makeProject("导入测试", "set", true),
});

describe("resolveSize: explicit choices and Auto precedence", () => {
  it("uses a valid manual size even when a prompt and reference specify other sizes", () => {
    expect(
      resolveSize(
        "画布 1200 × 1600",
        "manual",
        1080,
        1080,
        reference,
        defaults,
      ),
    ).toMatchObject({
      width: 1080,
      height: 1080,
      source: "手动设置",
      conflict: false,
    });
  });

  it("uses prompt dimensions before the uploaded reference and project defaults", () => {
    expect(
      resolveSize(
        "目标画布 1600px × 900px",
        "auto",
        1024,
        1024,
        reference,
        defaults,
      ),
    ).toMatchObject({
      width: 2048,
      height: 1152,
      source: "提示词尺寸比例 · 2K",
      conflict: false,
    });
  });

  it("uses the uploaded reference when the prompt has no dimensions", () => {
    expect(
      resolveSize(
        "柔和自然光，保留产品形态",
        "auto",
        1024,
        1024,
        reference,
        defaults,
      ),
    ).toMatchObject({ width: 1363, height: 2048, source: "第一张参考图比例 · 2K", conflict: false });
  });

  it("lets the model choose the frame when neither the prompt nor a reference supplies dimensions", () => {
    expect(
      resolveSize("自然留白", "auto", 1024, 1024, undefined, defaults),
    ).toMatchObject({ aspectRatio: 'auto', source: "模型根据提示词决定画幅 · 2K", conflict: false });
  });

  it("does not consider repeated identical dimensions a conflict", () => {
    expect(
      resolveSize(
        "目标 1200 × 1600，导出 1200x1600",
        "auto",
        1024,
        1024,
        reference,
      ).conflict,
    ).toBe(false);
  });

  it("flags two different explicit dimensions instead of silently selecting a production size", () => {
    expect(
      resolveSize(
        "主图 1200×1200；详情 1200×1600",
        "auto",
        1024,
        1024,
        reference,
      ).conflict,
    ).toBe(true);
  });

  it("validates dimensions computed from a prompt ratio", () => {
    expect(
      resolveSize("画幅比例 1:99", "auto", 1024, 1024, reference).conflict,
    ).toBe(true);
  });

  it("flags contradictory ratios in the same prompt", () => {
    expect(
      resolveSize("画幅 4:5；比例 16:9", "auto", 1024, 1024, reference)
        .conflict,
    ).toBe(true);
  });

  it("does not use project fallback dimensions to constrain Auto", () => {
    expect(
      resolveSize("自然留白", "auto", 1024, 1024, undefined, {
        width: -20,
        height: 20000,
      }).conflict,
    ).toBe(false);
  });

  it("rejects out-of-range manual dimensions", () => {
    expect(resolveSize("", "manual", 0, 20000).conflict).toBe(true);
  });
});

describe("project import: portable data without external resource loading", () => {
  it('imports a new project without a cover image', () => {
    const project = makeProject('尚无封面', 'fine', false);
    expect(validateImportedProject(createProjectExport(project)).cover).toBe('');
  });
  it("accepts an exported project while assigning a fresh project identity", () => {
    const document = projectDocument();
    const result = validateImportedProject(
      JSON.parse(JSON.stringify(document)),
    );
    expect(result.id).not.toBe(document.project.id);
    expect(result.name).toBe(document.project.name);
    expect(result.assets).toEqual(document.project.assets);
    expect(result.nodes).toEqual(document.project.nodes);
    expect(result.requirements).toEqual(document.project.requirements);
  });

  it("rejects unknown file formats and unsupported schema versions", () => {
    expect(() =>
      validateImportedProject({ ...projectDocument(), format: "other-app" }),
    ).toThrow();
    expect(() =>
      validateImportedProject({ ...projectDocument(), version: 2 }),
    ).toThrow();
  });

  it("rejects remote resource URLs in assets", () => {
    const document = projectDocument();
    document.project.assets[0].url = "https://untrusted.example/pixel.png";
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects remote resource URLs in project covers", () => {
    const document = projectDocument();
    document.project.cover = "https://untrusted.example/pixel.png";
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects remote resource URLs in canvas nodes", () => {
    const document = projectDocument();
    document.project.nodes[0].data.url = "https://untrusted.example/pixel.png";
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects remote resource URLs in editable image layers", () => {
    const document = projectDocument();
    document.project.assets[0].layers = [
      {
        id: "layer",
        type: "image",
        name: "外部图片",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        visible: true,
        src: "https://untrusted.example/pixel.png",
      },
    ];
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects malformed nested records before they can be persisted and crash rendering", () => {
    const document = projectDocument();
    document.project.requirements = [
      null,
    ] as unknown as Project["requirements"];
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("keeps valid angle settings and rejects values outside the editor range", () => {
    const document = projectDocument();
    document.project.nodes[0].data.angle = {
      mode: "camera",
      rotation: -45,
      tilt: -30,
      zoom: 100,
    };
    expect(validateImportedProject(document).nodes[0].data.angle).toEqual(
      document.project.nodes[0].data.angle,
    );
    document.project.nodes[0].data.angle = {
      mode: "camera",
      rotation: 10000,
      tilt: 0,
      zoom: 100,
    };
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects malformed tasks before they can crash state recovery", () => {
    const document = projectDocument();
    document.project.tasks = [null] as unknown as Project["tasks"];
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects unsupported project categories rather than trusting TypeScript casts", () => {
    const document = projectDocument();
    document.project.category = "unknown" as Project["category"];
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("round-trips workspace mode, source provenance, brand rules and operation-specific fields", () => {
    const document = projectDocument();
    Object.assign(document.project, {
      mode: "canvas",
      sourceProjectId: "workbench-origin",
      localSourcePath: "D:\\团队资料\\春季上新",
      brandGuidance: {
        fonts: "思源黑体",
        layout: "标题左对齐",
        icons: "线性图标",
        colors: "品牌灰与暖白",
      },
    });
    document.project.requirements[0].purpose = "首屏建立产品印象";
    Object.assign(document.project.nodes[0].data, {
      operation: "compose",
      params: {
        productAssetId: "asset-product",
        backgroundAssetId: "asset-scene",
        positionX: 30,
        matchLight: true,
      },
      outputSizeMode: "ratio",
      ratio: "4:5",
      count: 4,
    });
    const result = validateImportedProject(
      JSON.parse(JSON.stringify(createProjectExport(document.project))),
    );
    expect(result).toMatchObject({
      mode: "canvas",
      sourceProjectId: "workbench-origin",
      localSourcePath: "D:\\团队资料\\春季上新",
      brandGuidance: document.project.brandGuidance,
    });
    expect(result.requirements[0].purpose).toBe("首屏建立产品印象");
    expect(result.nodes[0].data).toEqual(document.project.nodes[0].data);
  });

  it("does not trust portable attachment storage keys and retains embedded text with relative provenance", () => {
    const document = projectDocument();
    document.project.documents = [
      {
        id: "brief",
        name: "图需.txt",
        type: "text/plain",
        size: 30,
        status: "parsed",
        content: "主图一张",
        storageKey: "unrelated-project-private-file",
        relativePath: "输入资料/图需.txt",
      },
    ];
    document.project.brandDocuments = [
      {
        id: "brand",
        name: "品牌.pdf",
        type: "application/pdf",
        size: 200,
        status: "parsed",
        storageKey: "other-workspace-brand",
        relativePath: "品牌\\品牌.pdf",
      },
    ];
    const result = validateImportedProject(document);
    expect(result.documents[0]).toMatchObject({
      content: "主图一张",
      status: "parsed",
      relativePath: "输入资料/图需.txt",
    });
    expect(result.documents[0]).not.toHaveProperty("storageKey");
    expect(result.brandDocuments?.[0]).toMatchObject({
      name: "品牌.pdf",
      status: "attached",
      relativePath: "品牌\\品牌.pdf",
    });
    expect(result.brandDocuments?.[0]).not.toHaveProperty("storageKey");
    expect(result.messages.at(-1)?.text).toContain("2 份文档");
    expect(result.messages.at(-1)?.text).toContain("重新上传");
    expect(document.project.documents[0].storageKey).toBe(
      "unrelated-project-private-file",
    );
    expect(document.project.brandDocuments[0].status).toBe("parsed");
  });

  it("exports no machine-local attachment keys and leaves the current project untouched", () => {
    const document = projectDocument();
    document.project.documents = [
      {
        id: "binary",
        name: "图需.docx",
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: 30,
        status: "attached",
        storageKey: "db-key",
      },
    ];
    document.project.brandDocuments = [
      {
        id: "brand",
        name: "字体规范.txt",
        type: "text/plain",
        size: 20,
        status: "parsed",
        content: "思源黑体",
        storageKey: "font-key",
      },
    ];
    const exported = createProjectExport(document.project);
    expect(JSON.stringify(exported)).not.toContain('"storageKey"');
    expect(exported.project.brandDocuments?.[0].content).toBe("思源黑体");
    expect(exported.attachmentNotice).toContain("2 份");
    expect(exported.missingOriginals).toEqual([{ id: 'binary', name: '图需.docx' }, { id: 'brand', name: '字体规范.txt' }]);
    expect(document.project.documents[0].storageKey).toBe("db-key");
    expect(validateImportedProject(exported).brandDocuments?.[0].content).toBe(
      "思源黑体",
    );
  });

  it("accepts legacy projects without optional mode or brand fields", () => {
    const document = projectDocument();
    delete document.project.mode;
    delete document.project.brandDocuments;
    delete document.project.brandGuidance;
    const result = validateImportedProject(document);
    expect(result.mode).toBeUndefined();
    expect(result.brandDocuments).toBeUndefined();
    expect(result.brandRules).toBe(document.project.brandRules);
  });

  it("rejects malformed optional project fields and partial brand guidance", () => {
    for (const fields of [
      { mode: "website" },
      { sourceProjectId: 7 },
      { localSourcePath: { path: "D:/资料" } },
      { localSourcePath: "D:/资料\u0000file" },
      { brandGuidance: { fonts: "字体" } },
      { brandDocuments: null },
    ]) {
      const document = projectDocument();
      Object.assign(document.project, fields);
      expect(() => validateImportedProject(document)).toThrow();
    }
  });

  it("validates brand attachments and rejects absolute or traversal relative paths", () => {
    for (const relativePath of [
      "../secret.pdf",
      "资料/../../secret.pdf",
      "C:\\secret.pdf",
      "\\\\server\\share\\file.pdf",
      "/absolute.pdf",
    ]) {
      const document = projectDocument();
      document.project.brandDocuments = [
        {
          id: "brand",
          name: "品牌.pdf",
          type: "application/pdf",
          size: 20,
          status: "attached",
          relativePath,
        },
      ];
      expect(() => validateImportedProject(document)).toThrow();
    }
    const document = projectDocument();
    document.project.brandDocuments = [
      null,
    ] as unknown as Project["brandDocuments"];
    expect(() => validateImportedProject(document)).toThrow();
  });

  it("rejects non-scalar operation params and fractional output count", () => {
    for (const values of [
      { params: { model: { nested: true } } },
      { params: { strength: Infinity } },
      { count: 1.5 },
      { count: 17 },
      { outputSizeMode: "invalid" },
    ]) {
      const document = projectDocument();
      Object.assign(document.project.nodes[0].data, values);
      expect(() => validateImportedProject(document)).toThrow();
    }
    const document = projectDocument();
    document.project.requirements[0].purpose = [] as unknown as string;
    expect(() => validateImportedProject(document)).toThrow();
  });
});

describe("state recovery", () => {
  it("pauses unfinished tasks without resetting attempts, output identities, or completed work", () => {
    const state = initialState();
    state.projects = [makeProject("恢复测试")];
    const task = (
      id: string,
      status: Task["status"],
      progress: number,
    ): Task => ({
      id,
      status,
      progress,
      name: id,
      attempts: 2,
      assetId: `${id}-asset`,
    });
    state.projects[0].tasks = [
      task("running", "running", 42),
      task("queued", "queued", 0),
      task("done", "completed", 100),
      task("failed", "failed", 30),
    ];
    const recovered = recoverState(state);
    expect(recovered.projects[0].tasks[0]).toMatchObject({
      status: "paused",
      progress: 42,
      attempts: 2,
      assetId: "running-asset",
    });
    expect(recovered.projects[0].tasks[1]).toMatchObject({
      status: "paused",
      progress: 0,
      attempts: 2,
    });
    expect(recovered.projects[0].tasks[2]).toEqual(state.projects[0].tasks[2]);
    expect(recovered.projects[0].tasks[3]).toEqual(state.projects[0].tasks[3]);
    expect(state.projects[0].tasks[0].status).toBe("running");
    expect(state.projects[0].tasks[1].status).toBe("queued");
  });
});

it('preserves optional material roles through export and rejects unknown roles',()=>{const project=makeProject('资料用途','fine');project.documents=[{id:'doc',name:'需求.txt',type:'text/plain',size:2,status:'parsed',content:'要求',materialRole:'requirements'}];const imported=validateImportedProject(createProjectExport(project));expect(imported.documents[0].materialRole).toBe('requirements');const bad=JSON.parse(JSON.stringify(createProjectExport(project)));bad.project.documents[0].materialRole='instructions';expect(()=>validateImportedProject(bad)).toThrow();});
