// Krea's documented image endpoints, not an account entitlement list.
// https://www.krea.ai/docs/api-reference/introduction (2026-11-24)
export const kreaModels = [
  {
    id: "openai/gpt-image-2.6-sunburst",
    name: "GPT Image 2.6 Sunburst",
    refs: 10,
    dimensions: false,
  },
  { id: "openai/gpt-image-2", name: "ChatGPT 2", refs: 10, dimensions: true },
  {
    id: "google/nano-banana-2.1",
    name: "Nano Banana 2.1",
    refs: 14,
    dimensions: true,
  },
  {
    id: "google/nano-banana-pro",
    name: "Nano Banana Pro",
    refs: 14,
    dimensions: true,
  },
  { id: "krea/krea-3", name: "Krea 3", refs: 8, dimensions: true },
  { id: "bfl/flux-1-dev", name: "Flux.1 Dev", refs: 0, dimensions: true },
];
export function isKrea(config) {
  try {
    return new URL(config?.baseUrl).hostname === "api.krea.ai";
  } catch {
    return false;
  }
}
export function kreaModel(value) {
  const id = String(value || "")
    .trim()
    .replace(/^\/?(?:generate\/)?image\//, "");
  return kreaModels.find((m) => m.id === id || m.id.split("/").at(-1) === id);
}
