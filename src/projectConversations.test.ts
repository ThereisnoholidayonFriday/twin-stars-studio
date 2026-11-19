import { expect, it } from "vitest";
import { makeProject, initialState } from "./data";
import {
  addConversation,
  adoptConversationProposal,
  conversationProject,
  patchConversation,
  rootConversationId,
} from "./projectConversations";
import {
  createProjectExport,
  validateImportedProject,
  recoverState,
} from "./utils";
import { normalizeProject, projectSupports } from "./projectCanvases";
it('adopts a completed child proposal once with provenance and a draft, without starting production', () => {
  let project = addConversation(normalizeProject(makeProject('方案', 'fine')), 'child', '方案 B');
  project = patchConversation(project, 'child', { messages: [{ id: 'proposal', role: 'assistant', delivery: 'complete', text: '暖色背景，保留产品轮廓', time: new Date().toISOString() }] });
  const adopted = adoptConversationProposal(project, 'child', 'proposal');
  expect(adopted.activeConversationId).toBe(rootConversationId(project));
  expect(adopted.messages.at(-1)?.proposalSource).toEqual({ conversationId: 'child', messageId: 'proposal' });
  expect(adopted.composerDraft?.at(-1)).toMatchObject({ type: 'text' });
  expect(adopted.entryRequest).toBeUndefined();
  expect(adoptConversationProposal(adopted, 'child', 'proposal').messages).toHaveLength(adopted.messages.length);
});
it("isolates child messages and drafts, including late background replies", () => {
  let p = addConversation(
    normalizeProject(makeProject("测试", "fine", true)),
    "child",
    "灵感",
  );
  const root = p.messages,
    child = conversationProject(p);
  expect(child.messages).toEqual([]);
  expect(child.assets).toBe(p.assets);
  p = { ...p, activeConversationId: rootConversationId(p) };
  p = patchConversation(
    p,
    "child",
    {
      messages: [
        { id: "reply", role: "assistant", text: "独立回复", time: "now" },
      ],
      composerDraft: [{ type: "text", text: "独立草稿" }],
    },
    child,
  );
  expect(p.messages).toBe(root);
  expect(p.composerDraft).toBeUndefined();
  expect(conversationProject(p, "child").messages[0].text).toBe("独立回复");
  expect(conversationProject(p).messages).toBe(root);
  expect(p.activeConversationId).toBe(rootConversationId(p));
});
it("merges concurrent shared assets without leaking child history or changing project kind", () => {
  let p = addConversation(
    normalizeProject(makeProject("方案", "set", true)),
    "a",
    "A",
  );
  p = addConversation(p, "b", "B");
  const a = conversationProject(p, "a"),
    b = conversationProject(p, "b");
  p = patchConversation(
    p,
    "a",
    { assets: [...a.assets, { ...a.assets[0], id: "asset-a" }] },
    a,
  );
  p = patchConversation(
    p,
    "b",
    {
      assets: [...b.assets, { ...b.assets[0], id: "asset-b" }],
      messages: [
        { id: "b-reply", role: "assistant", text: "B回复", time: "now" },
      ],
      kind: "chat",
    },
    b,
  );
  expect(p.assets.some((x) => x.id === "asset-a")).toBe(true);
  expect(p.assets.some((x) => x.id === "asset-b")).toBe(true);
  expect(p.kind).toBe("decision");
  expect(conversationProject(p, "a").messages).toEqual([]);
  expect(p.messages.some((x) => x.id === "b-reply")).toBe(false);
});
it("persists child conversations through export/import and recovers interrupted messages", () => {
  let p = addConversation(
    normalizeProject(makeProject("迁移", "fine", true)),
    "child",
    "素材讨论",
  );
  p = patchConversation(p, "child", {
    messages: [
      {
        id: "pending",
        role: "assistant",
        text: "等待",
        time: "now",
        delivery: "pending",
      },
    ],
    composerDraft: [{ type: "text", text: "恢复草稿" }],
  });
  const restored = recoverState({ ...initialState(), projects: [p] })
    .projects[0];
  expect(restored.conversations![0].messages[0].delivery).toBe("failed");
  const exported = createProjectExport(restored);
  const imported = validateImportedProject(exported);
  expect(imported.conversations).toEqual(restored.conversations);
  expect(imported.activeConversationId).toBe("child");
  exported.project.conversations![0].messages[0].text = 123 as never;
  expect(() => validateImportedProject(exported)).toThrow();
});
it("lets canvas projects own independent chats", () => {
  const p = addConversation(
    normalizeProject(makeProject("画布", "quick")),
    "child",
    "沟通",
  );
  expect(projectSupports(p, "workbench")).toBe(true);
  expect(conversationProject(p).kind).toBe("chat");
});
