import { describe, expect, it } from "vitest";
import { changeMessages } from "./messageLifecycle";
import type { Message } from "./types";
const history: Message[] = [
  {
    id: "user",
    role: "user",
    text: "产品资料",
    time: "10:00",
    assetIds: ["image"],
  },
  {
    id: "done",
    role: "assistant",
    text: "已整理",
    time: "10:01",
    delivery: "complete",
  },
  {
    id: "pending",
    role: "assistant",
    text: "读取中",
    time: "10:02",
    delivery: "pending",
  },
];
describe("消息管理", () => {
  it("其他回复在运行时仍可删除已完成记录，保留图片引用与正在回复的记录", () => {
    const result = changeMessages(history, "user", false, true);
    expect(result[0].deletedAt).toBeTruthy();
    expect(result[0].assetIds).toEqual(["image"]);
    expect(result[2]).toBe(history[2]);
    expect(history[0].deletedAt).toBeUndefined();
  });
  it("保护正在回复的单条消息与清空操作", () => {
    expect(() => changeMessages(history, "pending", false, true)).toThrow(
      "先停止",
    );
    expect(() => changeMessages(history, undefined, false, true)).toThrow();
  });
  it("已停止的遗留 pending 消息允许删除，单条恢复不改变其他记录", () => {
    const removed = changeMessages(history, "pending");
    expect(removed[2].deletedAt).toBeTruthy();
    const restored = changeMessages(removed, "pending", true);
    expect(restored[2].deletedAt).toBeUndefined();
    expect(restored[0]).toBe(history[0]);
  });
  it("清空保留既有删除时间，忽略不存在的消息", () => {
    const removed = changeMessages(history, "done");
    expect(changeMessages(removed)[1]).toBe(removed[1]);
    expect(changeMessages(history, "missing")).toBe(history);
  });
});
