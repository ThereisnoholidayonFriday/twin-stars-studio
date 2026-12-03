import { setTimeout as sleep } from "node:timers/promises";
import { parseImages } from "./modelImages.mjs";
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
export function isEvolinkImage(input) {
  return (
    input?.action === "image" &&
    ["evolink-gemini", "evolink-gpt"].includes(input.config?.imageAdapter)
  );
}
export function evolinkImagePayload(input, nativeConfig) {
  const host = new URL(input.config.baseUrl).hostname;
  if (!["api.evolink.ai", "localhost", "127.0.0.1", "[::1]"].includes(host))
    fail(
      "EvoLink 适配请使用官方 https://api.evolink.ai/v1 地址；其他服务请使用标准协议。",
    );
  if ((input.config.protocol || "openai") !== "openai")
    fail("EvoLink 图像适配需要 OpenAI 兼容协议。");
  const banana = input.config.imageAdapter === "evolink-gemini";
  return {
    model: input.config.modelId.trim(),
    prompt: input.prompt,
    n: 1,
    size:
      input.aspectRatio === "auto"
        ? undefined
        : banana || input.imageResolution
          ? nativeConfig.aspectRatio
          : input.size || "1:1",
    ...(banana
      ? { quality: nativeConfig.imageSize }
      : { resolution: input.imageResolution || nativeConfig.imageSize }),
    ...(input.images?.length ? { image_urls: input.images } : {}),
  };
}
/** One paid submission. Upload to this provider only, then poll GET without re-submitting. */
export async function runEvolinkImage(
  input,
  request,
  fetcher,
  signal,
  readJson,
  pollMs = 2000,
  onProgress,
) {
  let taskId;
  const auth = request.options.headers.Authorization;
  const base = request.url.replace(/\/images\/generations$/, "");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(
    new URL(base).hostname,
  );
  const checkedJson = async (url, options) => {
    const response = await fetcher(url, {
      ...options,
      redirect: "error",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      fail(
        `EvoLink HTTP ${response.status}，请检查凭证、额度或参数。`,
        response.status,
      );
    }
    return readJson(response);
  };
  try {
    const body = JSON.parse(request.options.body);
    const refs = parseImages(input.images);
    if (refs.length) {
      body.image_urls = [];
      for (const ref of refs) {
        signal.throwIfAborted();
        const form = new FormData();
        form.set(
          "file",
          new Blob([ref.bytes], { type: ref.mime }),
          `reference.${ref.mime.split("/")[1]}`,
        );
        const uploaded = await checkedJson(
          local
            ? `${base}/files/upload/stream`
            : "https://files-api.evolink.ai/api/v1/files/upload/stream",
          {
            method: "POST",
            headers: { Authorization: auth },
            body: form,
          },
        );
        const url = uploaded?.data?.file_url || uploaded?.file_url;
        let parsed;
        try {
          parsed = new URL(url);
        } catch {
          fail("EvoLink 未返回有效的参考图地址，未提交生图。", 502);
        }
        if (
          parsed.username ||
          parsed.password ||
          (parsed.protocol !== "https:" &&
            !(local && parsed.origin === new URL(base).origin))
        )
          fail("EvoLink 参考图地址无效，未提交生图。", 502);
        body.image_urls.push(parsed.href);
      }
    }
    let task = await checkedJson(request.url, {
      ...request.options,
      body: JSON.stringify(body),
    });
    taskId = task?.id;
    if (typeof taskId !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(taskId))
      fail("EvoLink 未返回有效任务 ID，请检查服务记录后再重试。", 502);
    while (true) {
      signal.throwIfAborted();
      if (["pending", "processing"].includes(task.status))
        onProgress?.({
          stage: task.status === "pending" ? "queued" : "generating",
          taskId,
          ...(typeof task.progress === "number" &&
          Number.isFinite(task.progress) &&
          task.progress >= 0 &&
          task.progress <= 100
            ? { percent: task.progress }
            : {}),
        });
      if (task.status === "completed") {
        const images = (Array.isArray(task.results) ? task.results : []).filter(
          (url) => {
            try {
              const u = new URL(url);
              return (
                !u.username &&
                !u.password &&
                (u.protocol === "https:" ||
                  (local && u.origin === new URL(base).origin))
              );
            } catch {
              return false;
            }
          },
        );
        if (!images.length)
          fail("任务已完成但未返回图片，请检查服务记录。", 502);
        onProgress?.({ stage: "receiving", taskId });
        return { images, taskId };
      }
      if (["failed", "cancelled", "canceled"].includes(task.status))
        fail(
          `EvoLink 任务${task.status === "failed" ? "失败" : "已取消"}，请在服务商任务记录中查看原因。`,
          502,
        );
      if (!["pending", "processing"].includes(task.status))
        fail("EvoLink 返回未知任务状态，已停止轮询。", 502);
      await sleep(pollMs, undefined, { signal });
      task = await checkedJson(`${base}/tasks/${encodeURIComponent(taskId)}`, {
        method: "GET",
        headers: { Authorization: auth, Accept: "application/json" },
      });
      if (task.id && task.id !== taskId)
        fail("EvoLink 返回的任务 ID 不匹配。", 502);
    }
  } catch (error) {
    if (taskId) {
      if (signal.aborted)
        throw Object.assign(
          new Error("已停止等待，服务端可能仍在生成；未自动重提任务。"),
          { taskId, status: 408 },
        );
      error.taskId = taskId;
    }
    throw error;
  }
}
