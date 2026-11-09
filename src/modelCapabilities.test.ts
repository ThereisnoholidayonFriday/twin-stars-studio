import { describe, expect, it } from "vitest";
import { modelCapabilities, supportsModelTask, modelCapabilityIdentity, modelCapabilityStatus, recordCapabilityVerification } from "./modelCapabilities";
import { memberTaskIssue } from "./projectMembers";
import type { ModelConfig } from "./types";

const model: ModelConfig = {
  id: "multi", name: "Multi", modelId: "exact-model", provider: "custom",
  baseUrl: "https://provider.example/v1", protocol: "openai", category: "image",
  capabilities: ["text", "vision", "image", "edit", "mask"], status: "unverified", concurrency: 1,
};
const checkedAt = "2026-11-09T08:00:00.000Z";

describe("declared model capabilities", () => {
  it("supports multiple roles without mutually exclusive categories", () => {
    for (const task of ["chat", "vision", "generate", "edit", "mask"] as const) {
      expect(supportsModelTask(model, task)).toBe(true);
      expect(memberTaskIssue(model, task)).toBe("");
    }
    expect(memberTaskIssue({ ...model, capabilities: ["image"] }, "chat")).toContain("文本对话");
    expect(memberTaskIssue({ ...model, capabilities: ["text"] }, "generate")).toContain("图片生成");
    expect(memberTaskIssue({ ...model, capabilities: ["mask"] }, "mask")).toContain("蒙版");
    expect(memberTaskIssue({ ...model, status: "demo" }, "chat")).toContain("尚未配置");
  });
  it("preserves explicit empty declarations and only conservatively defaults absent legacy data", () => {
    expect(modelCapabilities({ category: "image" })).toEqual(["image"]);
    expect(modelCapabilities({ category: "reasoning" })).toEqual(["text"]);
    expect(modelCapabilities({ category: "image", capabilities: [] })).toEqual([]);
    expect(modelCapabilities({ modelId: "gpt-image", capabilities: ["text", "text", "unknown"] })).toEqual(["text"]);
    expect(supportsModelTask({ capabilities: ["vision"] }, "chat")).toBe(false);
    expect(supportsModelTask({ capabilities: ["edit"] }, "generate")).toBe(false);
    expect(modelCapabilities({ capabilities: ["chat", "vision"] })).toEqual(["text", "vision"]);
  });
});

describe("capability verification evidence", () => {
  it("does not treat declarations as verification and records only the tested capability", () => {
    expect(modelCapabilityStatus(model, "text")).toBe("unverified");
    const text = recordCapabilityVerification(model, "text", { ok: true, checkedAt });
    expect(text).not.toBe(model);
    expect(text.capabilities).toEqual(model.capabilities);
    expect(modelCapabilityStatus(text, "text")).toBe("verified");
    expect(modelCapabilityStatus(text, "image")).toBe("unverified");
    const image = recordCapabilityVerification(text, "image", { ok: false, checkedAt, error: "unsupported" });
    expect(modelCapabilityStatus(image, "image")).toBe("failed");
    expect(modelCapabilityStatus(image, "text")).toBe("verified");
    expect(supportsModelTask(image, "generate")).toBe(true);
  });
  it.each([
    { baseUrl: "https://another.example/v1" }, { modelId: "other" }, { protocol: "gemini" as const },
    { imageAdapter: "evolink-gpt" as const }, { chatPath: "/custom-chat" }, { imagePath: "/custom-images" },
    { imageEditPath: "/custom-edits" }, { modelsPath: "/custom-models" },
  ])("invalidates evidence when a service setting changes: %j", (patch) => {
    const verified = recordCapabilityVerification(model, "text", { ok: true, checkedAt });
    const changed = { ...verified, ...patch };
    expect(modelCapabilityStatus(changed, "text")).toBe("unverified");
    const retested = recordCapabilityVerification(changed, "image", { ok: true, checkedAt });
    expect(retested.capabilityVerification?.checks.text).toBeUndefined();
  });
  it("ignores display/category changes but rejects malformed or undeclared evidence", () => {
    const verified = recordCapabilityVerification(model, "text", { ok: true, checkedAt });
    expect(modelCapabilityStatus({ ...verified, name: "rename", category: "reasoning", concurrency: 8 }, "text")).toBe("verified");
    expect(modelCapabilityStatus({ ...verified, capabilities: ["image"] }, "text")).toBe("unverified");
    expect(modelCapabilityStatus({ ...verified, capabilityVerification: { identity: modelCapabilityIdentity(model), checks: { text: { status: "verified", checkedAt: "invalid" } } } }, "text")).toBe("unverified");
    expect(() => recordCapabilityVerification(model, "text", { ok: true, checkedAt: "invalid" })).toThrow("无效");
    expect(modelCapabilityIdentity({ ...model, baseUrl: "https://user:secret@provider.example/v1?api_key=secret#secret" })).not.toContain("secret");
    expect(modelCapabilityStatus({ ...verified, baseUrl: "https://provider.example/v1?api_key=secret" }, "text")).toBe("unverified");
  });
});
