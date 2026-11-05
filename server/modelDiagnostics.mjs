import { createHash } from "node:crypto";

export function redactDiagnostic(value, input = {}) {
  let text = String(value || "");
  const secrets = [input.token, input.config?.apiKey].filter(
    (value) => typeof value === "string" && value.length > 3,
  );
  for (const secret of secrets) text = text.split(secret).join("[密钥已隐藏]");
  return text
    .replace(/Bearer\s+\S+/gi, "Bearer [已隐藏]")
    .replace(
      /\b(?:sk-[\w-]{12,}|AIza[\w-]{20,}|github_pat_[\w]+)\b/g,
      "[密钥已隐藏]",
    )
    .replace(/data:image\/[^\s"']+/gi, "[图片数据已隐藏]")
    .replace(/[A-Za-z0-9+/]{160,}={0,2}/g, "[长编码已隐藏]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        parsed.username = "";
        parsed.password = "";
        parsed.search = "";
        parsed.hash = "";
        return parsed.href;
      } catch {
        return "[链接已隐藏]";
      }
    });
}

/** Describe the final outgoing body, never Authorization or image contents. */
export function describeModelRequest(input, request) {
  const form = request.options.body instanceof FormData;
  const body = form
    ? request.options.body
    : JSON.parse(request.options.body || "{}");
  const value = (name) => (form ? body.get(name) : body[name]);
  const config = body.generationConfig?.imageConfig || {};
  const model = value("model") || input.config.modelId || "未指定";
  const parts = body.contents?.flatMap((content) => content.parts || []) || [];
  const prompt =
    value("prompt") ||
    parts
      .filter((p) => typeof p.text === "string")
      .map((p) => p.text)
      .join("\n");
  const refs = form
    ? [...body.entries()]
        .filter(
          ([key, value]) =>
            ["image", "image[]"].includes(key) && value instanceof Blob,
        )
        .map(([, value]) => value)
    : [
        ...(Array.isArray(body.image) ? body.image : []),
        ...(Array.isArray(body.image_urls) ? body.image_urls : []),
        ...parts
          .filter((part) => part.inlineData)
          .map(
            (part) =>
              `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
          ),
        ...(body.messages || body.input || []).flatMap((message) =>
          Array.isArray(message.content)
            ? message.content.flatMap((part) => {
                if (part.type === "image_url") return [part.image_url?.url];
                if (part.type === "input_image") return [part.image_url];
                if (part.type === "image" && part.source?.data)
                  return [
                    `data:${part.source.media_type};base64,${part.source.data}`,
                  ];
                return [];
              })
            : [],
        ),
      ].filter(Boolean);
  const fields = form ? [...new Set(body.keys())] : Object.keys(body);
  const lines = [
    `请求地址：${request.url}`,
    ...(new URL(request.url).searchParams.get("async") === "true"
      ? ["执行方式：异步任务（async=true），一次提交后查询结果"]
      : []),
    ...(new URL(request.url).pathname.endsWith("/images/task")
      ? ["执行方式：异步图片任务，一次提交后按任务编号查询结果"]
      : []),
    `协议：${input.config.protocol || "openai"} · ${form ? "multipart/form-data" : "application/json"}`,
    `配置模型：${input.config.modelId || "未指定"}`,
    `实际模型：${model}`,
    `请求字段：${fields.join("、") || "无请求体"}`,
    `比例：${value("aspect_ratio") || config.aspectRatio || (input.aspectRatio === "auto" ? "Auto（未限定比例）" : "未单独指定")} · 清晰度：${value("image_size") || config.imageSize || value("quality") || value("resolution") || "未单独指定"} · 尺寸：${value("size") || "使用原生档位"}`,
    `输入图片：${(input.images || []).length + (input.messages || []).reduce((sum, message) => sum + (message.images?.length || 0), 0)} 张 · 实际发送：${refs.length} 张（按引用顺序）`,
  ];
  refs.forEach((ref, index) => {
    if (ref instanceof Blob) {
      lines.push(`图${index + 1}：${ref.type} · ${ref.size} 字节`);
      return;
    }
    if (typeof ref !== "string") return;
    if (ref.startsWith("https://")) {
      lines.push(
        `图${index + 1}：HTTPS 图片链接 · SHA256 ${createHash("sha256").update(ref).digest("hex").slice(0, 16)}`,
      );
      return;
    }
    if (!ref.startsWith("data:") && /^[A-Za-z0-9+/\r\n]+={0,2}$/.test(ref))
      ref = `data:image/unknown;base64,${ref}`;
    const match = /^data:(image\/[^;]+);base64,(.+)$/s.exec(ref);
    if (match)
      lines.push(
        `图${index + 1}：${match[1] === "image/unknown" ? "Base64（不含 MIME 前缀）" : match[1]} · ${Buffer.from(match[2], "base64").length} 字节 · SHA256 ${createHash("sha256").update(Buffer.from(match[2], "base64")).digest("hex").slice(0, 16)}`,
      );
  });
  if (prompt)
    lines.push(
      `提示词：${prompt.length} 字符 · SHA256 ${createHash("sha256").update(prompt).digest("hex").slice(0, 16)}`,
    );
  return {
    requestDetails: redactDiagnostic(lines.join("\n"), input),
    ...(prompt ? { requestPrompt: redactDiagnostic(prompt, input) } : {}),
  };
}

export function providerErrorDetail(data, response, input) {
  if (!input) return undefined;
  let message =
    typeof data?.error?.message === "string"
      ? data.error.message
      : typeof data?.error === "string"
        ? data.error
        : typeof data?.fail_reason === "string" && data.fail_reason
          ? data.fail_reason
          : typeof data?.message === "string"
            ? data.message
            : "";
  // Provider messages occasionally echo the full prompt or one of the chat messages.
  for (const text of [
    input.prompt,
    ...(input.messages || []).map((m) => m.content),
  ]) {
    if (typeof text === "string" && text.length > 0)
      for (const variant of [text, JSON.stringify(text).slice(1, -1)])
        message = message.split(variant).join("[提示词已隐藏]");
  }
  for (const ref of input.images || []) {
    if (typeof ref === "string" && ref.startsWith("data:")) {
      message = message.split(ref).join("[图片数据已隐藏]");
      message = message
        .split(ref.slice(ref.indexOf(",") + 1))
        .join("[图片数据已隐藏]");
    }
  }
  message = redactDiagnostic(message, input).slice(0, 1200);
  const safeIdentifier = (value) =>
    typeof value === "string" && /^[a-zA-Z0-9_.:\[\]-]{1,120}$/.test(value)
      ? redactDiagnostic(value, input)
      : "";
  const code = safeIdentifier(
    data?.error?.code || data?.error?.type || data?.code,
  );
  const param = safeIdentifier(data?.error?.param);
  const requestId = safeIdentifier(
    response.headers.get("x-request-id") || response.headers.get("request-id"),
  );
  return [
    `服务商状态：HTTP ${response.status}`,
    code && !["success", "0", "200"].includes(code) && `服务商错误码：${code}`,
    param && `被拒绝字段：${param}`,
    requestId && `服务商请求 ID：${requestId}`,
    message && `服务商说明（已脱敏）：${message}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Store structure and lengths, not response image bytes, URLs, prompts or arbitrary values. */
export function describeModelResponse(data, response, input) {
  const shape = (value, depth = 0) => {
    if (value === null) return "null";
    if (Array.isArray(value))
      return `array(${value.length})${depth < 4 && value.length ? `[${shape(value[0], depth + 1)}]` : ""}`;
    if (typeof value === "object") {
      if (depth >= 5) return "object";
      return `{${Object.entries(value)
        .slice(0, 16)
        .map(
          ([key, child]) =>
            `${/^[a-zA-Z0-9_]{1,50}$/.test(key) ? key : "[字段]"}:${shape(child, depth + 1)}`,
        )
        .join(",")}}`;
    }
    return typeof value === "string" ? `string(${value.length})` : typeof value;
  };
  const task =
    data?.data && !Array.isArray(data.data) && typeof data.data === "object"
      ? data.data
      : data;
  const taskId = task?.task_id || (task?.status ? task?.id : undefined);
  const safeTaskId =
    typeof taskId === "string" && /^[a-zA-Z0-9_-]{1,180}$/.test(taskId)
      ? taskId
      : undefined;
  const status =
    typeof task?.status === "string" && /^[A-Za-z_]{1,40}$/.test(task.status)
      ? task.status
      : undefined;
  const reason =
    task?.fail_reason ||
    (task?.status ? task?.message || task?.error?.message : undefined);
  const detailData = reason ? { ...data, fail_reason: reason } : data;
  return [
    providerErrorDetail(detailData, response, input),
    safeTaskId && `服务商任务 ID：${redactDiagnostic(safeTaskId, input)}`,
    status && `任务状态：${status}`,
    `返回结构：${shape(data).slice(0, 1400)}`,
  ]
    .filter(Boolean)
    .join("\n");
}
