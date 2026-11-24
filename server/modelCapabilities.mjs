import { isKrea, kreaModel } from "./kreaCatalog.mjs";
// Local capability hints are not account-access checks. Keep the registry
// conservative; unknown IDs must never become text-only merely by default.
export const isOcrModel = (id) =>
  String(id || "")
    .trim()
    .toLowerCase() === "glm-ocr";
const allowed = ["text", "vision", "image", "edit", "mask", "ocr"];
const modalities = ["text", "image", "audio", "video", "file"];
export function readModelModalities(item) {
  const data = item?.architecture || item;
  if (
    !Array.isArray(data?.input_modalities) ||
    !Array.isArray(data?.output_modalities)
  )
    return undefined;
  return {
    input: [
      ...new Set(data.input_modalities.filter((v) => modalities.includes(v))),
    ],
    output: [
      ...new Set(data.output_modalities.filter((v) => modalities.includes(v))),
    ],
  };
}
function fromModalities(data) {
  const caps = [];
  if (data.output.includes("text")) caps.push("text");
  if (data.input.includes("image") && data.output.includes("text"))
    caps.push("vision");
  if (data.output.includes("image")) caps.push("image");
  if (data.input.includes("image") && data.output.includes("image"))
    caps.push("edit");
  return caps;
}
function knownCapabilities(id) {
  if (isOcrModel(id)) return ["ocr"];
  const model = String(id || "")
    .trim()
    .toLowerCase()
    .replace(/^models\//, "")
    .split("/")
    .at(-1);
  if (/^(?:gpt-image-|chatgpt-image-)/.test(model)) return ["image", "edit"];
  if (/^(?:gemini-.*image|nano[-_ ]?banana|seedream)/.test(model))
    return ["image", "edit"];
  if (/^dall-e-2$/.test(model)) return ["image", "edit"];
  if (/^(?:dall-e-3|flux[.-])/.test(model)) return ["image"];
  if (/^mimo-v2\.6-(?:flash|pro)(?:-ultraspeed)?$/.test(model))
    return ["text", "vision"];
  if (
    /^glm-(?:5\.3-flash(?:x|-?x-legal)?|5v(?:-turbo)?|4(?:\.5|\.6)?v(?:-plus|-flash|-flashx)?)$/.test(
      model,
    )
  )
    return ["text", "vision"];
  if (
    /^glm-(?:4(?:\.5|\.6|\.7)?(?:-air|-airx|-flash|-flashx|-plus|-long)?|5(?:\.1|\.2|\.3|-turbo)?)$/.test(
      model,
    )
  )
    return ["text"];
  if (
    /^(?:gpt-(?:4o|4\.1|5(?:[.-]|$)|6(?:[.-]|$))|claude-(?:3|sonnet-4|opus-4|haiku-4)|gemini-(?:2|3))/.test(
      model,
    ) &&
    !/(?:audio|transcribe|tts|realtime|embedding)/.test(model)
  )
    return ["text", "vision"];
  if (
    /^(?:gpt-3\.5-turbo|gpt-4(?:-0613|-0314)?|deepseek-chat|deepseek-reasoner)$/.test(
      model,
    )
  )
    return ["text"];
  return null;
}
function endpoint(value) {
  try {
    return new URL(value).href
      .replace(/\/+$/, "")
      .replace(
        /\/(?:models|layout_parsing|chat\/completions|responses|messages|images\/(?:generations|edits))$/,
        "",
      );
  } catch {
    return String(value || "").trim();
  }
}
export function boundCapabilityMetadata(model) {
  const data = model.capabilityMetadata;
  if (
    !data ||
    data.modelId !== model.modelId?.trim() ||
    endpoint(data.baseUrl) !== endpoint(model.baseUrl) ||
    !Array.isArray(data.input) ||
    !Array.isArray(data.output)
  )
    return undefined;
  return {
    modelId: model.modelId.trim(),
    baseUrl: model.baseUrl,
    input: [...new Set(data.input.filter((v) => modalities.includes(v)))],
    output: [...new Set(data.output.filter((v) => modalities.includes(v)))],
  };
}
export function detectModelCapabilities(model) {
  if (isKrea(model)) {
    const known = kreaModel(model.modelId);
    return {
      capabilities: known ? (known.refs ? ["image", "edit"] : ["image"]) : [],
      source: "catalog",
    };
  }
  if (isOcrModel(model.modelId))
    return { capabilities: ["ocr"], source: "catalog" };
  const metadata = boundCapabilityMetadata(model);
  if (metadata)
    return { capabilities: fromModalities(metadata), source: "provider" };
  const known = knownCapabilities(model.modelId);
  if (known) return { capabilities: known, source: "catalog" };
  // Preserve existing custom routing, while the UI avoids presenting old hints
  // as newly detected capabilities. Changing ID clears these legacy hints.
  const previous = (model.capabilities || []).filter(
    (c) => allowed.includes(c) && c !== "ocr",
  );
  return {
    capabilities: previous,
    source: previous.length ? "saved" : "unknown",
  };
}
export function inferModelCapabilities(id) {
  return knownCapabilities(id) || [];
}
export function canUseModelFor(model, capability) {
  const info = detectModelCapabilities(model);
  return info.source === "unknown"
    ? capability !== "ocr"
    : info.capabilities.includes(capability);
}
