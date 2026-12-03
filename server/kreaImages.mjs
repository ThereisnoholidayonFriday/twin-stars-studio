import { setTimeout as sleep } from "node:timers/promises";
import { kreaModels, kreaModel } from "./kreaCatalog.mjs";
import { parseImages } from "./modelImages.mjs";
import { modelServiceError } from "./modelServiceError.mjs";

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), {
    status,
    category: "configuration",
  });
};
const base = "https://api.krea.ai";
export function kreaRequest(input) {
  const token = input.token;
  if (
    typeof token !== "string" ||
    !token.trim() ||
    token.length > 8192 ||
    /[\r\n\0]/.test(token)
  )
    fail("请填写有效的 Krea API Key");
  const headers = {
    Authorization: `Bearer ${token.trim()}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (["models", "connection"].includes(input.action))
    return {
      url: base + "/jobs?limit=1",
      options: { method: "GET", headers, redirect: "error" },
    };
  if (input.action !== "image")
    fail(
      "Krea 当前接入的是图片生成与编辑接口，请将它分配给「图片生成与修改」，方案与资料理解请选择对话模型",
    );
  const model = kreaModel(input.config.modelId);
  if (!model)
    fail(
      "此 Krea 模型尚未适配，请从 Krea 已适配图片模型中选择，不能直接使用其他平台的模型 ID",
    );
  if (input.mask)
    fail("当前 Krea 适配支持参考图编辑，暂不支持蒙版；未提交任务");
  if (typeof input.prompt !== "string" || !input.prompt.trim())
    fail("请填写图片提示词");
  const refs = parseImages(input.images);
  if (refs.length > model.refs)
    fail(`${model.name} 当前适配最多支持 ${model.refs} 张参考图；未提交任务`);
  const body = { prompt: input.prompt };
  const size =
    input.aspectRatio === "auto" ? undefined : input.size || "1024x1024";
  if (size && (typeof size !== "string" || !/^\d{1,5}x\d{1,5}$/.test(size)))
    fail("图片尺寸无效");
  const [width, height] = (size || "1024x1024").split("x").map(Number);
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096))
    fail("Krea 当前图片适配支持 1–4096 像素尺寸");
  if (model.dimensions) {
    if (size) Object.assign(body, { width, height });
  } else {
    const ratios = [
      "16:9",
      "2:1",
      "3:2",
      "4:3",
      "1:1",
      "3:4",
      "2:3",
      "1:2",
      "9:16",
    ];
    const ratio = ratios.find((r) => {
      const [w, h] = r.split(":").map(Number);
      return Math.abs(width / height / (w / h) - 1) < 0.02;
    });
    if (!ratio || input.aspectRatio === "auto")
      fail(
        "此 Krea 模型需要固定标准比例，请选择 1:1、4:3、16:9 等比例，或选择支持宽高的 ChatGPT 2 / Nano Banana 模型",
      );
    body.aspect_ratio = ratio;
  }
  if (model.id !== "bfl/flux-1-dev") {
    body.resolution =
      input.imageResolution ||
      (Math.max(width, height) > 2048
        ? "4K"
        : Math.max(width, height) > 1024
          ? "2K"
          : "1K");
    if (!["1K", "2K", "4K"].includes(body.resolution))
      fail("Krea 清晰度请选择 1K、2K 或 4K");
  }
  return {
    url: base + "/generate/image/" + model.id,
    options: {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
    },
  };
}
const pending = [
  "backlogged",
  "queued",
  "scheduled",
  "processing",
  "sampling",
  "intermediate-complete",
];
export function kreaJobResult(job, taskId) {
  if (job?.job_id !== taskId)
    fail("Krea 返回的任务编号不匹配，已停止查询", 502);
  if (job.status === "completed") {
    const images = (
      Array.isArray(job.result?.urls) ? job.result.urls : []
    ).filter((value) => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
      } catch {
        return false;
      }
    });
    if (!images.length)
      fail("Krea 任务完成但未返回有效图片，请核对任务记录", 502);
    return { status: "completed", images, taskId };
  }
  if (["failed", "cancelled"].includes(job.status))
    return { status: "failed", taskId, images: [], code: job.error?.code };
  if (!pending.includes(job.status))
    fail("Krea 返回未知任务状态，已停止查询", 502);
  return { status: "pending", images: [], taskId };
}
export async function runKrea(
  input,
  request,
  fetcher,
  signal,
  readJson,
  onProgress,
  pollMs = 3000,
) {
  let taskId;
  const checked = async (url, options) => {
    const response = await fetcher(url, {
      ...options,
      redirect: "error",
      signal,
    });
    if (!response.ok) throw await modelServiceError(response, input);
    return readJson(response);
  };
  try {
    if (["models", "connection"].includes(input.action)) {
      const data = await checked(request.url, request.options);
      if (!data || typeof data !== "object" || Array.isArray(data))
        fail("Krea 未返回有效的认证响应", 502);
      return {
        models: kreaModels.map((m) => ({
          id: m.id,
          name: m.name,
          modalities: {
            input: m.refs ? ["text", "image"] : ["text"],
            output: ["image"],
          },
        })),
        connectionOnly: input.action === "connection",
        modelAvailable: undefined,
        notice:
          "Krea 连接与 Key 验证成功。下方为软件已适配的官方模型目录，不代表账号权限或余额已验证；未发送生图请求。",
      };
    }
    const body = JSON.parse(request.options.body);
    const refs = parseImages(input.images);
    if (refs.length) {
      body.image_urls = [];
      for (const ref of refs) {
        onProgress?.({ stage: "preparing" });
        const form = new FormData();
        form.set(
          "file",
          new Blob([ref.bytes], { type: ref.mime }),
          "reference." + ref.mime.split("/")[1],
        );
        const asset = await checked(base + "/assets", {
          method: "POST",
          headers: {
            Authorization: request.options.headers.Authorization,
            Accept: "application/json",
          },
          body: form,
        });
        let url;
        try {
          url = new URL(asset.image_url);
        } catch {
          fail("Krea 参考图上传未返回有效地址", 502);
        }
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.href.length > 1024
        )
          fail("Krea 参考图地址无效", 502);
        body.image_urls.push(url.href);
      }
    }
    onProgress?.({ stage: "submitting" });
    let job = await checked(request.url, {
      ...request.options,
      body: JSON.stringify(body),
    });
    if (
      typeof job.job_id !== "string" ||
      !/^[A-Za-z0-9_-]{1,180}$/.test(job.job_id)
    )
      fail("Krea 未返回任务编号；请先核对平台记录，软件不会自动重提", 502);
    taskId = job.job_id;
    for (;;) {
      signal.throwIfAborted();
      const result = kreaJobResult(job, taskId);
      if (result.status === "completed") {
        onProgress?.({ stage: "receiving", taskId });
        return result;
      }
      if (result.status === "failed") {
        const reasons = {
          content_policy: "内容被平台审核拒绝，请修改提示词或参考图",
          insufficient_balance: "API 余额不足，请检查 Krea API 账户余额",
          model_unavailable: "当前模型不可用，请更换模型",
        };
        throw Object.assign(
          new Error(
            "Krea 任务未完成：" +
              (reasons[result.code] || "任务失败或已取消，请查看平台任务记录"),
          ),
          { status: 502, category: "provider", taskId },
        );
      }
      onProgress?.({
        stage: ["backlogged", "queued", "scheduled"].includes(job.status)
          ? "queued"
          : "generating",
        taskId,
        ...(Number.isFinite(job.progress)
          ? { percent: Math.max(0, Math.min(100, job.progress * 100)) }
          : {}),
      });
      await sleep(pollMs, undefined, { signal });
      job = await checked(base + "/jobs/" + encodeURIComponent(taskId), {
        method: "GET",
        headers: request.options.headers,
      });
    }
  } catch (error) {
    if (taskId) error.taskId = taskId;
    throw error;
  }
}
