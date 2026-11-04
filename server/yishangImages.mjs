import { setTimeout as sleep } from "node:timers/promises";
import { modelServiceError } from "./modelServiceError.mjs";
import { describeModelResponse } from "./modelDiagnostics.mjs";

const hosts = new Set(["token.yishangcloud.cn", "api.xunkecloud.cn"]);
const modelPattern =
  /^(?:nano[-_]banana|gemini-nano-banana|gpt-image)(?:[-_.\w]*)$/i;
const error = (message, status = 400) =>
  Object.assign(new Error(message), {
    status,
    category: status === 400 ? "configuration" : "response",
  });

// Provider-specific contract; never change credentials, origin or model ID.
export function isYishangImage(input) {
  if (
    input?.action !== "image" ||
    (input.config?.protocol || "openai") !== "openai"
  )
    return false;
  if (input.config.imageAdapter && input.config.imageAdapter !== "standard")
    return false;
  try {
    return (
      hosts.has(new URL(input.config.baseUrl).hostname) &&
      modelPattern.test(input.config.modelId?.trim() || "")
    );
  } catch {
    return false;
  }
}

export function yishangImageRequest(input, references, imageConfig) {
  const config = input.config;
  // The supplied docs verify async Nano tasks on Yishang; retain the working
  // synchronous route on Xunke unless the user supplied the task endpoint.
  const nativeTask = new URL(config.baseUrl).pathname.endsWith("/images/task");
  const nativeSync = new URL(config.baseUrl).pathname.endsWith(
    "/images/generations",
  );
  const path =
    config.imagePath ||
    (nativeTask ||
    (!nativeSync &&
      new URL(config.baseUrl).hostname === "token.yishangcloud.cn" &&
      /banana/i.test(config.modelId))
      ? "/images/task"
      : "/images/generations");
  if (!["/images/task", "/images/generations"].includes(path))
    throw error(
      "此平台图片接口使用 /images/generations 或 /images/task，请清空不匹配的特殊图片路径。",
    );
  const ratio = imageConfig?.aspectRatio;
  const allowed = /gpt-image/i.test(config.modelId)
    ? [
        "1:1",
        "3:2",
        "2:3",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "21:9",
        "9:21",
        "1:3",
        "3:1",
        "2:1",
        "1:2",
      ]
    : ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"];
  if (ratio && !allowed.includes(ratio))
    throw error("此平台的当前模型不支持所选画幅比例，请更换比例。");
  const image = references.map(
    (ref, index) => input.imageSourceUrls?.[index] || ref.url,
  );
  return {
    path,
    body: {
      model: config.modelId.trim(),
      prompt: input.prompt,
      image,
      ...(input.aspectRatio === "auto" ? {} : { aspect_ratio: ratio || "1:1" }),
      picType: "png",
    },
  };
}

/** Accept sync images or a task; POST once, only poll the same origin. */
export async function runYishangImage(
  input,
  request,
  fetcher,
  signal,
  readJson,
  normalize,
  onDetails,
  onProgress,
  pollMs = 2000,
) {
  let taskId, providerDetail;
  const checked = async (url, options) => {
    const response = await fetcher(url, {
      ...options,
      signal,
      redirect: "error",
    });
    if (!response.ok) throw await modelServiceError(response, input);
    const data = await readJson(response);
    providerDetail = describeModelResponse(data, response, input);
    onDetails?.(providerDetail);
    if (
      data?.error ||
      (data?.code !== undefined &&
        !["success", 0, 200, "0", "200"].includes(data.code))
    )
      throw error(
        "服务商返回图片任务错误，请查看调用详情；未自动重新提交。",
        502,
      );
    return { data, status: response.status };
  };
  try {
    onProgress?.({ stage: "generating" });
    const submitted = await checked(request.url, request.options);
    if (Array.isArray(submitted.data?.data))
      return { ...normalize(submitted.data), httpStatus: submitted.status };
    const task = submitted.data?.data;
    taskId = task?.id;
    if (typeof taskId !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(taskId)) {
      taskId = undefined;
      throw error(
        "服务商未返回图片或有效任务编号，请查看调用详情；未自动重新提交。",
        502,
      );
    }
    const query = new URL(request.url);
    query.search = "";
    query.pathname = query.pathname.replace(
      /\/images\/(?:generations|task)$/,
      `/images/task/${encodeURIComponent(taskId)}`,
    );
    let current = submitted;
    while (true) {
      const task = current.data?.data;
      if (!task || task.id !== taskId)
        throw error(
          "服务商返回的任务编号不匹配，已停止查询；未重新提交。",
          502,
        );
      if (task.status === "succeeded") {
        const images = normalize({ data: task.data });
        onProgress?.({ stage: "receiving", taskId });
        return { ...images, taskId, httpStatus: current.status };
      }
      if (["failed", "cancelled", "canceled"].includes(task.status))
        throw error(
          "服务商图片任务失败或已取消，请查看调用详情；未自动重新提交。",
          502,
        );
      if (
        ![
          "submitted",
          "queued",
          "pending",
          "processing",
          "running",
          "in_progress",
        ].includes(task.status)
      )
        throw error(
          "服务商返回未知任务状态，已保留任务编号，请核对任务记录。",
          502,
        );
      const queued = ["submitted", "queued", "pending"].includes(task.status);
      onProgress?.({
        stage: queued ? "queued" : "generating",
        taskId,
        ...(typeof task.progress === "number" &&
        task.progress >= 0 &&
        task.progress <= 100
          ? { percent: task.progress }
          : {}),
      });
      await sleep(pollMs, undefined, { signal });
      signal.throwIfAborted();
      current = await checked(query.href, {
        method: "GET",
        headers: {
          Authorization: request.options.headers.Authorization,
          Accept: "application/json",
        },
      });
    }
  } catch (caught) {
    const next = Object.assign(new Error(caught?.message || "请求失败"), {
      name: caught?.name || "Error",
      status: caught?.status,
      category: caught?.category,
      providerDetail: caught?.providerDetail || providerDetail,
    });
    if (taskId) {
      next.taskId = taskId;
      next.providerDetail = `${next.providerDetail || ""}\n已提交任务 ID：${taskId}`;
      if (signal.aborted || !next.status) {
        next.status = signal.aborted ? 408 : 502;
        next.message =
          "已停止等待或查询连接中断；任务可能仍在生成，任务编号已保留，未重新提交。";
      }
    }
    throw next;
  }
}
