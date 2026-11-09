import type { ModelCapability, ModelConfig } from "../src/types";
export type ModelTask = "chat" | "vision" | "generate" | "edit" | "mask";
export function modelCapabilities(model: Partial<ModelConfig>): ModelCapability[];
export function supportsModelTask(model: Partial<ModelConfig>, task: ModelTask): boolean;
export function modelCapabilityIdentity(model: Partial<ModelConfig>): string;
export function modelCapabilityStatus(model: Partial<ModelConfig>, capability: ModelCapability): "unverified" | "verified" | "failed";
export function recordCapabilityVerification<T extends ModelConfig>(model: T, capability: ModelCapability, result: { ok: boolean; checkedAt: string; error?: string }): T;
