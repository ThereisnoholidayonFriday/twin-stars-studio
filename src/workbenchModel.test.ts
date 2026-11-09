import { afterEach, expect, it, vi } from "vitest";
import { requestWorkbenchModel, workbenchModelAction } from "./workbenchModel";
import type { ModelConfig } from "./types";
import { makeProject } from "./data";
import { workbenchImageSettings } from './workbenchImageSettings';

const model: ModelConfig = {
  id: "image-model",
  name: "生成模型",
  provider: "test",
  baseUrl: "http://127.0.0.1:18765/v1",
  modelId: "qa-image",
  capabilities: ["image", "edit"],
  category: "image",
  status: "unverified",
  concurrency: 1,
};
afterEach(() => vi.unstubAllGlobals());
it("sends shared project requirements and the selected image lineage to generation without changing the current request", async () => {
  const fetcher = mockResult({
    ok: true,
    images: ["data:image/png;base64,output"],
    elapsedMs: 1,
  });
  const p = makeProject("memory");
  p.memory = {
    version: 1,
    enabled: true,
    entries: [
      {
        id: "m",
        text: "保持灯珠数量与排列",
        updatedAt: new Date().toISOString(),
      },
    ],
  };
  await requestWorkbenchModel(
    model,
    "只把背景改为蓝色",
    [],
    new AbortController().signal,
    [{ ...reference, prompt: "红色背景，保持金属质感" }],
    [],
    undefined,
    undefined,
    undefined,
    p,
  );
  const sent = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(sent.prompt).toContain("保持灯珠数量与排列");
  expect(sent.prompt).toContain("保持金属质感");
  expect(sent.prompt).toContain(
    "本次用户要求（优先于历史）：\n只把背景改为蓝色",
  );
  expect(sent.images).toEqual([reference.url]);
  expect(fetcher).toHaveBeenCalledOnce();
});
it("shows a truncated answer as partial without retrying or claiming completion", async () => {
  const fetcher = mockResult({
    ok: false,
    outputTruncated: true,
    partialText: "已完成第一部分",
    error: "回答达到单次输出长度上限，尚未完成。",
    elapsedMs: 30,
  });
  const result = await requestWorkbenchModel(
    { ...model, category: "reasoning", capabilities: ["text"] },
    "分析",
    [{ role: "user", content: "分析" }],
    new AbortController().signal,
  );
  expect(result.delivery).toBe("failed");
  expect(result.text).toContain("已完成第一部分");
  expect(result.text).toContain("未完成");
  expect(fetcher).toHaveBeenCalledOnce();
});
const reference = {
  id: "original",
  name: "原图",
  url: "data:image/png;base64,test",
  width: 1,
  height: 1,
  version: 1,
  status: "source" as const,
  origin: "import" as const,
  createdAt: "2026-10-29",
};
it("sends actual selected document text together with images and the question", async () => {
  const fetcher = mockResult({ ok: true, text: "读取完成", elapsedMs: 20 });
  await requestWorkbenchModel(
    { ...model, category: "reasoning", capabilities: ['text', 'vision'] },
    "分析",
    [{ role: "user", content: "分析" }],
    new AbortController().signal,
    [reference],
    [
      {
        id: "doc",
        name: "需求.xlsx",
        content: "红光垫长度 180 cm",
        type: "",
        size: 10,
        status: "parsed",
      },
    ],
  );
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body.messages[0].content).toContain("红光垫长度 180 cm");
  expect(body.messages[0].content).toContain("需求.xlsx");
  expect(body.messages[0].images).toEqual([reference.url]);
});
it("reads all images in bounded batches then summarizes, without silently dropping images after four", async () => {
  const fetcher = mockResult({ ok: true, text: "观察记录", elapsedMs: 20 });
  const assets = Array.from({ length: 9 }, (_, index) => ({
    ...reference,
    id: String(index),
    name: `图${index}`,
    url: `data:image/png;base64,${index}`,
  }));
  const result = await requestWorkbenchModel(
    { ...model, category: "reasoning", capabilities: ['text', 'vision'] },
    "逐一分析",
    [{ role: "user", content: "逐一分析" }],
    new AbortController().signal,
    assets,
  );
  const requests = (
    fetcher.mock.calls as unknown as [string, RequestInit][]
  ).map((call) => JSON.parse(call[1].body as string));
  expect(requests).toHaveLength(4);
  expect(
    requests.flatMap((body) =>
      body.messages.flatMap(
        (message: { images?: string[] }) => message.images || [],
      ),
    ),
  ).toEqual(assets.map((asset) => asset.url));
  expect(result.delivery).toBe("complete");
  expect(result.text).toContain("9 张图片");
});
it("stops a failed batch and retains earlier reading without claiming full completion", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: { ok: true, text: "第一批事实", elapsedMs: 20 },
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: { ok: false, error: "provider failed", elapsedMs: 20 },
        }),
      ),
    );
  vi.stubGlobal("fetch", fetcher);
  const result = await requestWorkbenchModel(
    { ...model, category: "reasoning", capabilities: ['text', 'vision'] },
    "分析",
    [{ role: "user", content: "分析" }],
    new AbortController().signal,
    Array.from({ length: 9 }, () => reference),
  );
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(result.delivery).toBe("failed");
  expect(result.text).toContain("尚未完成");
  expect(result.text).toContain("第一批事实");
});
it("sends selected original images for editing and records the new version relationship", async () => {
  const fetcher = mockResult({
    ok: true,
    images: ["data:image/png;base64,result"],
    elapsedMs: 20,
  });
  const reply = await requestWorkbenchModel(
    model,
    "换蓝色背景",
    history,
    new AbortController().signal,
    [reference],
  );
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body.images).toEqual([reference.url]);
  expect(reply.assets[0]).toMatchObject({
    parentId: "original",
    version: 2,
    referenceAssetIds: ["original"],
  });
  expect(reply.text).toContain("按引用图片修改");
});
it("attaches references only to the latest user message for vision conversation", async () => {
  const fetcher = mockResult({ ok: true, text: "I see it", elapsedMs: 20 });
  await requestWorkbenchModel(
    { ...model, category: "reasoning", capabilities: ['text', 'vision'] },
    "看图",
    [
      { role: "user", content: "earlier" },
      { role: "user", content: "看图" },
    ],
    new AbortController().signal,
    [reference],
  );
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body.messages[0].images).toBeUndefined();
  expect(body.messages[1].images).toEqual([reference.url]);
  expect(body.images).toBeUndefined();
});
const history = [{ role: "user" as const, content: "previous conversation" }];
function mockResult(data: Record<string, unknown>) {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ data })));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
it("submits an image-only model to image generation and links results to project assets", async () => {
  const fetcher = mockResult({
    ok: true,
    images: ["data:image/png;base64,test"],
    elapsedMs: 2500,
  });
  const reply = await requestWorkbenchModel(
    model,
    "一只白猫",
    history,
    new AbortController().signal,
  );
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body).toMatchObject({
    action: "image",
    prompt: "一只白猫",
    config: { modelId: "qa-image" },
  });
  expect(body.messages).toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(reply).toMatchObject({
    action: "image",
    delivery: "complete",
    latencyMs: 2500,
  });
  expect(reply.assets[0]).toMatchObject({
    origin: "workbench",
    status: "pending",
    prompt: "一只白猫",
    url: "data:image/png;base64,test",
  });
});
it("defaults a multi-capability model to chat and obeys each explicit task regardless of category", async () => {
  const multi = { ...model, capabilities: ['image', 'edit', 'text', 'vision'] };
  expect(workbenchModelAction(multi)).toBe('chat');
  for (const task of ['chat', 'vision', 'generate', 'edit'] as const) {
    const expected = task === 'generate' || task === 'edit' ? 'image' : 'chat';
    const fetcher = mockResult({ ok: true, ...(expected === 'image' ? { images: ['data:image/png;base64,result'] } : { text: '说明' }), elapsedMs: 1 });
    const reply = await requestWorkbenchModel(multi, '当前任务', history, new AbortController().signal, task === 'edit' || task === 'vision' ? [reference] : [], [], undefined, undefined, undefined, undefined, task);
    expect(reply.action).toBe(expected);
    expect(reply.delivery).toBe('complete');
    expect(JSON.parse((fetcher.mock.calls as unknown as [string, RequestInit][])[0][1].body as string).action).toBe(expected);
    expect(fetcher).toHaveBeenCalledOnce();
  }
});
it('rejects a task outside the declared capabilities before contacting the provider', async () => {
  const fetcher = mockResult({ ok: true, text: 'never sent' });
  const reply = await requestWorkbenchModel({ ...model, capabilities: ['image'] }, '你好', [], new AbortController().signal, [], [], undefined, undefined, undefined, undefined, 'chat');
  expect(reply.delivery).toBe('failed');
  expect(reply.text).toContain('文本对话');
  expect(fetcher).not.toHaveBeenCalled();
});
it('honors explicitly enabled generation settings on a multi-capability model', async () => {
  const fetcher = mockResult({ ok: true, images: ['data:image/png;base64,result'], elapsedMs: 1 });
  const result = await requestWorkbenchModel({ ...model, capabilities: ['text', 'image', 'edit'] }, '蓝色圆形', [], new AbortController().signal, [], [], undefined, undefined, workbenchImageSettings({ enabled: true }));
  expect(result.action).toBe('image'); expect(result.delivery).toBe('complete'); expect(fetcher).toHaveBeenCalledOnce();
});
it("keeps a text model on chat and preserves its history", async () => {
  const fetcher = mockResult({ ok: true, text: "回答", elapsedMs: 50 });
  const reply = await requestWorkbenchModel(
    { ...model, category: "reasoning", capabilities: ["text"] },
    "hello",
    history,
    new AbortController().signal,
  );
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body.action).toBe("chat");
  expect(body.messages).toEqual(history);
  expect(reply.text).toBe("回答");
  expect(reply.assets).toEqual([]);
});
it("does not invent image assets or retry a failed or empty generation", async () => {
  const fetcher = mockResult({
    ok: false,
    error: "HTTP 401 · 认证失败",
    elapsedMs: 13,
  });
  const reply = await requestWorkbenchModel(
    model,
    "cat",
    history,
    new AbortController().signal,
  );
  expect(reply).toMatchObject({
    delivery: "failed",
    assets: [],
    latencyMs: 13,
  });
  expect(reply.text).toContain("401");
  expect(fetcher).toHaveBeenCalledTimes(1);
  mockResult({ ok: true, images: [], elapsedMs: 20 });
  expect(
    (
      await requestWorkbenchModel(
        model,
        "cat",
        history,
        new AbortController().signal,
      )
    ).delivery,
  ).toBe("failed");
});
it("does not dispatch an already cancelled request", async () => {
  const controller = new AbortController();
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
    expect(options.signal?.aborted).toBe(true);
    throw new DOMException("cancelled", "AbortError");
  });
  vi.stubGlobal("fetch", fetcher);
  controller.abort();
  const reply = await requestWorkbenchModel(
    model,
    "cat",
    history,
    controller.signal,
  );
  expect(reply.delivery).toBe("failed");
  expect(reply.assets).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});

it('sends unpinned parent and sibling history when a child conversation invokes a text model',async()=>{
 const {normalizeProject}=await import('./projectCanvases');
 const {addConversation,patchConversation,conversationProject}=await import('./projectConversations');
 const fetcher=mockResult({ok:true,text:'已读取项目上下文',elapsedMs:1});
 let p=normalizeProject(makeProject('API上下文验收'));
 p.messages=[{id:'parent',role:'user',text:'主对话确认材质为陶瓷',time:'now'}];
 p=addConversation(p,'child-a','子对话A');p=patchConversation(p,'child-a',{messages:[{id:'sibling',role:'assistant',text:'子对话A建议米白色背景',delivery:'complete',time:'now'}]});
 p=addConversation(p,'child-b','子对话B');
 await requestWorkbenchModel({...model,category:'reasoning',capabilities:['text']},'继续',[{role:'user',content:'继续'}],new AbortController().signal,[],[],undefined,undefined,undefined,conversationProject(p,'child-b'));
 const sent=JSON.parse((fetcher.mock.calls as unknown as [string,RequestInit][])[0][1].body as string);
 const history=JSON.stringify(sent.messages);expect(history).toContain('主对话确认材质为陶瓷');expect(history).toContain('子对话A建议米白色背景');expect(fetcher).toHaveBeenCalledOnce();
});
