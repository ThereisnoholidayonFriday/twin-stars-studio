import { expect, it } from "vitest";
import { makeProject as baseProject } from "./data";
import { createProjectCopy } from "./projectMode";
import { validateImportedProject } from "./utils";
import {
  activeMemoryEntries,
  buildProjectContext,
  estimatedTokens,
  historyDigest,
  imageReferenceContext,
  projectConversation,
  projectMemory,
  rememberMessage,
  resolveFollowupImages,
  validProjectMemory,
} from "./projectMemory";
import type { Asset, Message } from "./types";

const makeProject = (name: string) => ({
  ...baseProject(name),
  cover: "/images/chair.jpg",
});
const message = (
  id: number,
  text = `讨论消息 ${id}`,
  role = "user",
): Message => ({
  id: String(id),
  text,
  role,
  delivery: "complete",
  time: new Date(1700000000000 + id * 1000).toISOString(),
});
const asset = (id: string): Asset => ({
  id,
  name: id,
  url: `https://example.test/${id}.png`,
  width: 100,
  height: 100,
  origin: "import",
  status: "source",
  version: 1,
  createdAt: new Date().toISOString(),
});

it("opens legacy projects without migration and persists memory through export/import JSON", () => {
  const p = makeProject("legacy");
  expect(projectMemory(p).entries).toEqual([]);
  p.messages = [message(1, "禁止添加文字")];
  p.memory = rememberMessage(p, "workbench", "1");
  const restored = validateImportedProject(
    JSON.parse(
      JSON.stringify({ format: "twin-stars-project", version: 1, project: p }),
    ),
  );
  expect(buildProjectContext(restored, "继续", "image")).toContain(
    "禁止添加文字",
  );
});
it("shares completed conversation among members and both views, excluding pending/failed/deleted", () => {
  const p = makeProject("shared");
  p.messages = [
    message(1, "产品长 180cm"),
    message(2, "成员甲的设计方案", "actor-a"),
    { ...message(3, "不应读取pending", "actor-b"), delivery: "pending" },
    { ...message(4, "不应读取failed", "actor-b"), delivery: "failed" },
    { ...message(5, "不应读取deleted"), deletedAt: new Date().toISOString() },
  ];
  p.canvasChat = [
    {
      id: "canvas",
      role: "user",
      content: "保持柔和侧光",
      time: new Date().toISOString(),
    },
  ];
  const context = buildProjectContext(p, "继续");
  expect(context).toContain("产品长 180cm");
  expect(context).toContain("成员甲的设计方案");
  expect(context).toContain("保持柔和侧光");
  expect(context).not.toContain("不应读取");
});
it("retrieves an early matching instruction outside the recent history and digest windows", () => {
  const p = makeProject("long");
  p.messages = Array.from({ length: 90 }, (_, i) =>
    message(
      i,
      i === 1 ? "灯珠阵列应保持原始排列，不能增加数量" : `讨论无关场景 ${i}`,
    ),
  );
  expect(historyDigest(p)).not.toContain("灯珠阵列");
  expect(buildProjectContext(p, "灯珠阵列保持什么排列？")).toContain(
    "不能增加数量",
  );
  p.messages[1].deletedAt = new Date().toISOString();
  expect(buildProjectContext(p, "灯珠阵列")).not.toContain("不能增加数量");
});
it("automatically deactivates source-linked memory after deletion or correction, restores on undo", () => {
  const p = makeProject("source");
  p.messages = [message(1, "旧要求")];
  p.memory = rememberMessage(p, "workbench", "1");
  p.messages[0].deletedAt = new Date().toISOString();
  expect(activeMemoryEntries(p)).toHaveLength(0);
  expect(buildProjectContext(p, "继续")).not.toContain("旧要求");
  delete p.messages[0].deletedAt;
  expect(activeMemoryEntries(p)).toHaveLength(1);
  p.messages[0].text = "新要求";
  expect(activeMemoryEntries(p)).toHaveLength(0);
  expect(buildProjectContext(p, "继续")).not.toContain("旧要求");
});
it("does not leak project memory or readings into another project or a deliberate copy", () => {
  const a = makeProject("A"),
    b = makeProject("B");
  a.messages = [message(1, "A 项目私有要求")];
  a.memory = rememberMessage(a, "workbench", "1");
  a.folderMemories = {
    m: {
      folderId: a.id,
      modelId: "m",
      messages: [],
      sources: [],
      notes: ["阅读笔记 A"],
    },
  };
  a.canvasChat = [
    {
      id: "c",
      content: "画布 A",
      role: "user",
      time: new Date().toISOString(),
    },
  ];
  expect(buildProjectContext(b, "继续")).not.toContain("A 项目");
  const copy = createProjectCopy(a, "canvas");
  expect(copy.folderMemories).toBeUndefined();
  expect(copy.canvasChat).toBeUndefined();
  expect(copy.memory?.entries).toEqual([]);
  expect(buildProjectContext(copy, "继续")).not.toContain("阅读笔记 A");
});
it("enforces a multilingual budget without silently cutting fixed requirements", () => {
  const p = makeProject("budget");
  p.messages = Array.from({ length: 250 }, (_, i) =>
    message(i, '产品要求 "abc" '.repeat(600)),
  );
  expect(
    estimatedTokens(buildProjectContext(p, "产品要求")),
  ).toBeLessThanOrEqual(14000);
  expect(
    estimatedTokens(buildProjectContext(p, "产品要求", "image")),
  ).toBeLessThanOrEqual(10000);
  p.brandRules = "不可改变产品结构".repeat(3000);
  expect(() => buildProjectContext(p, "继续")).toThrow("精简");
});
it("disabled memory excludes history and notes", () => {
  const p = makeProject("off");
  p.messages = [message(1, "历史内容")];
  p.memory = { version: 1, enabled: false, entries: [] };
  expect(buildProjectContext(p, "问好")).toBe("");
});
it("shares scoped reading notes between members, ignores obsolete folder scopes", () => {
  const p = makeProject("notes");
  p.folderMemories = {
    first: {
      folderId: p.id,
      modelId: "first",
      messages: [],
      sources: [],
      notes: ["已读产品说明"],
    },
    old: {
      folderId: "other",
      modelId: "old",
      messages: [],
      sources: [],
      notes: ["不可泄漏"],
    },
  };
  expect(buildProjectContext(p, "产品")).toContain("已读产品说明");
  expect(buildProjectContext(p, "产品")).not.toContain("不可泄漏");
});
it("keeps long canvas history available instead of discarding it at 100 messages", () => {
  const p = makeProject("canvas");
  p.canvasChat = Array.from({ length: 130 }, (_, i) => ({
    id: `c-${i}`,
    role: "user" as const,
    content: i === 0 ? "禁止改变灯珠形状" : "其他说明",
    time: new Date(1700000000000 + i).toISOString(),
  }));
  expect(projectConversation(p).filter(m=>m.channel === "canvas")).toHaveLength(130);
  expect(buildProjectContext(p, "灯珠形状")).toContain("禁止改变灯珠形状");
  expect(
    validateImportedProject({
      format: "twin-stars-project",
      version: 1,
      project: p,
    }).canvasChat,
  ).toHaveLength(130);
});
it("resolves numbered references in original order and never attaches images to a new unrelated task", () => {
  const p = makeProject("images");
  p.assets = [asset("a"), asset("b"), asset("c")];
  p.messages = [{ ...message(1), assetIds: ["a", "b", "c"] }];
  expect(
    resolveFollowupImages(p, "把图2和图1换背景", []).map((a) => a.id),
  ).toEqual(["b", "a"]);
  expect(resolveFollowupImages(p, "生成一只猫", [])).toEqual([]);
  expect(resolveFollowupImages(p, "图2", [p.assets[0]])).toEqual([p.assets[0]]);
  expect(() => resolveFollowupImages(p, "图4", [])).toThrow("编号");
});
it("reuses a single generated result on continuation and rejects ambiguous/deleted references", () => {
  const p = makeProject("followup");
  p.assets = [asset("a"), asset("b")];
  p.messages = [{ ...message(1, "已生成", "member"), assetIds: ["a"] }];
  expect(resolveFollowupImages(p, "上一张换背景", [])[0].id).toBe("a");
  p.messages[0].assetIds = ["a", "b"];
  expect(() => resolveFollowupImages(p, "这张换背景", [])).toThrow("多张");
  p.messages[0].assetIds = ["a"];
  p.assets[0].deletedAt = new Date().toISOString();
  expect(() => resolveFollowupImages(p, "上一张换背景", [])).toThrow("移除");
});
it("carries the selected image's prior prompt as reference, not unrelated image data", () => {
  const a = { ...asset("a"), prompt: "保持金属质感" };
  expect(imageReferenceContext([a])).toContain("保持金属质感");
  expect(imageReferenceContext([a])).not.toContain(a.url);
  expect(imageReferenceContext([asset("no-prompt"), a])).toContain('"image":2');
});
it("rejects malformed imported memory and oversized remembered messages", () => {
  expect(
    validProjectMemory({ version: 1, enabled: true, entries: [null] }),
  ).toBe(false);
  const p = makeProject("validation");
  p.messages = [message(1, "长".repeat(1300))];
  expect(() => rememberMessage(p, "workbench", "1")).toThrow("较长");
  p.memory = {
    version: 1,
    enabled: true,
    entries: [{ id: "x", text: "bad", updatedAt: "not-a-date" }],
  };
  expect(() =>
    validateImportedProject({
      format: "twin-stars-project",
      version: 1,
      project: p,
    }),
  ).toThrow();
});

it('automatically indexes all conversation branches, legacy replies and all canvases without pinning', async()=>{
 const {normalizeProject,addCanvas,patchCanvas,canvasProject}=await import('./projectCanvases');
 const {addConversation,patchConversation,conversationProject,rootConversationId}=await import('./projectConversations');
 const {searchProjectConversation,exportProjectConversation}=await import('./projectMemory');
 let p=normalizeProject(makeProject('全项目记忆'));
 p.messages=[message(1,'主对话完整原文'),{...message(2,'旧版助手原文','assistant'),delivery:undefined}];
 p=addConversation(p,'child-a','设计讨论');p=patchConversation(p,'child-a',{messages:[message(3,'子对话A原文')]});
 p=addConversation(p,'child-b','文案讨论');p=patchConversation(p,'child-b',{messages:[message(4,'子对话B原文')]});
 p=patchCanvas(p,p.canvases![0].id,{canvasChat:[{id:'canvas-root',role:'assistant',content:'默认画布原文',time:'now'}]});
 p=addCanvas(p,'canvas-child','细节画布');p=patchCanvas(p,'canvas-child',{canvasChat:[{id:'canvas-other',role:'user',content:'子画布原文',time:'now'}]});
 for(const view of [p,conversationProject(p,rootConversationId(p)),conversationProject(p,'child-a'),canvasProject(p,'canvas-child')]){
   const history=projectConversation(view);expect(history).toHaveLength(6);
   const context=buildProjectContext(view,'继续');
   for(const content of ['主对话完整原文','旧版助手原文','子对话A原文','子对话B原文','默认画布原文','子画布原文'])expect(context).toContain(content);
   expect(context).toContain('完整项目对话记录');expect(projectMemory(view).entries).toEqual([]);
 }
 const view={...conversationProject(p,'child-a'),messages:[message(3,'修订后的子对话A')]};
 expect(buildProjectContext(view,'继续')).toContain('修订后的子对话A');expect(buildProjectContext(view,'继续')).not.toContain('子对话A原文');
 expect(searchProjectConversation(view,'修订后')).toHaveLength(1);
 expect(exportProjectConversation(view)).toContain('子画布原文');
 const copy=createProjectCopy(view,'canvas');expect(projectConversation(copy)).toEqual([]);
 expect(JSON.stringify(view)).not.toContain('project-history-source');
 expect(structuredClone(view).id).toBe(p.id);
});
it('retrieves a matching passage after the first 1000 characters of an old assistant reply',()=>{
 const p=makeProject('长对话');p.messages=[message(1,'无关段落。'.repeat(1000)+'关键决定：穹顶接头采用蓝色陶瓷。','assistant'),...Array.from({length:60},(_,i)=>message(i+2,'最近其他讨论。'.repeat(100)))];
 const context=buildProjectContext(p,'穹顶接头是什么材质？');
 expect(context).toContain('穹顶接头采用蓝色陶瓷');expect(estimatedTokens(context)).toBeLessThanOrEqual(14000);
});

it('bounds optional history while keeping approved copy and relevant older instructions verbatim', () => {
 const p=makeProject('节省上下文');
 p.brandRules='品牌原文不得改写';
 p.requirements=[{id:'r',title:'主图',description:'保持八根伞骨',copy:'原始文案 ABC',size:'1200x1600',confirmed:true} as any];
 p.messages=[message(1,'灯珠阵列不得增加数量'),...Array.from({length:70},(_,i)=>message(i+2,`历史讨论${i}。`+'其他场景与布局。'.repeat(50),'assistant')),message(99,'最新要求：使用中性日光')];
 const before=JSON.stringify(p),context=buildProjectContext(p,'灯珠阵列保持什么排列？');
 for(const exact of ['品牌原文不得改写','保持八根伞骨','原始文案 ABC','1200x1600','灯珠阵列不得增加数量','最新要求：使用中性日光']) expect(context).toContain(exact);
 expect(estimatedTokens(context)).toBeLessThan(5100);
 expect(context.match(/灯珠阵列不得增加数量/g)).toHaveLength(1);
 expect(JSON.stringify(p)).toBe(before);
 expect(buildProjectContext(p,'总结全部历史对话').length).toBeGreaterThan(context.length);
});
