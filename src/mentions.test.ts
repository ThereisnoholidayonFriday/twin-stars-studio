import { describe, expect, it } from "vitest";
import { mentionAt, insertMention } from "./mentions";
describe("chat mentions", () => {
  it("opens at a bare @ and supports Chinese searches at the caret", () => {
    expect(mentionAt("请@", 2)).toEqual({ start: 1, end: 2, query: "" });
    expect(mentionAt("请@星序 帮我设计", 4)).toEqual({
      start: 1,
      end: 4,
      query: "星序",
    });
    expect(mentionAt("请@星序 帮我设计", 5)).toBeNull();
  });
  it("replaces only the active mention while preserving text after the caret", () => {
    const text = "请@Stu 设计主图",
      query = mentionAt(text, 5)!;
    expect(insertMention(text, query, "Studio Reasoner")).toEqual({
      text: "请@Studio Reasoner  设计主图",
      caret: 18,
    });
    expect(mentionAt("没有提及", 4)).toBeNull();
  });
});
