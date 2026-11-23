import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const roots = [];
const services = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  for (const root of roots.splice(0)) {
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-profile-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
describe("retained personal profile settings", () => {
  it("persists across service restarts without changing model settings or project inputs", async () => {
    const profile = await fs.mkdtemp(
      path.join(os.tmpdir(), "twin-profile-test-"),
    );
    roots.push(profile);
    const create = () => {
      const service = createWorkflowService({
        profile,
        credentials: { list: async () => [] },
      });
      services.push(service);
      return service;
    };
    const service = create();
    const initial = await service.call("workspace.list");
    expect(await service.call("profile.get")).toEqual({
      name: "设计师",
      bio: "",
      avatar: "",
    });
    await service.call("profile.save", {
      name: "  产品设计师  ",
      bio: "视觉设计",
      avatar: "",
    });
    const restarted = create();
    expect(await restarted.call("profile.get")).toEqual({
      name: "产品设计师",
      bio: "视觉设计",
      avatar: "",
    });
    expect(await restarted.call("workspace.list")).toEqual(initial);
    await expect(
      restarted.call("profile.save", { name: "", bio: "", avatar: "" }),
    ).rejects.toThrow("姓名");
    await expect(
      restarted.call("profile.save", {
        name: "设计师",
        bio: "",
        avatar: "https://example.com/avatar.png",
      }),
    ).rejects.toThrow("头像");
    expect((await restarted.call("profile.get")).name).toBe("产品设计师");
  });
});
