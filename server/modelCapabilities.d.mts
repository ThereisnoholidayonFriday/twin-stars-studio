export type ModelModalities = { input: string[]; output: string[] };
export type CapabilityMetadata = ModelModalities & {
  modelId: string;
  baseUrl: string;
};
type ModelInput = {
  modelId: string;
  baseUrl?: string;
  capabilities?: string[];
  capabilityMetadata?: CapabilityMetadata;
};
export function isOcrModel(id: string): boolean;
export function readModelModalities(item: unknown): ModelModalities | undefined;
export function boundCapabilityMetadata(
  model: ModelInput,
): CapabilityMetadata | undefined;
export function inferModelCapabilities(id: string): string[];
export function detectModelCapabilities(model: ModelInput): {
  capabilities: string[];
  source: "catalog" | "provider" | "saved" | "unknown";
};
export function canUseModelFor(model: ModelInput, capability: string): boolean;
