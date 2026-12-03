import { canUseModelFor } from "./modelCapabilities.mjs";

// Convert only editable defaults, never rewrite an existing task snapshot.
export function modelDefaults(value = {}) {
  return {
    analysis: value.analysis || "",
    image: value.image || "",
    reading: value.reading ?? (value.ocr || value.vision || ""),
  };
}

export function canReadSources(model) {
  return ["text", "vision", "ocr"].some((cap) => canUseModelFor(model, cap));
}

// A single optional reader can assist the planner, but OCR is never vision.
// Do not silently choose another provider from the configured model list.
export function roleModel(configs, role, planner = configs.analysis) {
  const reader = configs.reading;
  if (role === "analysis") return planner;
  if (role === "image") return configs.image;
  if (role === "ocr")
    return reader && canUseModelFor(reader, "ocr") ? reader : null;
  if (role === "reading" || role === "vision") {
    const capability = role === "vision" ? "vision" : "text";
    return reader && canUseModelFor(reader, capability) ? reader : planner;
  }
  return null;
}
