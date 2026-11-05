/** Resolve known API contracts locally. Never probe by sending paid generation requests. */
export function resolveModelProfile(config) {
  if (config.connectionMode !== "auto") return config;
  let url;
  try {
    url = new URL(config.baseUrl.trim());
  } catch {
    return config;
  }
  const path = url.pathname.replace(/\/+$/, "");
  const protocol =
    /\/(?:chat\/completions|images\/(?:generations|edits)|openai(?:\/v1)?)$/.test(
      path,
    )
      ? "openai"
      : /\/responses$/.test(path)
        ? "responses"
        : /\/messages$/.test(path) || url.hostname === "api.anthropic.com"
          ? "anthropic"
          : /:generateContent$/.test(path) ||
              url.hostname === "generativelanguage.googleapis.com"
            ? "gemini"
            : "openai";
  const image =
    /(?:nano[-_ ]?banana|gpt-image|dall-e|seedream|(?:^|\/)flux[.-]|gemini.*image)/i.test(
      config.modelId || "",
    ) || config.category === "image";
  const imageAdapter =
    protocol === "openai" &&
    url.hostname === "api.evolink.ai" &&
    image &&
    /banana|gemini|gpt-image/i.test(config.modelId || "")
      ? /gpt-image/i.test(config.modelId)
        ? "evolink-gpt"
        : "evolink-gemini"
      : "standard";
  return {
    ...config,
    category: image ? "image" : config.category || "reasoning",
    protocol,
    imageAdapter,
    provider: url.hostname,
    concurrency: config.concurrency || 1,
    capabilities: image
      ? [
          "image",
          "edit",
          ...(/gpt-image/i.test(config.modelId) ? ["mask"] : []),
        ]
      : ["text", "vision"],
  };
}
