import { expect, it } from "vitest";
import { projectCommand } from "./projectCommands";
it("recognizes scoped project controls without treating discussion as generation authority", () => {
  expect(projectCommand("@项目 暂停")).toBe("pause");
  expect(projectCommand("@项目总管 恢复执行")).toBe("resume");
  expect(projectCommand("当前进度？")).toBe("status");
  expect(projectCommand("修改 D1-hero 的背景")).toBe("revise");
  expect(projectCommand("暂停后还会收费吗？")).toBe(null);
  expect(projectCommand("为什么方案采用蓝色")).toBe(null);
  expect(projectCommand("方案挺好")).toBe(null);
});
