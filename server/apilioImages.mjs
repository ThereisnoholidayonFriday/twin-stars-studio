const bananaModel =
  /^(?:gemini-nano-banana|nano-banana|gemini-[\w.-]*image)(?:[\w.-]*)$/i;
const configurationError = (message) =>
  Object.assign(new Error(message), { status: 400, category: "configuration" });

export function isApilioBanana(input) {
  if (input?.action !== "image") return false;
  const config = input.config || {};
  if (config.imageAdapter === "apilio-banana") return true;
  return (
    (!config.imageAdapter || config.imageAdapter === "standard") &&
    (config.protocol || "openai") === "openai" &&
    new URL(config.baseUrl).hostname === "api.apilio.ai" &&
    bananaModel.test(config.modelId?.trim() || "")
  );
}

/** Apilio's documented Dall-e-compatible Banana JSON contract. No paid retries. */
export function apilioBananaPayload(input, references, imageConfig) {
  if (new URL(input.config.baseUrl).hostname !== "api.apilio.ai")
    throw configurationError(
      "Apilio 图片适配请使用 https://api.apilio.ai 地址。",
    );
  if ((input.config.protocol || "openai") !== "openai")
    throw configurationError("Apilio 图片适配需选择 OpenAI 兼容协议。");
  let model = input.config.modelId.trim();
  // These three IDs are listed in Apilio's model hub. Keep the same model
  // family, selecting its resolution variant from the user's generation settings.
  if (/^gemini-nano-banana-2\.1(?:-[24]k)?$/i.test(model)) {
    model =
      "gemini-nano-banana-2.1" +
      (imageConfig.imageSize === "1K"
        ? ""
        : `-${imageConfig.imageSize.toLowerCase()}`);
  }
  return {
    model,
    prompt: input.prompt,
    aspect_ratio: imageConfig.aspectRatio,
    image_size: imageConfig.imageSize,
    response_format: "b64_json",
    ...(references.length
      ? { image: references.map((image) => image.data) }
      : {}),
  };
}
