export const MODEL_BODY_LIMIT = 176 * 1024 * 1024;
const IMAGE_LIMIT = 8 * 1024 * 1024;
const TOTAL_LIMIT = 128 * 1024 * 1024;
const invalid = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};
function mimeOf(bytes) {
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  invalid("引用图片必须为 PNG、JPEG 或 WebP 格式");
}
export function parseImage(value) {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil((IMAGE_LIMIT * 4) / 3) + 100
  )
    invalid("每张引用图片不能超过 8 MB");
  const match =
    /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/\r\n]+={0,2})$/.exec(
      value,
    );
  if (!match) invalid("引用图片数据无效，请重新添加图片");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > IMAGE_LIMIT)
    invalid("每张引用图片不能超过 8 MB");
  const mime = mimeOf(bytes);
  if (mime !== match[1]) invalid("引用图片格式与内容不匹配");
  return {
    mime,
    bytes,
    data: bytes.toString("base64"),
    url: `data:${mime};base64,${bytes.toString("base64")}`,
  };
}
export function parseImages(values = []) {
  if (!Array.isArray(values) || values.length > 16)
    invalid("每次最多引用 16 张图片");
  const images = values.map(parseImage);
  if (images.reduce((sum, image) => sum + image.bytes.length, 0) > TOTAL_LIMIT)
    invalid("引用图片总大小不能超过 128 MB");
  return images;
}
// Fetch only user-selected image resources, never forwarding provider credentials.
// This also supports generated image URLs that do not enable browser CORS.
export async function resolveReferenceImages(
  input,
  fetcher,
  signal,
  preserveImageUrls = false,
) {
  const lists = [
    input.images,
    ...(Array.isArray(input.messages)
      ? input.messages.map((m) => m?.images)
      : []),
  ].filter((v) => v !== undefined);
  if (lists.some((v) => !Array.isArray(v)) || lists.flat().length > 16)
    invalid("每次最多引用 16 张图片");
  let total = 0;
  const resolve = async (value) => {
    if (typeof value !== "string") invalid("引用图片地址无效");
    let dataUrl = value;
    if (!value.startsWith("data:")) {
      let url;
      try {
        url = new URL(value);
      } catch {
        invalid("引用图片地址无效");
      }
      if (
        url.username ||
        url.password ||
        url.hash ||
        !(
          url.protocol === "https:" ||
          (url.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
        )
      )
        invalid("引用图片需为 HTTPS 地址或本机图片");
      const response = await fetcher(url.href, {
        signal,
        redirect: "error",
        credentials: "omit",
        headers: { Accept: "image/png,image/jpeg,image/webp" },
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        invalid("无法读取引用图片，地址可能已过期，请重新上传原图");
      }
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          size += chunk.length;
          if (size > IMAGE_LIMIT) {
            await reader.cancel();
            invalid("每张引用图片不能超过 8 MB");
          }
          chunks.push(Buffer.from(chunk));
        }
      } finally {
        reader.releaseLock();
      }
      const bytes = Buffer.concat(chunks);
      dataUrl = `data:${mimeOf(bytes)};base64,${bytes.toString("base64")}`;
    }
    const image = parseImage(dataUrl);
    total += image.bytes.length;
    if (total > TOTAL_LIMIT) invalid("引用图片总大小不能超过 128 MB");
    return image.url;
  };
  const result = { ...input };
  // Only preserve validated, user-selected HTTPS image links for providers whose
  // image array supports URLs. Never trust this internal field from the caller.
  delete result.imageSourceUrls;
  if (input.images !== undefined) {
    result.images = [];
    for (const value of input.images) result.images.push(await resolve(value));
    if (preserveImageUrls)
      result.imageSourceUrls = input.images.map((value) =>
        value.startsWith("https://") ? value : undefined,
      );
  }
  if (Array.isArray(input.messages)) {
    result.messages = [];
    for (const message of input.messages) {
      const next = { ...message };
      if (message?.images !== undefined) {
        next.images = [];
        for (const value of message.images)
          next.images.push(await resolve(value));
      }
      result.messages.push(next);
    }
  }
  return result;
}
