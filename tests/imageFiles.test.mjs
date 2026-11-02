import { expect, it, vi } from "vitest";
import path from "node:path";
import fs from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import {
  imageFilename,
  readImageSource,
  saveImageFile,
} from "../desktop/image-files.cjs";

const encoded =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const source = `data:image/png;base64,${encoded}`;
const original = Buffer.from(encoded, "base64");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
it("saves the original bytes without a canvas, frame, resize or format conversion", async () => {
  const directory = path.resolve("release/image-save-contract");
  await fs.mkdir(directory, { recursive: true });
  const output = path.join(directory, `${randomUUID()}.png`);
  const choosePath = vi.fn(async () => ({ canceled: false, filePath: output }));
  expect(
    await saveImageFile(
      { source, name: "Banana 2.1.png" },
      { downloadsPath: directory, choosePath },
    ),
  ).toMatchObject({ status: "saved", filePath: output });
  expect(hash(await fs.readFile(output))).toBe(hash(original));
  expect(choosePath.mock.calls[0][0].defaultPath).toBe(
    path.join(directory, "Banana 2.1.png"),
  );
  expect(choosePath.mock.calls[0][0].properties).toContain(
    "showOverwriteConfirmation",
  );
});
it("does not write or report success when the user cancels", async () => {
  const write = vi.fn();
  expect(
    await saveImageFile(
      { source, name: "取消" },
      {
        downloadsPath: ".",
        choosePath: async () => ({ canceled: true }),
        write,
      },
    ),
  ).toEqual({ status: "cancelled" });
  expect(write).not.toHaveBeenCalled();
});
it("reports disk failure instead of success", async () => {
  await expect(
    saveImageFile(
      { source },
      {
        downloadsPath: ".",
        choosePath: async () => ({ filePath: "test.png" }),
        write: async () => {
          throw new Error("disk full");
        },
      },
    ),
  ).rejects.toThrow("disk full");
});
it("fetches a provider image without credentials and preserves its original bytes", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(original, { headers: { "Content-Type": "image/png" } }),
  );
  const result = await readImageSource(
    "https://images.example/result",
    fetcher,
  );
  expect(hash(result.bytes)).toBe(hash(original));
  expect(fetcher.mock.calls[0][1]).toMatchObject({
    credentials: "omit",
    redirect: "error",
    headers: { Accept: "image/*" },
  });
  expect(result.extension).toBe("png");
});
it.each([
  "file:///C:/secret.txt",
  "javascript:alert(1)",
  "http://remote.example/image",
  "https://user:password@example.com/a",
])("rejects unsafe sources before any download: %s", async (url) => {
  const fetcher = vi.fn();
  await expect(readImageSource(url, fetcher)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects expired image URLs and non-image responses without opening the save dialog", async () => {
  const choosePath = vi.fn();
  for (const response of [
    new Response("expired", { status: 403 }),
    new Response("<html>error</html>"),
  ]) {
    await expect(
      saveImageFile(
        { source: "https://images.example/x" },
        { downloadsPath: ".", choosePath, fetcher: async () => response },
      ),
    ).rejects.toThrow();
  }
  expect(choosePath).not.toHaveBeenCalled();
});
it("rejects an oversized declared image before reading its body", async () => {
  const cancel = vi.fn();
  const response = new Response(new ReadableStream({ cancel }), {
    headers: { "content-length": String(2401 * 1024 * 1024) },
  });
  await expect(
    readImageSource("https://images.example/x", async () => response),
  ).rejects.toThrow("2400 MB");
  expect(cancel).toHaveBeenCalledOnce();
});
it("sanitizes Windows filenames while preserving dotted model names", () => {
  expect(imageFilename("Banana 2.1", "png")).toBe("Banana 2.1.png");
  expect(imageFilename("../CON.png", "png")).not.toContain("/");
  expect(imageFilename("CON", "webp")).toBe("图片-CON.webp");
});
