import { expect, it } from "vitest";
import { normalizeImageResult } from "../server/modelImageResult.mjs";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7L8AAAAASUVORK5CYII=";
it.each([
  { b64_json: png },
  { b64_json: `data:image/png;base64,${png}` },
  { url: `data:image/png;base64,${png}` },
])("reads raw and data URI images", (item) => {
  expect(normalizeImageResult({ data: [item] }).images).toEqual([
    `data:image/png;base64,${png}`,
  ]);
});
it("detects the actual JPEG type instead of mislabelling it PNG", () => {
  expect(
    normalizeImageResult({ data: [{ b64_json: "/9j/2Q==" }] }).images[0],
  ).toMatch(/^data:image\/jpeg/);
});
it.each([
  {},
  { data: {} },
  { data: [null, "string", { b64_json: "not an image" }] },
  { data: [{ url: "javascript:alert(1)" }] },
  { data: [{ url: "https://user:password@example.com/file.png" }] },
])("rejects empty or unsafe image responses gracefully", (data) => {
  expect(() => normalizeImageResult(data)).toThrow("没有可用图片");
});
it("falls back to a valid image URL when b64_json is empty or invalid", () => {
  expect(
    normalizeImageResult({
      data: [{ b64_json: "bad", url: "https://example.com/image.png" }],
    }).images,
  ).toEqual(["https://example.com/image.png"]);
});
it("reads Gemini inline data without returning thought images", () => {
  expect(
    normalizeImageResult(
      {
        candidates: [
          {
            content: {
              parts: [
                { thought: true, inlineData: { data: png } },
                { inline_data: { data: png, mime_type: "image/png" } },
              ],
            },
          },
        ],
      },
      "gemini",
    ).images,
  ).toHaveLength(1);
});
