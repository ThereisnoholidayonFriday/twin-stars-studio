import { acquireModelSlot } from "./modelRequestQueue";
import type { ModelConfig } from "./types";
import { resolveModelProfile } from "../server/modelProfile.mjs";
import { modelCapabilities, modelCapabilityIdentity, supportsModelTask } from "./modelCapabilities";
import {
  parseGenerationProgress,
  type GenerationProgress,
} from "./generationProgress";

export async function readModelResponse(
  response: Response,
  onProgress?: (progress: GenerationProgress) => void,
) {
  if (!response.headers.get("content-type")?.includes("application/x-ndjson"))
    return response.json();
  const reader = response.body?.getReader();
  if (!reader) throw new Error("模型进度连接已中断。");
  const decoder = new TextDecoder();
  let pending = "",
    result: ModelResult | undefined;
  const parse = (line: string) => {
    if (!line.trim()) return;
    const frame = JSON.parse(line);
    if (frame.type === "progress") {
      const progress = parseGenerationProgress(frame.progress);
      if (progress) onProgress?.(progress);
    } else if (frame.type === "result") result = frame.data;
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += done
        ? decoder.decode()
        : decoder.decode(value, { stream: true });
      let end;
      while ((end = pending.indexOf("\n")) >= 0) {
        parse(pending.slice(0, end));
        pending = pending.slice(end + 1);
      }
      if (done) {
        parse(pending);
        break;
      }
    }
    if (!result)
      throw new Error(
        "模型连接已中断，未收到最终结果；请核对服务商记录后再重试。",
      );
    return { data: result };
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export const protocolLabels = {
  openai: "OpenAI 兼容 · Chat Completions",
  responses: "OpenAI · Responses",
  anthropic: "Claude · Messages",
  gemini: "Gemini · 原生接口",
};
export type ModelAction = "models" | "connection" | "test" | "chat" | "image";
export type ModelResult = {
  connectionOnly?: boolean;
  modelAvailable?: boolean;
  requestDetails?: string;
  requestPrompt?: string;
  providerDetail?: string;
  ok: boolean;
  error?: string;
  httpStatus?: number;
  errorCategory?: string;
  elapsedMs: number;
  checkedAt: string;
  text?: string;
  images?: string[];
  models?: { id: string; name: string }[];
  outputTokens?: number;
  outputTruncated?: boolean;
  partialText?: string;
  taskId?: string;
};
export type ChatInput = {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
  ocrRead?: boolean;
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
    modelCapabilityIdentity(model),
    model.maxOutputTokens || "provider-default",
    token.trim(),
    modelCapabilities(model),
  ]);
}
export function modelIsImage(model: ModelConfig) {
  return supportsModelTask(model, "generate") || supportsModelTask(model, "edit");
}
export function usesApilioBanana(model: ModelConfig) {
  if (model.imageAdapter === "apilio-banana") return true;
  try {
    return (
      (!model.imageAdapter || model.imageAdapter === "standard") &&
      (model.protocol || "openai") === "openai" &&
      new URL(model.baseUrl).hostname === "api.apilio.ai" &&
      /^(?:gemini-nano-banana|nano-banana|gemini-[\w.-]*image)[\w.-]*$/i.test(
        model.modelId.trim(),
      )
    );
  } catch {
    return false;
  }
}
export async function modelRequest(
  model: ModelConfig,
  action: ModelAction,
  options: {
    project?: import('./types').Project;
    scope?: import('./agentTasks').AgentScope;
    token?: string;
    messages?: ChatInput[];
    prompt?: string;
    size?: string;
    imageResolution?: "1K" | "2K" | "4K";
    aspectRatio?: "auto";
    images?: string[];
    /** Native PNG alpha mask: transparent pixels are edited. Separate from reference images. */
    mask?: string;
    signal?: AbortSignal;
    onProgress?: (progress: GenerationProgress) => void;
  } = {},
): Promise<ModelResult> {
  model = resolveModelProfile(model);
  const start = performance.now();
  let release: (() => void) | undefined;
  try {
    const task = action === "image"
      ? options.mask ? "mask" : options.images?.length ? "edit" : "generate"
      : action === "chat" || action === "test"
        ? options.messages?.some(message => message.images?.length) ? "vision" : "chat"
        : undefined;
    if (task && !supportsModelTask(model, task))
      throw new Error(`所选模型未声明本次任务所需能力（${task}），请在模型设置中确认能力。`);
    if (options.mask && (action !== "image" || !options.images?.length))
      throw new Error("蒙版编辑需要原始图片和图片编辑任务。");
    if (typeof window !== 'undefined' && window.studioDesktop?.services && ['chat', 'image'].includes(action) && options.token === undefined) {
      const { runAgentTask, agentScope } = await import('./agentTasks');
      const { signal, onProgress, project, scope, token: _token, ...payload } = options;
      const result = await runAgentTask('model', { model, action, payload, ...(project ? { project } : {}) }, scope || agentScope(project), signal, onProgress);
      // A cancelled renderer must not report success from a late task result.
      // The worker retains that result; never fall back to a second provider call.
      signal?.throwIfAborted();
      if (!result || typeof result.ok !== 'boolean')
        throw new Error('后台模型任务未返回有效结果；请查看任务记录，不会自动重发。');
      return result;
    }
    if (options.token === undefined) await restoreModelKeys();
    if (action === "image") options.onProgress?.({ stage: "queued" });
    release = await acquireModelSlot(
      `${model.id}:${model.baseUrl}:${model.modelId}`,
      model.concurrency,
      options.signal,
    );
    options.signal?.throwIfAborted();
    if (action === "image") options.onProgress?.({ stage: "generating" });
    const response = await fetch("/api/studio/model", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Request": "model",
      },
      cache: "no-store",
      credentials: "same-origin",
      signal: options.signal,
      body: JSON.stringify({
        config: model,
        action,
        ...(action === "image" && options.onProgress
          ? { streamProgress: true }
          : {}),
        token: options.token ?? getModelKey(model),
        messages: options.messages,
        prompt: options.prompt,
        size: options.size,
        imageResolution: options.imageResolution,
        aspectRatio: options.aspectRatio,
        images: options.images,
        mask: options.mask,
      }),
    });
    const payload = await readModelResponse(response, options.onProgress);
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
          ? options.signal?.aborted
            ? "请求已停止；服务端可能仍在处理"
            : "连接已中断或服务商超时；请核对服务商记录后再重试"
          : error instanceof Error && error.message !== "Failed to fetch"
            ? error.message
            : "无法连接本机模型服务，请重启软件或预览服务",
    };
  } finally {
    release?.();
  }
}
export const formatLatency = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
