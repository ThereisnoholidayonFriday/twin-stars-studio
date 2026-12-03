import type { Action, DesktopAPI } from "./types";
import { version } from "../../package.json";
export const api: DesktopAPI = window.workflow || {
  async call<T>(action: Action, input: Record<string, unknown> = {}) {
    const response = await fetch("/api/workflow", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workflow": "local" },
      body: JSON.stringify({ action, input }),
    });
    const result = await response.json();
    if (result.error) throw new Error(result.error);
    return result.data as T;
  },
  async credentials() {
    throw new Error("密钥请在桌面软件设置中保存");
  },
  async updates() {
    return {
      status: "unsupported",
      version: `${version} · 网页预览`,
      availableVersion: "",
      releaseNotes: "",
      autoCheck: false,
      progress: 0,
      error: "",
    };
  },
  subscribe(fn) {
    const timer = setInterval(() => fn({}), 1500);
    return () => clearInterval(timer);
  },
  onUpdate() {
    return () => {};
  },
};
export async function uploads(files: FileList | File[]) {
  return Promise.all(
    Array.from(files).map(async (file) => ({
      name: file.name,
      data: await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      }),
    })),
  );
}
export function download(data: string, name: string, mime = "application/zip") {
  const raw = atob(data),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const states: Record<string, string> = {
  intake: "等待资料",
  analyzing: "理解资料",
  planning: "编写方案",
  awaiting_input: "等待补充",
  awaiting_plan: "等待方案确认",
  sampling: "制作样图",
  awaiting_sample: "等待样图确认",
  producing: "批量制作",
  awaiting_review: "等待审阅",
  revising: "修改中",
  documents_ready: "文档已完成",
  paused: "已暂停",
  cancelled: "已取消",
  failed: "需要处理",
  partial: "部分交付",
  completed: "已交付",
};
