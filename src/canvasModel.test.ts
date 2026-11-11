import { afterEach, expect, it, vi } from "vitest";
import { makeProject } from "./data";
import {
  canvasModelPrompt,
  requestCanvasModel,
  selectCanvasModel,
  type CanvasModelInput,
} from "./canvasModel";
// @ts-expect-error The Electron bridge is a JavaScript module tested at its wire boundary.
import { buildModelRequest } from "../server/modelBridge.mjs";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const input: CanvasModelInput = {
  operation: "prompt-reverse",
  prompt: "重点分析灯光",
  language: "English",
  params: { focus: "lighting", detailLevel: "detailed", includeCopy: false },
  references: [{ url: png, name: "source" }],
  model: {
    id: "my-glm",
    name: "GLM",
    provider: "custom",
    protocol: "openai",
    baseUrl: "http://localhost:18765/v1",
    modelId: "my-vision-model",
    category: "reasoning",
    capabilities: ["text", "vision"],
    status: "unverified",
    concurrency: 1,
  },
};
const imageInput: CanvasModelInput = {
  ...input,
  operation: "generate",
  prompt: "背景改蓝色",
  count: 2,
  size: { width: 1536, height: 1024 },
  model: { ...input.model, category: "image", capabilities: ["image", "edit"] },
};
const signal = () => new AbortController().signal;
it("uses project memory for generation but keeps image observation independent of remembered style", async () => {
  const project = makeProject("shared memory");
  project.memory = {
    version: 1,
    enabled: true,
    entries: [
      { id: "m", text: "不添加品牌水印", updatedAt: new Date().toISOString() },
    ],
  };
  expect(canvasModelPrompt({ ...imageInput, project })).toContain(
    "不添加品牌水印",
  );
  expect(
    canvasModelPrompt({ ...input, project, operation: "prompt-reverse" }),
  ).not.toContain("不添加品牌水印");
  const fetcher = mock({ ok: true, images: [png], elapsedMs: 1 });
  await requestCanvasModel({ ...imageInput, count: 1, project }, signal());
  expect(JSON.stringify(body(fetcher))).toContain("不添加品牌水印");
});
it("angle reference sends actual pixels and returns a reusable angle prompt", async () => {
  const fetcher = mock({
    ok: true,
    text: "机位略低于主体，侧前方仰拍，保留顶部可见轮廓。",
    elapsedMs: 20,
  });
  const result = await requestCanvasModel(
    {
      ...input,
      operation: "angle-reference",
      prompt: "",
      language: "简体中文",
    },
    signal(),
  );
  expect(result.ok).toBe(true);
  expect(result.text).toContain("机位");
  expect(JSON.stringify(body(fetcher))).toContain(png);
  expect(
    canvasModelPrompt({ ...input, operation: "angle-reference" }),
  ).toContain("不要把透视推测说成精确焦距或角度");
  expect(
    (
      await requestCanvasModel(
        { ...input, operation: "angle-reference", references: [] },
        signal(),
      )
    ).ok,
  ).toBe(false);
});
afterEach(() => vi.unstubAllGlobals());
it("product migration sends two ordered references through the image adapter", async () => {
  const fetcher = mock({ ok: true, images: [png], elapsedMs: 20 });
  const migration = {
    ...imageInput,
    operation: "migrate" as const,
    count: 1,
    references: [
      { url: png, name: "product" },
      { url: png, name: "scene" },
    ],
  };
  const result = await requestCanvasModel(migration, signal());
  expect(result.ok).toBe(true);
  expect(body(fetcher).action).toBe("image");
  expect(body(fetcher).prompt).toContain(
    "第 1 张是产品参考，第 2 张是目标场景",
  );
  expect(body(fetcher).images).toHaveLength(2);
  expect(body(fetcher).prompt).toContain('重新照明整个产品');
  expect(body(fetcher).prompt).toContain('清除其残留轮廓和旧投影');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('product transfer applies lighting to role-based inputs, honors opt-out and keeps mask limits', () => {
  const references=[{url:png,name:'scene',role:'target'},{url:png,name:'product',role:'product'},{url:png,name:'mask',role:'mask'}];
  const prompt=canvasModelPrompt({...imageInput,operation:'migrate',references});
  expect(prompt).toContain('重新照明整个产品');
  expect(prompt).toContain('黑色区域保持不变');
  expect(prompt).toContain('图1：迁移目标画面');
  const disabled=canvasModelPrompt({...imageInput,operation:'migrate',references,params:{matchLight:false}});
  expect(disabled).toContain('已关闭匹配目标光影');
  expect(disabled).not.toContain('重新照明整个产品');
});
it("product migration rejects missing references or edit capability before sending a request", async () => {
  const fetcher = mock();
  const result = await requestCanvasModel(
    { ...imageInput, operation: "migrate", count: 1 },
    signal(),
  );
  expect(result.ok).toBe(false);
  const unsupported = await requestCanvasModel(
    {
      ...imageInput,
      operation: "migrate",
      references: [input.references[0], input.references[0]],
      model: { ...imageInput.model, capabilities: ["image"] },
    },
    signal(),
  );
  expect(unsupported.ok).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});
function mock(...results: Record<string, unknown>[]) {
  const fetcher = vi.fn(
    async () => new Response(JSON.stringify({ data: results.shift() })),
  );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
function body(fetcher: ReturnType<typeof mock>, index = 0) {
  return JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[index][1]
      .body as string,
  );
}
it("sends the real attached image and selected model through the vision wire format, and returns provider text verbatim", async () => {
  const fetcher = mock({
    ok: true,
    text: "Actual provider output #219",
    elapsedMs: 40,
  });
  const result = await requestCanvasModel(input, signal());
  const request = body(fetcher);
  expect(request.action).toBe("chat");
  expect(request.config.modelId).toBe("my-vision-model");
  expect(request.messages[0].images).toEqual([png]);
  const wire = buildModelRequest(request);
  expect(JSON.parse(wire.options.body).messages[0].content).toContainEqual({
    type: "image_url",
    image_url: { url: png },
  });
  expect(result).toMatchObject({
    ok: true,
    text: "Actual provider output #219",
    images: [],
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("generates from an original reference without requiring extra prompt text", async () => {
  const fetcher = mock({ ok: true, images: [png], elapsedMs: 20 });
  const result = await requestCanvasModel(
    { ...imageInput, prompt: "", count: 1 },
    signal(),
  );
  expect(result.ok).toBe(true);
  expect(body(fetcher).images).toEqual([png]);
  expect(body(fetcher).prompt).toContain("白边");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("carries analysis controls, requested language and user requirements into the request", () => {
  expect(canvasModelPrompt(input)).toContain("分析重点：光影与材质");
  expect(canvasModelPrompt(input)).toContain("描述深度：详细");
  expect(canvasModelPrompt(input)).toContain("不要转写");
  expect(canvasModelPrompt(input)).toContain("English");
  expect(canvasModelPrompt(input)).toContain("重点分析灯光");
  expect(
    canvasModelPrompt({ ...input, params: { includeCopy: true } }),
  ).toContain("逐字转写");
});
it.each([
  { ...input, references: [] },
  { ...input, references: Array(41).fill(input.references[0]) },
  { ...input, model: { ...input.model, status: "demo" as const } },
  { ...input, model: { ...input.model, capabilities: ["text"] } },
  { ...input, operation: "repair" as const },
])(
  "rejects invalid requests before contacting the provider: %#",
  async (candidate) => {
    const fetcher = mock();
    const result = await requestCanvasModel(candidate, signal());
    expect(result.ok).toBe(false);
    expect(result.images).toEqual([]);
    expect(result.text).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  },
);
it("routes the same multi-capability member by the requested operation", async () => {
  const multi = { ...imageInput.model, capabilities: ["text", "vision", "image", "edit", "mask"] };
  expect(selectCanvasModel([multi], "prompt-reverse")).toBe(multi);
  expect(selectCanvasModel([multi], "generate")).toBe(multi);
  const fetcher = mock({ ok: true, text: "实际识图结果" }, { ok: true, images: [png] });
  expect((await requestCanvasModel({ ...input, model: multi }, signal())).ok).toBe(true);
  expect((await requestCanvasModel({ ...imageInput, model: multi, count: 1 }, signal())).ok).toBe(true);
  expect(body(fetcher, 0).action).toBe("chat");
  expect(body(fetcher, 1).action).toBe("image");
});
it.each([
  { ok: false, error: "HTTP 401 invalid key" },
  { ok: true, text: "   " },
])(
  "does not fabricate reverse output on failure or empty responses",
  async (response) => {
    const fetcher = mock(response);
    const result = await requestCanvasModel(input, signal());
    expect(result.ok).toBe(false);
    expect(result.text).toBe("");
    expect(result.error).toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it("rewrites connected prompt text with the chosen language and preservation options", async () => {
  const fetcher = mock({ ok: true, text: "rewritten text" });
  const result = await requestCanvasModel(
    {
      ...input,
      operation: "prompt-edit",
      references: [],
      prompt: "原文 1200x800",
      params: { editMode: "translate", preserveSize: true },
    },
    signal(),
  );
  expect(body(fetcher).messages[0].content).toContain("原文 1200x800");
  expect(body(fetcher).messages[0].content).toContain("修改方式：翻译");
  expect(body(fetcher).messages[0].content).toContain("保持已有尺寸信息：是");
  expect(result.text).toBe("rewritten text");
});
it("requests each image separately, sends source bytes and size, and keeps distinct results", async () => {
  const fetcher = mock(
    { ok: true, images: ["first"] },
    { ok: true, images: ["second"] },
  );
  const result = await requestCanvasModel(imageInput, signal());
  expect(result).toMatchObject({ ok: true, images: ["first", "second"] });
  expect(fetcher).toHaveBeenCalledTimes(2);
  const request = body(fetcher);
  expect(request).toMatchObject({
    action: "image",
    size: "1536x1024",
    images: [png],
  });
  const wire = buildModelRequest(request);
  expect(wire.url).toContain("/images/edits");
  expect(wire.options.body.get("size")).toBe("1536x1024");
  expect(wire.options.body.get("image").size).toBeGreaterThan(20);
  const generation = buildModelRequest({ ...request, images: [] });
  expect(JSON.parse(generation.options.body).size).toBe("1536x1024");
});
it("reports a distinct progress index for each image across multiple template targets", async () => {
  const fetcher = mock(...['a1', 'a2', 'b1', 'b2'].map(url => ({ ok: true, images: [url] })));
  const progress: { index: number; stage: string }[] = [];
  const result = await requestCanvasModel({
    ...imageInput,
    operation: 'replicate',
    references: [
      { url: png, name: 'template-a', role: 'reference' },
      { url: png, name: 'template-b', role: 'reference' },
      { url: png, name: 'product', role: 'product' },
    ],
  }, signal(), (index, value) => progress.push({ index, stage: value.stage }));
  expect(result).toMatchObject({ ok: true, images: ['a1', 'a2', 'b1', 'b2'] });
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(progress.filter(value => value.stage === 'preparing').map(value => value.index)).toEqual([0, 1, 2, 3]);
  expect(progress.filter(value => value.stage === 'receiving').map(value => value.index)).toEqual([0, 1, 2, 3]);
  expect(body(fetcher, 0).prompt).toContain('template-a');
  expect(body(fetcher, 0).prompt).not.toContain('template-b');
  expect(body(fetcher, 2).prompt).toContain('template-b');
  expect(body(fetcher, 2).prompt).not.toContain('template-a');
  expect(body(fetcher, 2).images).toHaveLength(2);
});
it("retains a completed image but reports an incomplete batch when the next request fails", async () => {
  const fetcher = mock(
    { ok: true, images: ["first"] },
    { ok: false, error: "rate limit" },
  );
  expect(
    await requestCanvasModel({ ...imageInput, count: 4 }, signal()),
  ).toMatchObject({ ok: false, images: ["first"], error: "rate limit" });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("does not multiply provider over-delivery by the requested count", async () => {
  const fetcher = mock({ ok: true, images: ["first", "extra"] });
  const result = await requestCanvasModel(
    { ...imageInput, count: 4 },
    signal(),
  );
  expect(result).toMatchObject({ ok: false, images: ["first", "extra"] });
  expect(result.error).toContain("图片数量不符");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("rejects repeated outputs across calls and does not silently duplicate a picture", async () => {
  const fetcher = mock(
    { ok: true, images: ["same"] },
    { ok: true, images: ["same"] },
  );
  expect(await requestCanvasModel(imageInput, signal())).toMatchObject({
    ok: false,
    images: ["same"],
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("carries square 2K through the renderer and Gemini wire request", async () => {
  const fetcher = mock({ ok: true, images: [png] });
  await requestCanvasModel(
    {
      ...imageInput,
      count: 1,
      size: { width: 2048, height: 2048 },
      resolution: "2K",
      model: { ...imageInput.model, protocol: "gemini" },
    },
    signal(),
  );
  const wire = buildModelRequest(body(fetcher));
  expect(JSON.parse(wire.options.body).generationConfig.imageConfig).toEqual({
    aspectRatio: "1:1",
    imageSize: "2K",
  });
});
it("rejects invalid counts instead of silently clamping them", async () => {
  const fetcher = mock();
  expect(
    (await requestCanvasModel({ ...imageInput, count: 8 }, signal())).ok,
  ).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});
it("cancels the active request and stops additional image requests", async () => {
  const controller = new AbortController();
  const fetcher = vi.fn(async (_url, options) => {
    expect(options.signal.aborted).toBe(false);
    controller.abort();
    expect(options.signal.aborted).toBe(true);
    return new Response(
      JSON.stringify({ data: { ok: true, images: ["already-returned"] } }),
    );
  });
  vi.stubGlobal("fetch", fetcher);
  expect(await requestCanvasModel(imageInput, controller.signal)).toMatchObject(
    { ok: false, images: ["already-returned"] },
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("keeps all sixteen canvas references in the generation request", async () => {
  const fetcher = mock({ ok: true, images: [png], elapsedMs: 1 });
  const result = await requestCanvasModel(
    {
      ...imageInput,
      count: 1,
      references: Array(16).fill(input.references[0]),
    },
    signal(),
  );
  expect(result.ok).toBe(true);
  expect(body(fetcher).images).toHaveLength(16);
  expect(
    buildModelRequest(body(fetcher)).options.body.getAll("image[]"),
  ).toHaveLength(16);
});
