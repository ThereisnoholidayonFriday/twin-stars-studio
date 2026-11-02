import type { ModelConfig } from "./types";

export const protocolLabels = {
  openai: "OpenAI 兼容 · Chat Completions",
  responses: "OpenAI · Responses",
  anthropic: "Claude · Messages",
  gemini: "Gemini · 原生接口",
};
export type ModelAction = "models" | "test" | "chat" | "image";
export type ModelResult = {
  ok: boolean;
  error?: string;
  httpStatus?: number;
  elapsedMs: number;
  checkedAt: string;
  text?: string;
  images?: string[];
  models?: { id: string; name: string }[];
  outputTokens?: number;
  outputTruncated?: boolean;
  taskId?: string;
};
export type ChatInput = {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
};
// Renderer cache is restored from the desktop's encrypted vault, never project exports.
const keys = new Map<string, { baseUrl: string; key: string }>();
const credentialBridge = () =>
  typeof window !== "undefined" ? window.studioDesktop?.credentials : undefined;
export const hasLocalKeyStorage = () => !!credentialBridge();
let restore: Promise<void> | undefined;
export function restoreModelKeys(): Promise<void> {
  const bridge = credentialBridge();
  if (!bridge) return Promise.resolve();
  if (!restore)
    restore = bridge
      .list()
      .then((result) => {
        if (!result.ok || !Array.isArray(result.entries))
          throw new Error(result.error || "本机密钥读取失败。");
        for (const entry of result.entries)
          keys.set(entry.id, { baseUrl: entry.baseUrl, key: entry.key });
      })
      .catch((error) => {
        restore = undefined;
        throw error;
      });
  return restore;
}
export async function saveModelKey(model: ModelConfig, key: string) {
  await restoreModelKeys();
  const bridge = credentialBridge();
  if (bridge) {
    const result = key.trim()
      ? await bridge.save({
          id: model.id,
          baseUrl: model.baseUrl.trim(),
          key: key.trim(),
        })
      : await bridge.remove(model.id);
    if (!result.ok) throw new Error(result.error || "密钥保存失败。");
  }
  setModelKey(model, key);
}
export async function removeSavedModelKey(id: string) {
  await restoreModelKeys();
  const bridge = credentialBridge();
  if (bridge) {
    const result = await bridge.remove(id);
    if (!result.ok) throw new Error(result.error || "密钥清除失败。");
  }
  clearModelKey(id);
}
const tests = new Map<string, { fingerprint: string; result: ModelResult }>();
export function rememberModelTest(
  model: ModelConfig,
  token: string,
  result: ModelResult,
) {
  tests.set(model.id, { fingerprint: modelFingerprint(model, token), result });
}
export function getModelTest(model: ModelConfig) {
  const entry = tests.get(model.id);
  return entry?.fingerprint === modelFingerprint(model, getModelKey(model))
    ? entry.result
    : undefined;
}
export function getModelKey(model: ModelConfig) {
  const entry = keys.get(model.id);
  return entry?.baseUrl === model.baseUrl.trim() ? entry.key : "";
}
export function setModelKey(model: ModelConfig, key: string) {
  if (key.trim())
    keys.set(model.id, { baseUrl: model.baseUrl.trim(), key: key.trim() });
  else keys.delete(model.id);
}
export function clearModelKey(id: string) {
  keys.delete(id);
  tests.delete(id);
}
export function modelFingerprint(model: ModelConfig, token: string) {
  return JSON.stringify([
    model.baseUrl.trim(),
    model.modelId.trim(),
    model.protocol || "openai",
    model.timeoutSeconds ?? 60,
    model.maxOutputTokens ?? 2048,
    model.modelsPath,
    model.chatPath,
    model.imagePath,
    model.imageEditPath,
    model.imageAdapter,
    token.trim(),
    modelIsImage(model),
    [...model.capabilities].sort(),
  ]);
}
export function modelIsImage(model: ModelConfig) {
  return (
    model.category === "image" ||
    (!model.category &&
      model.capabilities.some((c) => ["image", "edit", "mask"].includes(c)))
  );
}
export async function modelRequest(
  model: ModelConfig,
  action: ModelAction,
  options: {
    token?: string;
    messages?: ChatInput[];
    prompt?: string;
    size?: string;
    imageResolution?: "1K" | "2K" | "4K";
    images?: string[];
    signal?: AbortSignal;
  } = {},
): Promise<ModelResult> {
  const start = performance.now();
  try {
    if (options.token === undefined) await restoreModelKeys();
    const timeout = AbortSignal.timeout(
      ((model.timeoutSeconds || 60) + 5) * 1000,
    );
    const response = await fetch("/api/studio/model", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Request": "model",
      },
      cache: "no-store",
      credentials: "same-origin",
      signal: options.signal
        ? AbortSignal.any([options.signal, timeout])
        : timeout,
      body: JSON.stringify({
        config: model,
        action,
        token: options.token ?? getModelKey(model),
        messages: options.messages,
        prompt: options.prompt,
        size: options.size,
        imageResolution: options.imageResolution,
        images: options.images,
      }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.data || typeof payload.data.ok !== "boolean")
      throw new Error(
        payload.error || "本机模型服务未返回有效结果，请重启软件或预览服务",
      );
    return payload.data;
  } catch (error) {
    return {
      ok: false,
      elapsedMs: Math.round(performance.now() - start),
      checkedAt: new Date().toISOString(),
      error:
        error instanceof Error &&
        ["AbortError", "TimeoutError"].includes(error.name)
          ? "请求已取消或超时；服务端可能仍在处理"
          : error instanceof Error && error.message !== "Failed to fetch"
            ? error.message
            : "无法连接本机模型服务，请重启软件或预览服务",
    };
  }
}
export const formatLatency = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
