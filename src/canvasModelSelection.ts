import { memberTaskIssue } from "./projectMembers";
import { supportsOperationModel, type OperationId } from "./canvasOperations";
import { modelIsImage } from "./modelApi";
import type { ModelConfig } from "./types";

/** Explain exclusions instead of making configured models disappear. */
export function canvasModelSelectionIssue(
  model: ModelConfig,
  operation: OperationId,
  params: Record<string, unknown>,
) {
  const capabilityIssue = ["generate", "migrate"].includes(operation)
    ? memberTaskIssue(model, operation === "migrate" ? "edit" : "generate")
    : ["prompt-reverse", "angle-reference", "prompt-edit"].includes(operation)
      ? memberTaskIssue(model, operation === "prompt-edit" ? "chat" : "vision")
      : "";
  if (capabilityIssue) return capabilityIssue;
  if (model.status === "demo" || !model.baseUrl.trim() || !model.modelId.trim())
    return "尚未配置接口地址或模型 ID";
  if (["generate", "migrate"].includes(operation) && !modelIsImage(model))
    return "当前是图片生成，请使用图像模型";
  if (
    ["prompt-reverse", "prompt-edit"].includes(operation) &&
    modelIsImage(model)
  )
    return "当前功能需要文本模型";
  if (operation === "prompt-reverse" && !model.capabilities.includes("vision"))
    return "图片反推需要看图能力";
  if (!supportsOperationModel(operation, model.capabilities, params))
    return "模型未配置当前功能需要的能力";
  return "";
}
