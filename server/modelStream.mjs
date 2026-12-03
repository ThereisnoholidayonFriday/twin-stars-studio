// The official GLM chat API supports OpenAI SSE. Keep transport parsing separate
// from model output validation; never treat a disconnected stream as success.
export async function readChatStream(response, { signal, onProgress } = {}) {
  const reader = response.body?.getReader();
  if (!reader)
    throw Object.assign(new Error("模型未返回响应正文"), { status: 502 });
  const decoder = new TextDecoder();
  let buffer = "",
    content = "",
    reasoning = false,
    finish = null,
    done = false;
  let bytes = 0,
    lastReport = 0,
    usage;
  const report = (force = false) => {
    if (force || Date.now() - lastReport >= 1000) {
      lastReport = Date.now();
      onProgress?.({
        stage: content ? "receiving" : reasoning ? "thinking" : "requesting",
        outputCharacters: content.length,
      });
    }
  };
  const line = (value) => {
    if (!value.startsWith("data:")) return;
    const raw = value.slice(5).trim();
    if (!raw) return;
    if (raw === "[DONE]") {
      done = true;
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw Object.assign(new Error("模型流式响应格式无效，已停止接收"), {
        status: 502,
        category: "response",
      });
    }
    if (data.error)
      throw Object.assign(
        new Error("模型在输出过程中返回错误，请核对服务商调用记录"),
        { status: 502, category: "provider" },
      );
    const choice = data.choices?.[0];
    if (typeof choice?.delta?.content === "string")
      content += choice.delta.content;
    if (choice?.delta?.reasoning_content) reasoning = true;
    if (choice?.finish_reason) finish = choice.finish_reason;
    if (data.usage) usage = data.usage;
    report();
  };
  try {
    for (;;) {
      signal?.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 16 * 1024 * 1024)
        throw Object.assign(new Error("模型响应超过读取上限"), { status: 502 });
      buffer += decoder.decode(chunk.value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        line(buffer.slice(0, index).replace(/\r$/, ""));
        buffer = buffer.slice(index + 1);
      }
      if (done) break;
    }
    buffer += decoder.decode();
    if (buffer.trim()) line(buffer.trim());
    if (!done && !finish)
      throw Object.assign(
        new Error("模型输出途中断开，未收到完成标记；请核对服务商记录后重试"),
        { status: 502, category: "stream_interrupted" },
      );
    report(true);
    return {
      choices: [{ message: { content }, finish_reason: finish || "stop" }],
      usage,
    };
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function transportFailure(error) {
  const code = String(error?.cause?.code || error?.code || "");
  const known = {
    ENOTFOUND: ["dns", "服务地址无法解析，请核对接口地址或 DNS 网络"],
    EAI_AGAIN: ["dns", "服务地址解析暂时失败，请稍后重试"],
    ECONNREFUSED: ["connection", "模型服务拒绝连接，请检查接口地址与端口"],
    ECONNRESET: [
      "connection_reset",
      "连接被服务端或中间网关断开；请核对服务商记录后重试",
    ],
    UND_ERR_SOCKET: [
      "connection_reset",
      "连接被服务端或中间网关断开；请核对服务商记录后重试",
    ],
    UND_ERR_CONNECT_TIMEOUT: [
      "connect_timeout",
      "连接模型服务超时，请检查网络和接口地址",
    ],
    UND_ERR_HEADERS_TIMEOUT: [
      "response_timeout",
      "等待模型响应超时，请核对服务商任务记录",
    ],
    UND_ERR_BODY_TIMEOUT: [
      "response_timeout",
      "模型输出等待超时，请核对服务商任务记录",
    ],
    CERT_HAS_EXPIRED: ["certificate", "模型服务证书已过期，请联系接口服务商"],
    DEPTH_ZERO_SELF_SIGNED_CERT: [
      "certificate",
      "模型服务证书不受信任，请核对服务地址与证书",
    ],
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: [
      "certificate",
      "模型服务证书链验证失败，请检查服务商证书或网络代理",
    ],
  };
  const entry = known[code] || [
    "transport",
    "模型连接中断，未收到有效响应；请核对网络与服务商调用记录",
  ];
  return {
    transportCode: known[code] ? code : undefined,
    category: entry[0],
    message: entry[1],
  };
}
