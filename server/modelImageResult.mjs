// Accept only explicit image fields. Never treat arbitrary response text as an image.
function imageValue(item) {
  if (!item || typeof item !== "object") return null;
  for (const value of [item.b64_json, item.url]) {
    if (typeof value !== "string" || !value) continue;
    const inline = /^data:image\/(?:png|jpeg|webp);base64,([\s\S]+)$/i.exec(
      value,
    );
    const encoded = (inline?.[1] || value).replace(/[\r\n]/g, "");
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      const bytes = Buffer.from(encoded, "base64");
      const mime = bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? "image/png"
        : bytes[0] === 255 && bytes[1] === 216
          ? "image/jpeg"
          : bytes.toString("ascii", 0, 4) === "RIFF" &&
              bytes.toString("ascii", 8, 12) === "WEBP"
            ? "image/webp"
            : null;
      if (mime) return `data:${mime};base64,${encoded}`;
    }
    if (value === item.url) {
      try {
        const url = new URL(value);
        if (
          ["https:", "http:"].includes(url.protocol) &&
          !url.username &&
          !url.password
        )
          return url.href;
      } catch {}
    }
  }
  return null;
}

export function normalizeImageResult(data, protocol = "openai") {
  const parts = data?.candidates?.[0]?.content?.parts;
  const items =
    protocol === "gemini"
      ? (Array.isArray(parts) ? parts : [])
          .filter((p) => p && !p.thought)
          .map((p) => p.inlineData || p.inline_data)
          .filter(Boolean)
          .map((p) => ({ b64_json: p.data }))
      : Array.isArray(data?.data)
        ? data.data
        : [];
  const images = items.map(imageValue).filter(Boolean);
  if (data?.error || !images.length)
    throw Object.assign(
      new Error(
        "服务商响应中没有可用图片，请查看调用详情中的返回状态和说明；未自动重新提交。",
      ),
      { status: 502, category: "response" },
    );
  return { images };
}
