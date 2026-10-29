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
    const images = await Promise.all(
      references.map(async (asset) => {
        if (/^(data:|https?:)/.test(asset.url)) return asset.url;
        const response = await fetch(asset.url, { signal });
        if (!response.ok) throw new Error(`无法读取引用图片：${asset.name}`);
        const blob = await response.blob();
        if (blob.size > 8 * 1024 * 1024)
          throw new Error(`引用图片超过 8 MB：${asset.name}`);
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () =>
            reject(new Error(`无法读取引用图片：${asset.name}`));
          reader.readAsDataURL(blob);
        });
      }),
    );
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
          ? `已${references.length ? "按引用图片修改并生成" : "生成"} ${assets.length} 张图片，已加入项目图库。可继续输入修改要求。`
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
