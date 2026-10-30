import { prepareModelImages } from "./modelReferences";
import { cacheProjectImage } from "./imageDownloads";
import { modelIsImage, modelRequest, type ChatInput } from "./modelApi";
import type { Asset, ModelConfig } from "./types";

// The same routing drives both the composer hint and the actual request.
export function workbenchModelAction(model: ModelConfig): "image" | "chat" {
  return modelIsImage(model) ? "image" : "chat";
}

export async function requestWorkbenchModel(
  model: ModelConfig,
  prompt: string,
  messages: ChatInput[],
  signal: AbortSignal,
  references: Asset[] = [],
) {
  const action = workbenchModelAction(model);
  const started = performance.now();
  try {
    const images = await prepareModelImages(references, signal);
    const withImages = messages.map((message, index) =>
      index === messages.length - 1 && message.role === "user" && images.length
        ? { ...message, images }
        : message,
    );
    const result = await modelRequest(model, action, {
      ...(action === "image" ? { prompt, images } : { messages: withImages }),
      signal,
    });
    const assets: Asset[] =
      result.ok && action === "image"
        ? (result.images || []).map((url, index) => ({
            id: crypto.randomUUID(),
            name: `${model.name} · 生成图片 ${index + 1}`,
            url,
            width: 0,
            height: 0,
            version: 1,
            status: "pending",
            origin: "workbench",
            generatedByModelId: model.id,
            referenceAssetIds: references.map((asset) => asset.id),
            ...(references.length === 1
              ? {
                  parentId: references[0].id,
                  version: references[0].version + 1,
                }
              : {}),
            prompt,
            createdAt: new Date().toISOString(),
          }))
        : [];
    let cacheWarning = "";
    await Promise.all(
      assets.map(async (asset) => {
        try {
          asset.url = await cacheProjectImage(asset.url);
        } catch {
          cacheWarning = " 原图未能保存到项目，请尽快下载，远程链接可能过期。";
        }
      }),
    );
    const complete =
      result.ok &&
      (action === "image" ? assets.length > 0 : !!result.text?.trim());
    return {
      action,
      assets,
      delivery: complete ? ("complete" as const) : ("failed" as const),
      latencyMs: result.elapsedMs,
      text: complete
        ? action === "image"
          ? `已${references.length ? "按引用图片修改并生成" : "生成"} ${assets.length} 张图片，已加入项目图库。可继续输入修改要求。${cacheWarning}`
          : result.text!
        : `调用失败：${result.error || "接口未返回有效内容，请核对服务商任务记录后再试。"}`,
    };
  } catch (error) {
    return {
      action,
      assets: [] as Asset[],
      delivery: "failed" as const,
      latencyMs: Math.round(performance.now() - started),
      text: `调用失败：${signal.aborted ? "已取消请求" : error instanceof Error ? error.message : "无法准备引用图片"}`,
    };
  }
}
