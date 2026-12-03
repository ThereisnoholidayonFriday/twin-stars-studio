import { readChatStream, transportFailure } from "./modelStream.mjs";
import { modelServiceError } from "./modelServiceError.mjs";
import { resolveModelProfile } from "./modelProfile.mjs";
import { isKrea } from "./kreaCatalog.mjs";
import { kreaRequest, runKrea } from "./kreaImages.mjs";
import {
  readModelModalities,
  detectModelCapabilities,
} from "./modelCapabilities.mjs";
import {
  isYishangImage,
  yishangImageRequest,
  runYishangImage,
} from "./yishangImages.mjs";
import { modelFetch } from "./modelFetch.mjs";
import { readLimitedBody } from "./limitedBody.cjs";
import {
  describeModelRequest,
  describeModelResponse,
} from "./modelDiagnostics.mjs";
import {
  isApilioBanana,
  apilioBananaPayload,
  runApilioImage,
} from "./apilioImages.mjs";
import { normalizeImageResult } from "./modelImageResult.mjs";
import {
  MODEL_BODY_LIMIT,
  parseImages,
  resolveReferenceImages,
} from "./modelImages.mjs";
import {
  isEvolinkImage,
  evolinkImagePayload,
  runEvolinkImage,
} from "./evolinkImages.mjs";
// Limits apply to decoded bytes, including transparently decompressed responses.
// 80 MiB permits one 50 MiB image encoded as base64 without nearing Node's string limit.
export const MODEL_RESPONSE_LIMITS = Object.freeze({
  models: 4 * 1024 * 1024,
  text: 16 * 1024 * 1024,
  image: 80 * 1024 * 1024,
});
export const MODEL_RESPONSE_LIMIT = MODEL_RESPONSE_LIMITS.image;
const protocols = new Set(["openai", "responses", "anthropic", "gemini"]);
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
export function modelBaseUrl(value, protocol = "openai") {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    fail("请填写完整的模型接口地址");
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    fail("接口地址需为 HTTP(S)，不能包含账号、密钥或查询参数");
  if (
    url.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    fail("远程接口请使用 HTTPS；本机服务可使用 HTTP");
  if (url.hostname === "api.krea.ai") return url.origin;
  if (["krea.ai", "www.krea.ai"].includes(url.hostname))
    fail("这里填写的是 Krea 网页地址，请使用 API 地址 https://api.krea.ai");
  let base = url.href
    .replace(/\/+$/, "")
    .replace(/\/models\/[^/]+:generateContent$/, "")
    .replace(
      /\/(chat\/completions|responses|messages|images\/(?:generations|edits|task)|models|layout_parsing)$/,
      "",
    );
  if (new URL(base).pathname === "/")
    base += protocol === "gemini" ? "/v1beta" : "/v1";
  return base;
}
function route(base, value, fallback) {
  const path = value?.trim() || fallback;
  if (
    typeof path !== "string" ||
    !/^\/[a-zA-Z0-9_./{}:-]+$/.test(path) ||
    path.startsWith("//") ||
    path.includes("..")
  )
    fail("接口路径必须是以 / 开头的相对路径，不能包含域名、查询参数或 ..");
  // Paths are relative to the API base (including its version prefix).
  return base + path;
}
const integer = (value, fallback, min, max) => {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max)
    fail(`参数必须为 ${min}–${max} 的整数`);
  return value;
};
// Gemini uses native resolution tiers and aspect ratios, not the OpenAI size field.
export function geminiImageConfig(input) {
  if (input.aspectRatio === "auto")
    return input.imageResolution ? { imageSize: input.imageResolution } : {};
  if (!input.size && !input.imageResolution) return undefined;
  const [width, height] = (input.size || "1024x1024").split("x").map(Number);
  const ratios = [
    "1:1",
    "1:4",
    "1:8",
    "2:3",
    "3:2",
    "3:4",
    "4:1",
    "4:3",
    "4:5",
    "5:4",
    "8:1",
    "9:16",
    "16:9",
    "21:9",
  ];
  const aspectRatio = ratios.find((value) => {
    const [w, h] = value.split(":").map(Number);
    return Math.abs(width / height / (w / h) - 1) < 0.02;
  });
  if (!aspectRatio)
    fail("Gemini 不支持当前画幅比例，请选择 1:1、4:5、16:9 等标准比例。");
  const imageSize =
    input.imageResolution ||
    (Math.max(width, height) > 2048
      ? "4K"
      : Math.max(width, height) > 1024
        ? "2K"
        : "1K");
  return { aspectRatio, imageSize };
}
export function buildModelRequest(input) {
  if (isKrea(input?.config)) return kreaRequest(input);
  if (input?.config)
    input = { ...input, config: resolveModelProfile(input.config) };
  if (
    !input ||
    typeof input !== "object" ||
    !["models", "test", "chat", "image", "ocr"].includes(input.action)
  )
    fail("不支持的模型操作");
  if (input.mask !== undefined && input.action !== "image")
    fail("蒙版仅用于图片编辑任务。");
  const config = input.config || {},
    protocol = config.protocol || "openai";
  if (input.aspectRatio !== undefined && input.aspectRatio !== "auto")
    fail("自动比例参数无效");
  // Auto must not inherit a stale fixed size or the legacy square fallback.
  if (input.aspectRatio === "auto") input = { ...input, size: undefined };
  if (!protocols.has(protocol)) fail("不支持的接口协议");
  const base = modelBaseUrl(config.baseUrl, protocol);
  const token = input.token ?? "";
  if (
    typeof token !== "string" ||
    token.length > 8192 ||
    /[\r\n\0]/.test(token)
  )
    fail("API Key 格式不正确");
  if (
    !token.trim() &&
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname)
  )
    fail("请先填写 API Key");
  // Optional output limits belong to the provider unless the user sets one.
  // Zero/null also represent "no application limit" in imported settings.
  const maxTokens =
    config.maxOutputTokens == null || config.maxOutputTokens === 0
      ? undefined
      : integer(config.maxOutputTokens, undefined, 1, Number.MAX_SAFE_INTEGER);
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (protocol === "anthropic") {
    headers["x-api-key"] = token.trim();
    headers["anthropic-version"] = "2023-06-01";
  } else if (protocol === "gemini") headers["x-goog-api-key"] = token.trim();
  else if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  let url, body;
  if (input.action === "models") {
    url = route(base, config.modelsPath, "/models");
  } else if (input.action === "ocr") {
    if (
      config.modelId?.trim().toLowerCase() !== "glm-ocr" ||
      base !== "https://open.bigmodel.cn/api/paas/v4"
    )
      fail(
        "GLM-OCR 文字识别请使用模型 ID glm-ocr 和智谱官方地址 https://open.bigmodel.cn/api/paas/v4",
      );
    const file = input.file;
    if (typeof file !== "string" || file.length > 70 * 1024 * 1024)
      fail("OCR 文件为空或超过大小限制");
    if (
      !/^data:(?:image\/(?:png|jpeg)|application\/pdf);base64,[A-Za-z0-9+/]+={0,2}$/.test(
        file,
      )
    )
      fail("OCR 需要 PNG、JPEG 或 PDF 文件内容");
    headers.Authorization = token.trim();
    url = base + "/layout_parsing";
    body = { model: "glm-ocr", file };
  } else {
    const model = config.modelId?.trim();
    if (!model || model.length > 250 || /[\r\n\0]/.test(model))
      fail("请填写有效的模型 ID");
    if (model.toLowerCase() === "glm-ocr")
      fail(
        "GLM-OCR 是文字识别模型，请使用文字识别功能，不能发送普通对话或生图请求",
      );
    const image = input.action === "image";
    const detected = detectModelCapabilities(config);
    if (
      image &&
      ["catalog", "provider"].includes(detected.source) &&
      !detected.capabilities.includes("image")
    )
      fail("当前模型不能直接用于图片生成，请选择生图模型；未发送请求");
    if (
      image &&
      config.imageAdapter &&
      !["standard", "evolink-gemini", "evolink-gpt", "apilio-banana"].includes(
        config.imageAdapter,
      )
    )
      fail("未知的图片服务适配。");
    if (isEvolinkImage(input) && protocol !== "openai")
      fail("EvoLink 图片适配需选择 OpenAI 兼容协议。");
    if (image && !["openai", "gemini"].includes(protocol))
      fail("此协议未接入图片生成，请选择 OpenAI 兼容或 Gemini 原生接口");
    const messages =
      input.action === "test"
        ? [{ role: "user", content: "Reply with OK only." }]
        : input.messages;
    if (
      !image &&
      (!Array.isArray(messages) ||
        !messages.length ||
        messages.length > 100 ||
        messages.some(
          (m) =>
            !m ||
            !["system", "user", "assistant"].includes(m.role) ||
            typeof m.content !== "string" ||
            !m.content.trim(),
        ))
    )
      fail("消息格式不正确");
    if (image && (typeof input.prompt !== "string" || !input.prompt.trim()))
      fail("请填写图片提示词");
    if (
      image &&
      input.size !== undefined &&
      (typeof input.size !== "string" ||
        !/^\d{1,5}x\d{1,5}$/.test(input.size) ||
        input.size
          .split("x")
          .some((value) => Number(value) < 1 || Number(value) > 16384))
    )
      fail("图片尺寸无效");
    if (
      image &&
      input.imageResolution !== undefined &&
      !["1K", "2K", "4K"].includes(input.imageResolution)
    )
      fail("图片分辨率档位无效");
    const limit = maxTokens;
    const references = parseImages(input.images);
    let mask;
    if (input.mask !== undefined) {
      if (!image || !references.length)
        fail("蒙版编辑需要原始图片和图片编辑任务。");
      if (
        protocol !== "openai" ||
        isEvolinkImage(input) ||
        isApilioBanana(input) ||
        isYishangImage(input)
      )
        fail(
          "当前接口尚未接入原生蒙版编辑，不能验证 mask 能力。请选择支持该接口的 OpenAI 兼容图片编辑服务。",
        );
      const parsed = parseImages([...(input.images || []), input.mask]);
      mask = parsed[parsed.length - 1];
      if (mask.mime !== "image/png")
        fail("原生蒙版必须是 PNG 图片，透明区域为编辑区域。");
    }
    if (!image && references.length) fail("对话图片应附在用户消息中");
    const messageImages = new Map(
      (messages || []).map((m) => [m, parseImages(m.images)]),
    );
    if (
      (messages || []).some(
        (m) => m.role !== "user" && messageImages.get(m).length,
      )
    )
      fail("仅用户消息可携带引用图片");
    const geminiParts = (text, images) => [
      { text },
      ...images.map((p) => ({
        inlineData: { mimeType: p.mime, data: p.data },
      })),
    ];
    const textMessages = (kind) =>
      messages
        .filter((m) => m.role !== "system" || kind !== "anthropic")
        .map((m) => {
          const images = messageImages.get(m);
          if (!images.length) return { role: m.role, content: m.content };
          const content =
            kind === "anthropic"
              ? [
                  ...images.map((p) => ({
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: p.mime,
                      data: p.data,
                    },
                  })),
                  { type: "text", text: m.content },
                ]
              : kind === "responses"
                ? [
                    { type: "input_text", text: m.content },
                    ...images.map((p) => ({
                      type: "input_image",
                      image_url: p.url,
                    })),
                  ]
                : [
                    { type: "text", text: m.content },
                    ...images.map((p) => ({
                      type: "image_url",
                      image_url: { url: p.url },
                    })),
                  ];
          return { role: m.role, content };
        });
    if (isApilioBanana(input)) {
      if (config.imagePath && config.imagePath !== "/images/generations")
        fail(
          "Apilio Banana 适配使用 /images/generations，请清空自定义图片生成路径。",
        );
      url = route(base, "", "/images/generations") + "?async=true";
      body = apilioBananaPayload(
        input,
        references,
        geminiImageConfig(input) || {
          aspectRatio: "1:1",
          imageSize: /-4k$/i.test(model)
            ? "4K"
            : /-2k$/i.test(model)
              ? "2K"
              : "1K",
        },
      );
    } else if (protocol === "gemini") {
      if (!/^[a-zA-Z0-9._-]+$/.test(model.replace(/^models\//, "")))
        fail("Gemini 模型 ID 格式不正确");
      url = route(
        base,
        image ? config.imagePath : config.chatPath,
        "/models/{model}:generateContent",
      ).replace("{model}", model.replace(/^models\//, ""));
      const system = image
        ? ""
        : messages
            .filter((m) => m.role === "system")
            .map((m) => m.content)
            .join("\n");
      body = {
        contents: image
          ? [{ role: "user", parts: geminiParts(input.prompt, references) }]
          : messages
              .filter((m) => m.role !== "system")
              .map((m) => ({
                role: m.role === "assistant" ? "model" : "user",
                parts: geminiParts(m.content, messageImages.get(m)),
              })),
        generationConfig: image
          ? {
              responseModalities: ["TEXT", "IMAGE"],
              imageConfig: geminiImageConfig(input),
            }
          : limit === undefined
            ? {}
            : { maxOutputTokens: limit },
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      };
    } else if (isEvolinkImage(input)) {
      if (config.imagePath && config.imagePath !== "/images/generations")
        fail(
          "EvoLink 适配使用固定的 /images/generations 路径，请清空自定义图片路径。",
        );
      url = route(base, "", "/images/generations");
      body = evolinkImagePayload(
        input,
        (config.imageAdapter === "evolink-gpt" && !input.imageResolution
          ? undefined
          : geminiImageConfig(input)) || {
          aspectRatio: "1:1",
          imageSize: "2K",
        },
      );
    } else if (isYishangImage(input)) {
      const request = yishangImageRequest(
        input,
        references,
        geminiImageConfig(input),
      );
      url = route(base, request.path, request.path);
      body = request.body;
    } else if (image) {
      if (references.length) {
        url = route(base, config.imageEditPath, "/images/edits");
        body = new FormData();
        body.set("model", model);
        body.set("prompt", input.prompt);
        body.set("n", "1");
        if (input.size) body.set("size", input.size);
        for (const [index, image] of references.entries())
          body.append(
            references.length === 1 ? "image" : "image[]",
            new Blob([image.bytes], { type: image.mime }),
            `reference-${index + 1}.${image.mime.split("/")[1]}`,
          );
        if (mask)
          body.set(
            "mask",
            new Blob([mask.bytes], { type: mask.mime }),
            "mask.png",
          );
        delete headers["Content-Type"];
      } else {
        url = route(base, config.imagePath, "/images/generations");
        body = {
          model,
          prompt: input.prompt,
          n: 1,
          ...(input.aspectRatio === "auto"
            ? {}
            : { size: input.size || "1024x1024" }),
        };
      }
    } else if (protocol === "anthropic") {
      url = route(base, config.chatPath, "/messages");
      body = {
        model,
        // Anthropic Messages requires a numeric max_tokens; retain its existing
        // compatibility fallback rather than send an invalid unlimited value.
        max_tokens: limit ?? 8192,
        system: messages
          .filter((m) => m.role === "system")
          .map((m) => m.content)
          .join("\n"),
        messages: textMessages("anthropic"),
      };
    } else if (protocol === "responses") {
      url = route(base, config.chatPath, "/responses");
      body = {
        model,
        input: textMessages("responses"),
        ...(limit === undefined ? {} : { max_output_tokens: limit }),
        store: false,
      };
    } else {
      url = route(base, config.chatPath, "/chat/completions");
      body = {
        model,
        messages: textMessages("openai"),
        stream: input.stream === true,
      };
      if (limit !== undefined)
        body[
          /^(gpt-[5-9]|o[1-9]|mimo-)/i.test(model)
            ? "max_completion_tokens"
            : "max_tokens"
        ] = limit;
    }
  }
  return {
    url,
    options: {
      method: body ? "POST" : "GET",
      headers,
      ...(body
        ? { body: body instanceof FormData ? body : JSON.stringify(body) }
        : {}),
      redirect: "error",
    },
  };
}
export async function readModelJson(
  response,
  { action = "chat", signal } = {},
) {
  const maxBytes =
    action === "image"
      ? MODEL_RESPONSE_LIMITS.image
      : action === "models"
        ? MODEL_RESPONSE_LIMITS.models
        : MODEL_RESPONSE_LIMITS.text;
  const bytes = await readLimitedBody(response, {
    maxBytes,
    signal,
    label: "模型响应",
    code: "MODEL_RESPONSE_TOO_LARGE",
  });
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    if (error instanceof RangeError)
      fail("响应超过当前进程可解析的内存容量，请使用返回图片链接的接口。", 502);
    fail("接口返回非 JSON，请检查地址是否指向网页或登录页", 502);
  }
}
const textParts = (value) =>
  typeof value === "string"
    ? value
    : Array.isArray(value)
      ? value
          .filter((p) => !p.thought)
          .map((p) => p.text || "")
          .join("")
      : "";
export function normalizeModelResult(data, action, protocol) {
  if (!data || typeof data !== "object" || data.error)
    fail("服务返回错误或无效响应，请检查模型权限、参数与额度", 502);
  if (action === "ocr") {
    const text =
      typeof data.md_results === "string"
        ? data.md_results
        : typeof data.text === "string"
          ? data.text
          : Array.isArray(data.layout_details)
            ? data.layout_details
                .flat()
                .filter((item) => typeof item?.content === "string")
                .map((item) => item.content)
                .join("\n")
            : null;
    if (text === null) fail("OCR 返回结果缺少文字和版面信息", 502);
    return { text: text.trim() };
  }
  if (action === "models") {
    const items = Array.isArray(data) ? data : (data.data ?? data.models);
    if (!Array.isArray(items))
      fail("接口未返回模型列表；可手动填写模型 ID", 502);
    const models = [
      ...new Map(
        items
          .map((item) => {
            const id =
              typeof item === "string" ? item : (item?.id ?? item?.name);
            return typeof id === "string" && id.trim()
              ? [
                  id.replace(/^models\//, ""),
                  {
                    id: id.replace(/^models\//, ""),
                    name: item.displayName || item.display_name || id,
                    ...(readModelModalities(item)
                      ? { modalities: readModelModalities(item) }
                      : {}),
                  },
                ]
              : null;
          })
          .filter(Boolean),
      ).values(),
    ].sort((a, b) => a.id.localeCompare(b.id));
    return { models };
  }
  const parts = data.candidates?.[0]?.content?.parts;
  if (action === "image") return normalizeImageResult(data, protocol);

  const text =
    protocol === "anthropic"
      ? textParts(data.content)
      : protocol === "gemini"
        ? textParts(parts)
        : protocol === "responses"
          ? data.output_text ||
            (data.output || [])
              .filter((o) => o.type === "message")
              .map((o) => textParts(o.content))
              .join("\n")
          : textParts(data.choices?.[0]?.message?.content);
  const outputTruncated =
    data.choices?.[0]?.finish_reason === "length" ||
    data.stop_reason === "max_tokens" ||
    data.candidates?.[0]?.finishReason === "MAX_TOKENS" ||
    data.incomplete_details?.reason === "max_output_tokens";
  // Never execute a partial tool instruction or present a partial answer as complete.
  if (outputTruncated)
    throw Object.assign(
      new Error(
        "回答达到单次输出长度上限，尚未完成。请在模型高级设置中增大输出上限；这不代表账户余额不足。",
      ),
      {
        status: 502,
        outputTruncated: true,
        partialText: text || undefined,
      },
    );
  if (!text?.trim()) fail("模型未返回正文。", 502);
  const tokens =
    data.usage?.completion_tokens ??
    data.usage?.output_tokens ??
    data.usageMetadata?.candidatesTokenCount;
  return {
    text,
    ...(Number.isFinite(tokens) && tokens >= 0 ? { outputTokens: tokens } : {}),
  };
}
export async function forwardModel(
  input,
  fetcher = modelFetch,
  externalSignal,
  onProgress,
) {
  const start = performance.now();
  let diagnostics;
  let providerDetail;
  let usage = null;
  const connectionOnly = input?.action === "connection";
  try {
    if (input?.config)
      input = { ...input, config: resolveModelProfile(input.config) };
    if (connectionOnly && !isKrea(input.config)) {
      if (!input.config?.modelId?.trim()) fail("请填写服务商提供的准确模型 ID");
      input = { ...input, action: "models" };
    }
    // Old timeoutSeconds settings deliberately do not impose a model deadline.
    const signal = externalSignal || new AbortController().signal;
    const readJson = (response) =>
      readModelJson(response, { action: input.action, signal });
    if (input?.action === "image") onProgress?.({ stage: "preparing" });
    input = await resolveReferenceImages(
      input,
      fetcher,
      signal,
      isYishangImage(input),
    );
    const { url, options } = buildModelRequest(input);
    diagnostics = describeModelRequest(input, { url, options });
    if (isKrea(input.config)) {
      const result = await runKrea(
        input,
        { url, options },
        fetcher,
        signal,
        readJson,
        onProgress,
      );
      return {
        ...result,
        ...diagnostics,
        ok: true,
        httpStatus: 200,
        elapsedMs: Math.round(performance.now() - start),
        checkedAt: new Date().toISOString(),
      };
    }
    if (isYishangImage(input) && input.imageResolution)
      diagnostics.requestDetails += `\n清晰度选择：${input.imageResolution}；此接口文档未定义独立清晰度参数，实际规格由完整模型 ID 决定，软件未改写模型名。`;
    if (isApilioBanana(input) || isYishangImage(input)) {
      const runner = isYishangImage(input) ? runYishangImage : runApilioImage;
      const result = await runner(
        input,
        { url, options },
        fetcher,
        signal,
        readJson,
        normalizeImageResult,
        (detail) => {
          providerDetail = detail;
        },
        onProgress,
      );
      return {
        ...result,
        ...diagnostics,
        providerDetail,
        ok: true,
        elapsedMs: Math.round(performance.now() - start),
        checkedAt: new Date().toISOString(),
      };
    }
    if (isEvolinkImage(input)) {
      const result = await runEvolinkImage(
        input,
        { url, options },
        fetcher,
        signal,
        readJson,
        2000,
        onProgress,
      );
      return {
        ...result,
        ok: true,
        httpStatus: 200,
        elapsedMs: Math.round(performance.now() - start),
        checkedAt: new Date().toISOString(),
      };
    }
    const fetchJson = async (target) => {
      const upstream = await fetcher(target, { ...options, signal });
      if (!upstream.ok) {
        throw await modelServiceError(upstream, input);
      }
      const data = /text\/event-stream/i.test(
        upstream.headers.get("content-type") || "",
      )
        ? await readChatStream(upstream, { signal, onProgress })
        : await readJson(upstream);
      providerDetail = describeModelResponse(data, upstream, input);
      return { data, status: upstream.status };
    };
    if (input.action === "image") onProgress?.({ stage: "generating" });
    let { data, status } = await fetchJson(url);
    usage = data.usage || data.usageMetadata || null;
    let result = normalizeModelResult(
      data,
      input.action,
      input.config.protocol || "openai",
    );
    if (input.action === "models") {
      const seen = new Set();
      let pages = 1;
      while (data.nextPageToken || data.has_more) {
        const cursor = data.nextPageToken || data.last_id;
        if (!cursor || seen.has(cursor) || pages >= 20)
          fail("模型列表分页未完成，请缩小服务端列表或手动填写模型 ID", 502);
        seen.add(cursor);
        pages++;
        const next = new URL(url);
        next.searchParams.set(
          data.nextPageToken ? "pageToken" : "after_id",
          cursor,
        );
        ({ data } = await fetchJson(next.href));
        result.models.push(
          ...normalizeModelResult(data, "models", input.config.protocol).models,
        );
      }
      result.models = [
        ...new Map(result.models.map((m) => [m.id, m])).values(),
      ].sort((a, b) => a.id.localeCompare(b.id));
    }
    if (input.action === "image") onProgress?.({ stage: "receiving" });
    if (connectionOnly) {
      const modelId = input.config.modelId.trim().replace(/^models\//, "");
      const available = result.models.some((model) => model.id === modelId);
      return {
        ok: available,
        connectionOnly: true,
        modelAvailable: available,
        ...diagnostics,
        providerDetail,
        httpStatus: status,
        ...(!available
          ? {
              error:
                "接口连接成功，但返回列表中没有这个模型 ID。请核对完整名称；部分平台不会列出全部可调用模型，可保存后实际使用。",
            }
          : {}),
        elapsedMs: Math.round(performance.now() - start),
        checkedAt: new Date().toISOString(),
      };
    }
    return {
      ...result,
      ...diagnostics,
      providerDetail,
      usage,
      ok: true,
      httpStatus: status,
      elapsedMs: Math.round(performance.now() - start),
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    const transport = transportFailure(error);
    const aborted =
      error.name === "AbortError" || error.name === "TimeoutError";
    return {
      ok: false,
      usage,
      ...(connectionOnly ? { connectionOnly: true } : {}),
      ...diagnostics,
      ...(error.providerDetail || providerDetail
        ? { providerDetail: error.providerDetail || providerDetail }
        : {}),
      httpStatus: error.status,
      errorCategory:
        error.category || (aborted ? "aborted" : transport.category),
      transportCode: transport.transportCode,
      retryAfterMs: error.retryAfterMs,
      rateLimits: error.rateLimits,
      elapsedMs: Math.round(performance.now() - start),
      checkedAt: new Date().toISOString(),
      ...(error.taskId ? { taskId: error.taskId } : {}),
      ...(error.outputTruncated ? { outputTruncated: true } : {}),
      ...(error.outputTruncated && error.partialText
        ? { partialText: error.partialText }
        : {}),
      error:
        connectionOnly && [404, 405].includes(error.status)
          ? "平台未提供可用的模型列表接口，无法通过只读方式验证；可保存配置后实际调用。未发送生图或对话请求。"
          : error.status
            ? error.message
            : aborted
              ? externalSignal?.aborted
                ? "请求已停止；服务端可能仍在处理，请核对后再重试"
                : "连接已中断或服务商超时；请核对服务商记录后再重试"
              : transport.message,
    };
  }
}
export function modelMiddleware(fetcher = modelFetch) {
  return async (req, res, next) => {
    if (req.url?.split("?")[0] !== "/api/studio/model") return next();
    let status = 200,
      payload;
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      if (
        req.method !== "POST" ||
        req.headers["x-studio-request"] !== "model" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
          req.socket.remoteAddress,
        )
      )
        fail("仅允许软件内的模型请求", 403);
      if (req.headers.origin) {
        let origin;
        try {
          origin = new URL(req.headers.origin);
        } catch {
          fail("来源无效", 403);
        }
        if (
          origin.host !== req.headers.host ||
          !["http:", "https:"].includes(origin.protocol)
        )
          fail("来源不匹配", 403);
      }
      if (!String(req.headers["content-type"]).startsWith("application/json"))
        fail("请使用 JSON 请求");
      const chunks = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > MODEL_BODY_LIMIT) fail("请求内容过大（最多 176 MB）", 413);
        chunks.push(part);
      }
      let input;
      try {
        input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        fail("请求格式不正确");
      }
      if (input.streamProgress === true && input.action === "image") {
        res.writeHead(200, {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Accel-Buffering": "no",
        });
        res.flushHeaders?.();
        const progress = (value) => {
          if (!res.destroyed)
            res.write(
              JSON.stringify({ type: "progress", progress: value }) + "\n",
            );
        };
        const data = await forwardModel(
          input,
          fetcher,
          controller.signal,
          progress,
        );
        if (!res.destroyed)
          res.end(JSON.stringify({ type: "result", data }) + "\n");
        return;
      }
      payload = { data: await forwardModel(input, fetcher, controller.signal) };
    } catch (error) {
      status = error.status || 502;
      payload = { error: error.status ? error.message : "模型接口处理失败" };
    }
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(payload));
  };
}
export default function modelBridge() {
  const install = (server) => {
    server.middlewares.use(modelMiddleware());
  };
  return {
    name: "studio-model-bridge",
    configureServer: install,
    configurePreviewServer: install,
  };
}
