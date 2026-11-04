import { setTimeout as sleep } from "node:timers/promises";
import { modelServiceError } from "./modelServiceError.mjs";
import { describeModelResponse } from "./modelDiagnostics.mjs";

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

/** Official async contract: POST once, GET /images/tasks/{task_id} until terminal. */
export async function runApilioImage(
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
  let taskId;
  let providerDetail;
  const fail = (message, category = "response") => {
    throw Object.assign(new Error(message), { status: 502, category });
  };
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
      fail(
        "服务商返回任务错误，请查看调用详情中的服务商说明；未自动重新提交。",
        "provider",
      );
    return { data, status: response.status };
  };
  try {
    onProgress?.({ stage: "generating" });
    const submitted = await checked(request.url, request.options);
    // Some deployments still return a completed synchronous image, even with async=true.
    if (Array.isArray(submitted.data?.data))
      return { ...normalize(submitted.data), httpStatus: submitted.status };
    taskId = submitted.data?.task_id || submitted.data?.data?.task_id;
    if (typeof taskId !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(taskId)) {
      taskId = undefined;
      fail("服务商未返回图片或有效任务编号，请查看调用详情；未自动重新提交。");
    }
    onProgress?.({ stage: "queued", taskId });
    // Construct the query on the same authenticated origin. Never follow a provider-supplied URL.
    const query = new URL(request.url);
    query.search = "";
    query.pathname = query.pathname.replace(
      /\/generations$/,
      `/tasks/${encodeURIComponent(taskId)}`,
    );
    while (true) {
      await sleep(pollMs, undefined, { signal });
      signal.throwIfAborted();
      const result = await checked(query.href, {
        method: "GET",
        headers: {
          Authorization: request.options.headers.Authorization,
          Accept: "application/json",
        },
      });
      const task = result.data?.data;
      if (!task || typeof task !== "object" || task.task_id !== taskId)
        fail("服务商返回的任务编号不匹配，已停止查询；未重新提交。");
      if (task.status === "SUCCESS") {
        const images = normalize(task.data);
        onProgress?.({ stage: "receiving", taskId });
        return { ...images, taskId, httpStatus: result.status };
      }
      if (task.status === "FAILURE")
        fail(
          "服务商生成任务失败，请查看调用详情中的失败原因；未自动重新提交。",
          "provider",
        );
      if (!["IN_PROGRESS", "NOT_START", "SUBMITTED"].includes(task.status))
        fail("服务商返回未知任务状态，已停止查询，请核对任务记录。");
      const percent =
        typeof task.progress === "number"
          ? task.progress
          : typeof task.progress === "string" &&
              /^\d+(?:\.\d+)?%$/.test(task.progress)
            ? Number(task.progress.slice(0, -1))
            : NaN;
      onProgress?.({
        stage: task.status === "IN_PROGRESS" ? "generating" : "queued",
        taskId,
        ...(Number.isFinite(percent) && percent >= 0 && percent <= 100
          ? { percent }
          : {}),
      });
    }
  } catch (caught) {
    // DOMException.message can be read-only (browser cancellation).
    const error = Object.assign(new Error(caught?.message || "请求失败"), {
      name: caught?.name || "Error",
      status: caught?.status,
      category: caught?.category,
      providerDetail: caught?.providerDetail,
    });
    if (taskId) error.taskId = taskId;
    if (!error.providerDetail && providerDetail)
      error.providerDetail = providerDetail;
    if (signal.aborted && taskId) {
      error.status = 408;
      error.message =
        "已停止等待；服务商任务可能仍在生成，任务编号已保留，未重新提交。";
    } else if (taskId && !error.status) {
      error.status = 502;
      error.message =
        "任务结果查询连接中断；服务商可能仍在生成，请按保留的任务编号核对，未重新提交。";
    }
    if (taskId)
      error.providerDetail = `${error.providerDetail || ""}\n已提交任务 ID：${taskId}`;
    throw error;
  }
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
  if (
    input.config.connectionMode !== "auto" &&
    imageConfig.imageSize &&
    /^gemini-nano-banana-2\.1(?:-[24]k)?$/i.test(model)
  ) {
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
