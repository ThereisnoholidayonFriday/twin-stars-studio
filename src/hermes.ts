import type { HermesConnection } from "./types";
export const defaultHermesConnection: HermesConnection = {
  apiUrl: "http://127.0.0.1:8642",
  dashboardUrl: "http://127.0.0.1:8080",
  profile: "default",
  timeoutSeconds: 10,
  accountId: "",
  allowedUsers: "",
  dmPolicy: "allowlist",
  homeChannel: "",
};
export type HermesAction =
  "health" | "details" | "models" | "channels" | "configure" | "channelTest";
export type WeixinState = {
  state: string;
  configured?: boolean;
  enabled?: boolean;
  message?: string;
  updatedAt?: string;
};
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
export function normalizeHermesUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("请填写完整的 Hermes 服务地址");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("服务地址不能包含令牌、账号密码或查询参数");
  if (
    url.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    throw new Error("远程服务请使用 HTTPS，本机服务可使用 HTTP");
  return url.href.replace(/\/+$/, "").replace(/\/v1$/, "");
}
export function cleanHermesConnection(
  value: HermesConnection,
): HermesConnection {
  if (!/^[\w-]{1,80}$/.test(value.profile))
    throw new Error("Profile 仅支持字母、数字、下划线与连字符");
  const single = (text: string) => {
    if (/[\r\n\0]/.test(text) || text.length > 4096)
      throw new Error("账号和通道参数不能换行，且需少于 4096 字符");
    return text.trim();
  };
  if (!["allowlist", "open", "disabled"].includes(value.dmPolicy))
    throw new Error("请选择有效的私聊策略");
  return {
    apiUrl: normalizeHermesUrl(value.apiUrl),
    dashboardUrl: normalizeHermesUrl(value.dashboardUrl),
    profile: value.profile,
    timeoutSeconds: Math.max(
      3,
      Math.min(30, Number(value.timeoutSeconds) || 10),
    ),
    accountId: single(value.accountId),
    allowedUsers: single(value.allowedUsers),
    dmPolicy: value.dmPolicy,
    homeChannel: single(value.homeChannel),
  };
}
export async function hermesRequest(
  config: HermesConnection,
  action: HermesAction,
  token: string,
  payload?: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  const dashboard = ["channels", "configure", "channelTest"].includes(action);
  const response = await fetch("/api/studio/hermes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Request": "hermes",
    },
    credentials: "same-origin",
    cache: "no-store",
    signal,
    body: JSON.stringify({
      action,
      baseUrl: normalizeHermesUrl(
        dashboard ? config.dashboardUrl : config.apiUrl,
      ),
      profile: config.profile,
      token,
      timeoutSeconds: config.timeoutSeconds,
      payload,
    }),
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error("本地 Hermes 接入服务未就绪，请重新启动 Twin Stars 服务");
  }
  if (!response.ok || !record(body) || !("data" in body))
    throw new Error(
      record(body) && typeof body.error === "string"
        ? body.error
        : "Hermes 请求失败",
    );
  return body.data;
}
export function apiHealth(value: unknown): { version: string } {
  if (
    !record(value) ||
    value.platform !== "hermes-agent" ||
    value.status !== "ok"
  )
    throw new Error("此地址未返回 Hermes API Server 的健康信息");
  return {
    version: typeof value.version === "string" ? value.version : "未知版本",
  };
}
export function weixinStatus(
  value: unknown,
  source: "api" | "dashboard",
): WeixinState {
  let status: unknown;
  if (record(value) && source === "api" && record(value.platforms))
    status = value.platforms.weixin;
  if (record(value) && source === "dashboard" && Array.isArray(value.platforms))
    status = value.platforms.find((p) => record(p) && p.id === "weixin");
  if (!record(status))
    return {
      state: "unknown",
      message: "服务未报告微信通道，请完成微信配置后重新检测。",
    };
  return {
    state: typeof status.state === "string" ? status.state : "unknown",
    configured:
      typeof status.configured === "boolean" ? status.configured : undefined,
    enabled: typeof status.enabled === "boolean" ? status.enabled : undefined,
    message:
      typeof status.error_message === "string"
        ? status.error_message
        : undefined,
    updatedAt:
      typeof status.updated_at === "string" ? status.updated_at : undefined,
  };
}
export function weixinCatalog(value: unknown): {
  keys: string[];
  allowedUsers?: string;
} {
  if (!record(value) || !Array.isArray(value.platforms))
    throw new Error("Dashboard 返回的通道数据格式不正确");
  const channel = value.platforms.find((p) => record(p) && p.id === "weixin");
  if (!record(channel) || !Array.isArray(channel.env_vars))
    throw new Error("此 Hermes Dashboard 未提供微信通道配置");
  const keys = channel.env_vars
    .filter(record)
    .map((env) => env.key)
    .filter((key): key is string => typeof key === "string");
  const allowed = channel.env_vars.find(
    (env) => record(env) && env.key === "WEIXIN_ALLOWED_USERS",
  );
  return {
    keys,
    allowedUsers:
      record(allowed) && typeof allowed.value === "string"
        ? allowed.value
        : undefined,
  };
}
export function weixinPayload(
  config: HermesConnection,
  token: string,
  keys: string[],
  enabled: boolean,
) {
  const value = cleanHermesConnection(config);
  const env: Record<string, string> = { WEIXIN_DM_POLICY: value.dmPolicy };
  if (value.allowedUsers) env.WEIXIN_ALLOWED_USERS = value.allowedUsers;
  if (enabled && value.dmPolicy === "allowlist" && !value.allowedUsers)
    throw new Error("请填写至少一个授权用户 ID");
  if (value.accountId) env.WEIXIN_ACCOUNT_ID = value.accountId;
  if (value.homeChannel) env.WEIXIN_HOME_CHANNEL = value.homeChannel;
  if (token.trim()) env.WEIXIN_TOKEN = token.trim();
  for (const key of Object.keys(env))
    if (!keys.includes(key))
      throw new Error(
        `此 Hermes 版本未开放 ${key}，请在 Hermes 配置文件中设置。`,
      );
  return { enabled, env };
}
export const weixinStateLabels: Record<string, string> = {
  restricted: "微信已连接 · 无授权用户",
  connected: "微信已连接",
  disconnected: "微信已断开",
  disabled: "微信通道已停用",
  not_configured: "微信尚未配置",
  gateway_stopped: "网关未启动",
  pending_restart: "配置待重启",
  startup_failed: "微信启动失败",
  fatal: "微信通道错误",
  connecting: "微信正在连接",
  unknown: "微信状态未确认",
};
export function weixinDiagnostic(
  value: unknown,
): WeixinState & { ok: boolean } {
  if (
    !record(value) ||
    typeof value.ok !== "boolean" ||
    typeof value.state !== "string"
  )
    throw new Error("Hermes 通道诊断返回格式不正确");
  return {
    ok: value.ok,
    state: value.auth_posture === "deny_all" ? "restricted" : value.state,
    message: typeof value.message === "string" ? value.message : undefined,
  };
}
export function hermesSetupSnippet(config: HermesConnection) {
  const c = cleanHermesConnection(config);
  return `# 合并到对应 Hermes Profile 的 .env；不要覆盖已有配置\nAPI_SERVER_ENABLED=true\nAPI_SERVER_HOST=127.0.0.1\nAPI_SERVER_PORT=${new URL(c.apiUrl).port || "8642"}\n# 在 Hermes 服务端单独设置强随机 API_SERVER_KEY，并在软件接口令牌中填写相同值\n\nWEIXIN_DM_POLICY=${c.dmPolicy}\nWEIXIN_GROUP_POLICY=disabled\n${c.accountId ? `WEIXIN_ACCOUNT_ID=${c.accountId}\n` : ""}${c.allowedUsers ? `WEIXIN_ALLOWED_USERS=${c.allowedUsers}\n` : ""}${c.homeChannel ? `WEIXIN_HOME_CHANNEL=${c.homeChannel}\n` : ""}# WEIXIN_TOKEN 由 hermes gateway setup 扫码后保存；此文件不包含任何密钥\n`;
}
