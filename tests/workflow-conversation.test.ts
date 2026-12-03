import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { conversationHistory } from "../src/workflow/conversation-history";
import type { Project } from "../src/workflow/types";
const require = createRequire(import.meta.url);
const { routeMessage } = require("../desktop/workflow-message.cjs");
const { requestedDirectionCount } = require("../desktop/workflow-plan.cjs");
const plan = { slots: [{ id: "one" }, { id: "two" }, { id: "three" }] };
describe("simple task conversation", () => {
  it("uses the user's requested direction count without confusing image count or forcing three directions", () => {
    expect(requestedDirectionCount("六张图，请给我两个风格方向")).toBe(2);
    expect(requestedDirectionCount("制作六张商品图")).toBeUndefined();
    expect(requestedDirectionCount("不要三个方案，给我2个方案")).toBe(2);
    expect(requestedDirectionCount("不需要三个方案")).toBeUndefined();
  });
  it("preserves discussion and documents-only intent and never interprets a question as repair authorization", () => {
    expect(routeMessage("如何返修第3张？", { plan })).toEqual({
      action: "task.chat",
    });
    expect(routeMessage("只讨论，不修改文件\n说明当前进度", { plan })).toEqual({
      action: "task.chat",
    });
    expect(routeMessage("你好", { plan: null })).toEqual({
      action: "task.chat",
    });
    expect(routeMessage("给我两个风格方向的方案，只出方案", { plan })).toEqual({
      action: "task.submit",
      mode: "documents",
    });
    expect(routeMessage("整套换成暖色风格", { plan })).toEqual({
      action: "task.revise",
      scope: "global",
      slotIds: [],
      generate: false,
    });
  });
  it("limits repair to explicit slots, asks for ambiguous scope and respects a selected image", () => {
    expect(routeMessage("返修第3张，背景改成庭院", { plan })).toEqual({
      action: "task.revise",
      scope: "slot",
      slotIds: ["three"],
      generate: true,
    });
    expect(routeMessage("第3张背景改成庭院，不要出图", { plan }).generate).toBe(
      false,
    );
    expect(routeMessage("改一下背景", { plan }).question).toBeTruthy();
    expect(
      routeMessage("返修这张图片：背景换成庭院", { plan }, { slotId: "two" })
        .slotIds,
    ).toEqual(["two"]);
    expect(routeMessage("返修第9张", { plan }).question).toBeTruthy();
  });
  it("keeps results at execution time in their own session, including legacy jobs, instead of collecting them at the conversation bottom", () => {
    const p = {
      activeSessionId: "s1",
      sessions: [
        {
          id: "s1",
          messages: [
            { id: "m1", at: "01", role: "user", text: "开始" },
            { id: "m2", at: "04", role: "user", text: "后续讨论" },
          ],
        },
        {
          id: "s2",
          messages: [{ id: "m3", at: "06", role: "user", text: "另一个会话" }],
        },
      ],
      run: {
        jobs: [
          { id: "j1", createdAt: "02", executionId: "e1", sessionId: "s1" },
          { id: "j2", createdAt: "03", executionId: "e1", sessionId: "s1" },
          { id: "legacy", createdAt: "05" },
          { id: "other", createdAt: "07" },
        ],
      },
    } as unknown as Project;
    const history = conversationHistory(p);
    expect(history.map((e) => e.id)).toEqual([
      "m1",
      "results-e1",
      "m2",
      "results-m2",
    ]);
    expect(history[1].jobs?.map((j) => j.id)).toEqual(["j1", "j2"]);
    expect(history.flatMap((e) => e.jobs || []).map((j) => j.id)).not.toContain(
      "other",
    );
  });
});
