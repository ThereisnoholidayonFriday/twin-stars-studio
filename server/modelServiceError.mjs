import { providerErrorDetail } from "./modelDiagnostics.mjs";
/** Read a bounded provider error; do not expose keys or arbitrary HTML. */
export async function modelServiceError(response, input) {
  let text = "";
  const reader = response.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder();
    let size = 0;
    try {
      while (size < 65536) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value.subarray(0, 65536 - size), {
          stream: true,
        });
        size += value.byteLength;
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = {};
  }
  const code = String(
    data?.error?.code || data?.error?.type || data?.code || "",
  ).toLowerCase();
  const status = response.status;
  const description = [data?.error?.message, data?.message]
    .filter((value) => typeof value === "string")
    .join(" ")
    .slice(0, 4096)
    .toLowerCase();
  const retry = response.headers.get("retry-after");
  let retryAfterMs = retry
    ? /^\d+(?:\.\d+)?$/.test(retry)
      ? Number(retry) * 1000
      : Math.max(0, Date.parse(retry) - Date.now())
    : undefined;
  const rateLimits = {};
  for (const name of [
    "x-ratelimit-limit-requests",
    "x-ratelimit-remaining-requests",
    "x-ratelimit-reset-requests",
    "x-ratelimit-limit-tokens",
    "x-ratelimit-remaining-tokens",
    "x-ratelimit-reset-tokens",
  ]) {
    const value = response.headers.get(name);
    if (value && /^[\d.smh :T+Z-]{1,80}$/.test(value)) rateLimits[name] = value;
  }
  for (const name of ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"]) {
    const value = rateLimits[name] || "";
    if (/^(?:\d+(?:\.\d+)?(?:ms|s|m|h))+$/.test(value)) {
      const ms = [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)].reduce((sum, m) => sum + Number(m[1]) * ({ ms: 1, s: 1000, m: 60000, h: 3600000 }[m[2]]), 0);
      retryAfterMs = Math.max(retryAfterMs || 0, ms);
    }
  }
  let message, category;
  if (
    /insufficient_(?:(?:user|token)_)?quota|credit_balance|quota_exceeded|billing_hard_limit/.test(
      code,
    ) ||
    status === 402 ||
    (status === 429 && /insufficient.{0,20}(?:quota|balance|credit)|quota.{0,20}(?:exceeded|exhausted)|余额不足|额度不足/.test(description))
  ) {
    category = "quota";
    message = /insufficient_token_quota/.test(code)
      ? "服务商 API Key 的可用额度不足，请调整该密钥额度后手动重试"
      : "服务商账户可用额度不足，请补足余额或检查账户用量上限后手动重试";
  } else if (status === 401 || /invalid_api_key|authentication/.test(code)) {
    category = "authentication";
    message = "认证失败，请检查 API Key 与接口地址是否对应";
  } else if (status === 403) {
    category = "permission";
    message = "无访问权限，请检查模型权限或地区限制";
  } else if (
    /unsupported request url path|unsupported (?:api |request )?(?:path|endpoint)|不支持.*(?:接口路径|请求路径)/.test(
      description,
    )
  ) {
    category = "configuration";
    message =
      "当前模型通道不支持此请求路径，请检查图片接口适配；未自动重试生成";
  } else if (status === 404 || /model_not_found/.test(code)) {
    category = "configuration";
    message = "接口或模型不存在，请检查协议、接口路径与模型 ID";
  } else if (status === 405) {
    category = "configuration";
    message =
      "请求方法与接口路径不匹配，请检查平台适配和 API 地址；这不代表 Key 无效";
  } else if (status === 429) {
    category = "rate_limit";
    message = `服务商请求限流${retryAfterMs > 0 ? `；服务商建议等待 ${Math.ceil(retryAfterMs / 1000)} 秒` : "；已保存进度，稍后可恢复未完成项"}。可能涉及并发数、请求频率或 Token 限额`;
  } else if (/context_length|max_tokens|token_limit/.test(code)) {
    category = "context_limit";
    message =
      "输入或输出长度超过模型限制，请减少历史资料或调整高级设置中的输出上限";
  } else if (status === 400 || status === 422) {
    category = "parameters";
    message =
      "服务商拒绝请求参数，请检查模型能力、接口协议、图片尺寸与参考图格式";
    // Map known field names to our own explanations, never print provider
    // messages, which may echo credentials, prompts or image data.
    const detail = [
      data?.error?.param,
      data?.error?.message,
      data?.message,
      code,
    ]
      .filter((value) => typeof value === "string")
      .join(" ")
      .slice(0, 4096)
      .toLowerCase();
    if (/aspect[_ ]?ratio|宽高比|画幅比例/.test(detail))
      message = "服务商拒绝当前画幅比例，请核对该模型支持的比例";
    else if (/image[_ ]?size|resolution|\bsize\b|分辨率/.test(detail))
      message =
        "服务商拒绝图片尺寸或清晰度，请核对 1K／2K／4K 与模型版本是否匹配";
    else if (/image\[\]|image_url|base64|mime|\bimage\b|参考图/.test(detail))
      message =
        "服务商拒绝参考图片参数，请检查图片服务适配、图片格式与参考图数量";
    else if (/\bmodel\b|模型/.test(detail))
      message =
        "服务商拒绝当前模型，请检查实际模型 ID、接口协议与该账户的模型权限";
  } else if (status === 408 || status === 504 || status === 524) {
    category = "provider_timeout";
    message =
      status === 524
        ? "服务商网关等待模型响应超时，软件未主动设置调用时限；请核对服务商任务记录后再重试"
        : "服务商或网关超时，软件未主动设置调用时限；请核对服务商任务记录后再重试";
  } else {
    category = "provider";
    message = "模型服务暂时不可用，请核对服务商记录后再重试";
  }
  return Object.assign(new Error(`HTTP ${status} · ${message}`), {
    status,
    category,
    retryAfterMs: Number.isFinite(retryAfterMs) ? retryAfterMs : undefined,
    rateLimits,
    providerDetail: providerErrorDetail(data, response, input),
  });
}
