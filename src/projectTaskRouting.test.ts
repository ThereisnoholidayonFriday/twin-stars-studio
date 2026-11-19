import { afterEach, expect, it, vi } from "vitest";
import {
  explicitTaskIntent,
  parseTaskDecision,
  routeProjectTask,
} from "./projectTaskRouting";
import { projectMemberIds } from "./projectMembers";
import { makeProject } from "./data";
import type { ModelConfig } from "./types";
const chat: ModelConfig = {
  id: "chat",
  name: "分析师",
  provider: "test",
  baseUrl: "http://localhost/v1",
  modelId: "chat",
  capabilities: ["text", "vision"],
  category: "reasoning",
  status: "unverified",
  concurrency: 1,
};
const image: ModelConfig = {
  ...chat,
  id: "image",
  name: "画师",
  modelId: "image",
  capabilities: ["image", "edit"],
  category: "image",
};
const project = {
  ...makeProject("routing"),
  messages: [],
  participantModelIds: [chat.id, image.id],
};
const route = (text: string, imageCount = 0, extra = {}) =>
  routeProjectTask({
    text,
    imageCount,
    project,
    models: [chat, image],
    personas: [],
    signal: new AbortController().signal,
    ...extra,
  });
afterEach(() => vi.unstubAllGlobals());
it('never executes images when the current request explicitly asks for discussion, even with image mode selected', async () => {
  expect((await route('先分析不要生图', 1, { mode: 'image' }))[0].task).toBe('vision');
});
it('uses the coordinator role assignment while honoring an explicit member mention', async () => {
  const second = { ...chat, id: 'second', name: '第二分析师' };
  const managed = { ...project, participantModelIds: ['chat', 'second', 'image'], coordinator: { analysisModelId: 'second' } };
  expect((await route('分析需求', 0, { project: managed, models: [chat, second, image], mode: 'chat' }))[0].modelId).toBe('second');
  expect((await route('@分析师 分析需求', 0, { project: managed, models: [chat, second, image], mode: 'chat' }))[0].modelId).toBe('chat');
  await expect(route('分析需求', 0, { project: { ...managed, coordinator: { analysisModelId: 'missing' } }, models: [chat, second, image], mode: 'chat' })).rejects.toThrow('指定的成员不可用');
});
it("honors the composer image switch without semantic planning calls", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect((await route("生成一张海报", 0, { mode: "chat" }))[0].task).toBe(
    "chat",
  );
  expect(
    (await route("柔和光线，白色背景", 0, { mode: "image" }))[0].task,
  ).toBe("generate");
  expect(
    (await route("柔和光线，白色背景", 1, { mode: "image" }))[0].task,
  ).toBe("edit");
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([
  ["帮我生成一张猫的图片", 0, "generate"],
  ["把背景改成蓝色", 1, "edit"],
  ["先分析这张产品图，然后生成一张海报", 1, "analyze-generate"],
  ["分析图片优缺点", 1, "chat"],
  ["帮我写一段生图提示词", 0, "chat"],
  ["不要生成图片，先讨论", 0, "chat"],
  ["如何生成一张海报？", 0, "chat"],
  ["解释为什么图片生成失败", 0, "chat"],
  ["解释生成图片的原理", 0, "chat"],
  ["生成一张柔和光线产品图", 0, "generate"],
  ["edit this text", 0, undefined],
  ["Generate a picture of a cat", 0, "generate"],
  ["Don't generate an image", 0, "chat"],
  ["换一种感觉", 1, undefined],
  ["生成一段文案", 0, undefined],
])(
  "routes decisive instructions without executing questions: %s",
  (text, count, expected) => {
    expect(explicitTaskIntent(String(text), Number(count))).toBe(expected);
  },
);
it("uses only one capable project member by default and does not call a planner for clear tasks", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect((await route("分析产品"))[0].modelId).toBe("chat");
  expect((await route("生成一张海报"))[0].modelId).toBe("image");
  expect(await route("分析产品")).toHaveLength(1);
  expect(fetcher).not.toHaveBeenCalled();
});
it("creates ordered dependent tasks for analysis followed by generation", async () => {
  const result = await route("先分析产品，再生成一张海报", 1);
  expect(result.map((s) => s.task)).toEqual(["vision", "edit"]);
  expect(result[1].dependsOnPrevious).toBe(true);
});
it("honors explicit empty membership and never falls back to global models", async () => {
  await expect(
    route("生成一张海报", 0, {
      project: { ...project, participantModelIds: [] },
    }),
  ).rejects.toThrow("项目成员");
  await expect(
    route("生成一张海报", 0, {
      project: { ...project, participantModelIds: [chat.id] },
    }),
  ).rejects.toThrow("图片生成");
});
it("does not silently replace an explicitly mentioned incapable or external member", async () => {
  await expect(route("@分析师 生成一张海报")).rejects.toThrow("指定成员");
  await expect(
    route("@画师 生成一张海报", 0, {
      project: { ...project, participantModelIds: [chat.id] },
    }),
  ).rejects.toThrow("尚未加入");
});
it("requires actual input images and edit capability", async () => {
  await expect(route("把背景改成白色")).rejects.toThrow("引用");
  await expect(
    route("把背景改成白色", 1, {
      models: [chat, { ...image, capabilities: ["image"] }],
    }),
  ).rejects.toThrow("参考图编辑");
});
it("requires vision for image discussion", async () => {
  await expect(
    route("分析图片", 1, {
      models: [{ ...chat, capabilities: ["text"] }, image],
    }),
  ).rejects.toThrow("看图分析");
});
it("semantic routing uses the project reasoning member, bounded history and no generation request", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          data: { ok: true, text: '{"intent":"edit","clarification":""}' },
        }),
        { headers: { "content-type": "application/json" } },
      ),
  );
  vi.stubGlobal("fetch", fetcher);
  const result = await route("换一种感觉", 1);
  expect(result[0].modelId).toBe("image");
  expect(fetcher).toHaveBeenCalledOnce();
  const body = JSON.parse(
    (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1]
      .body as string,
  );
  expect(body.action).toBe("chat");
  expect(body.config.id).toBe("chat");
});
it("rejects invalid planner output and preserves clarification", async () => {
  expect(() => parseTaskDecision('{"intent":"execute_shell"}')).toThrow("无效");
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              ok: true,
              text: '{"intent":"chat","clarification":"你想改颜色还是构图？"}',
            },
          }),
        ),
    ),
  );
  await expect(route("换一种感觉", 1)).rejects.toThrow("颜色");
});
it("keeps legacy saved choices, while an explicitly cleared list stays empty", () => {
  expect(
    projectMemberIds({ activeChatModelId: "chat", generationModelId: "image" }),
  ).toEqual(["chat", "image"]);
  expect(
    projectMemberIds({ activeChatModelId: "chat", participantModelIds: [] }),
  ).toEqual([]);
});
