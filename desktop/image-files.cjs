const path = require("node:path");
const fs = require("node:fs/promises");
const LIMIT = 2400 * 1024 * 1024;

function imageExtension(bytes) {
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpg";
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp";
  if (/^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6))) return "gif";
  if (bytes.toString("ascii", 0, 2) === "BM") return "bmp";
  if (
    bytes.toString("ascii", 4, 8) === "ftyp" &&
    /^(avif|avis)$/.test(bytes.toString("ascii", 8, 12))
  )
    return "avif";
  throw new Error(
    "图片文件无效或格式不支持，未保存。可在图片编辑器中导出 PNG。",
  );
}
function imageFilename(name, extension) {
  let base =
    (typeof name === "string" ? name : "图片")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/\.(png|jpe?g|webp|gif|bmp|avif)$/i, "")
      .replace(/[. ]+$/g, "")
      .slice(0, 120)
      .trim() || "图片";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base))
    base = `图片-${base}`;
  return `${base}.${extension}`;
}
async function readImageSource(source, fetcher = fetch) {
  if (
    typeof source !== "string" ||
    source.length > Math.ceil((LIMIT * 4) / 3) + 200
  )
    throw new Error("图片超过 2400 MB 或地址无效。");
  let bytes;
  if (source.startsWith("data:")) {
    const match =
      /^data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/\r\n]+={0,2})$/.exec(
        source,
      );
    if (!match) throw new Error("图片数据无效。");
    bytes = Buffer.from(match[1], "base64");
  } else {
    const url = new URL(source);
    if (
      url.username ||
      url.password ||
      !(
        url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      )
    )
      throw new Error("仅支持图片数据、HTTPS 图片地址或本机测试图片。");
    const response = await fetcher(url.href, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: { Accept: "image/*" },
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error("无法下载图片，链接可能已过期。");
    }
    if (Number(response.headers.get("content-length")) > LIMIT) {
      await response.body.cancel();
      throw new Error("图片超过 2400 MB，未保存。");
    }
    const reader = response.body.getReader(),
      chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > LIMIT) {
          await reader.cancel();
          throw new Error("图片超过 2400 MB，未保存。");
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    bytes = Buffer.concat(chunks);
  }
  if (!bytes.length || bytes.length > LIMIT)
    throw new Error("图片为空或超过 2400 MB。");
  return { bytes, extension: imageExtension(bytes) };
}
async function saveImageFile(
  request,
  { choosePath, downloadsPath, fetcher, write = fs.writeFile },
) {
  const { bytes, extension } = await readImageSource(request?.source, fetcher);
  const selection = await choosePath({
    title: "保存原图",
    defaultPath: path.join(
      downloadsPath,
      imageFilename(request?.name, extension),
    ),
    filters: [
      { name: `${extension.toUpperCase()} 图片`, extensions: [extension] },
    ],
    properties: ["showOverwriteConfirmation"],
  });
  if (selection.canceled || !selection.filePath) return { status: "cancelled" };
  await write(selection.filePath, bytes);
  return { status: "saved", filePath: selection.filePath };
}
module.exports = {
  imageExtension,
  imageFilename,
  readImageSource,
  saveImageFile,
};
