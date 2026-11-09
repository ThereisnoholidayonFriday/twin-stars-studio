import { resolveModelProfile } from "./modelProfile.mjs";

const capabilities = ["text", "vision", "image", "edit", "mask"];
const requirements = {
  chat: ["text"],
  vision: ["vision"],
  generate: ["image"],
  edit: ["edit"],
  mask: ["edit", "mask"],
};

/** Explicit declarations win, including an empty array. Only absent legacy data falls back. */
export function modelCapabilities(model) {
  const declared = Array.isArray(model?.capabilities)
    ? model.capabilities
    : model?.category === "image" ? ["image"] : ["text"];
  return capabilities.filter(capability => declared.includes(capability) || (capability === "text" && declared.includes("chat")));
}

/** A model may satisfy several tasks; its historical category never excludes another task. */
export function supportsModelTask(model, task) {
  const required = requirements[task];
  return !!required && required.every(capability => modelCapabilities(model).includes(capability));
}

/** No credential or model display label is persisted in capability evidence. */
export function modelCapabilityIdentity(model) {
  const config = resolveModelProfile(model);
  let baseUrl = String(config.baseUrl || "").trim().replace(/\/+$/, "");
  let validUrl = true;
  try {
    const url = new URL(baseUrl);
    validUrl = ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
    // These fields are rejected by the transport; do not accidentally persist secrets from them.
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    baseUrl = url.toString().replace(/\/+$/, "");
  } catch {
    // Invalid settings cannot inherit a valid service identity.
    baseUrl = "invalid-base-url";
    validUrl = false;
  }
  return JSON.stringify([
    validUrl,
    baseUrl,
    String(config.modelId || "").trim(),
    config.protocol || "openai",
    config.imageAdapter || "standard",
    config.chatPath || "",
    config.modelsPath || "",
    config.imagePath || "",
    config.imageEditPath || "",
  ]);
}

export function modelCapabilityStatus(model, capability) {
  const evidence = model?.capabilityVerification;
  if (!modelCapabilities(model).includes(capability) || evidence?.identity !== modelCapabilityIdentity(model))
    return "unverified";
  const check = evidence.checks?.[capability];
  return check && ["verified", "failed"].includes(check.status) &&
    typeof check.checkedAt === "string" && Number.isFinite(Date.parse(check.checkedAt))
    ? check.status : "unverified";
}

/** Called only after an explicitly requested capability test, never a connection/list-models test. */
export function recordCapabilityVerification(model, capability, result) {
  if (!capabilities.includes(capability) || typeof result?.ok !== "boolean" ||
      typeof result.checkedAt !== "string" || !Number.isFinite(Date.parse(result.checkedAt)))
    throw new Error("能力验证结果无效。");
  const identity = modelCapabilityIdentity(model);
  const checks = model.capabilityVerification?.identity === identity
    ? model.capabilityVerification.checks : {};
  return {
    ...model,
    capabilityVerification: {
      identity,
      checks: {
        ...checks,
        [capability]: {
          status: result.ok ? "verified" : "failed",
          checkedAt: result.checkedAt,
          ...(result.error ? { message: String(result.error).slice(0, 1000) } : {}),
        },
      },
    },
  };
}
