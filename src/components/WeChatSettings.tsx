import RemoteTaskSettings from './RemoteTaskSettings';
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  LoaderCircle,
  RefreshCw,
  Unplug,
} from "lucide-react";
import type { HermesConnection, SettingsProps } from "../types";
import {
  apiHealth,
  cleanHermesConnection,
  defaultHermesConnection,
  hermesRequest,
  hermesSetupSnippet,
  weixinCatalog,
  weixinPayload,
  weixinStateLabels,
  weixinStatus,
  weixinDiagnostic,
  type WeixinState,
} from "../hermes";
import { downloadFile } from "../utils";
import "./WeChatSettings.css";
export default function WeChatSettings({
  state,
  onChange,
  onNotify,
}: Pick<SettingsProps, "state" | "onChange" | "onNotify">) {
  const [config, setConfig] = useState<HermesConnection>(() => ({
    ...defaultHermesConnection,
    ...state.hermes,
  }));
  const [apiToken, setApiToken] = useState(""),
    [dashboardToken, setDashboardToken] = useState(""),
    [weixinToken, setWeixinToken] = useState("");
  const [busy, setBusy] = useState(""),
    [service, setService] = useState("未检测"),
    [version, setVersion] = useState(""),
    [authorized, setAuthorized] = useState(false);
  const [weixin, setWeixin] = useState<WeixinState>({ state: "unknown" }),
    [catalog, setCatalog] = useState<string[] | null>(null),
    [dashboardReady, setDashboardReady] = useState(false);
  const [models, setModels] = useState<string[]>([]),
    [checkedAt, setCheckedAt] = useState(""),
    [logs, setLogs] = useState<{ time: string; text: string; ok: boolean }[]>(
      [],
    ),
    [feedback, setFeedback] = useState("");
  const control = useRef<AbortController | null>(null),
    seq = useRef(0);
  useEffect(
    () => () => {
      seq.current++;
      control.current?.abort();
    },
    [],
  );
  const secrets = [apiToken, dashboardToken, weixinToken].filter(Boolean);
  function safe(text: string) {
    let result = text;
    for (const secret of secrets) result = result.split(secret).join("••••");
    return result.slice(0, 500);
  }
  function invalidate() {
    seq.current++;
    control.current?.abort();
    setBusy("");
    setService("未检测");
    setAuthorized(false);
    setDashboardReady(false);
    setVersion("");
    setModels([]);
    setCatalog(null);
    setWeixin({ state: "unknown" });
    setCheckedAt("");
    setFeedback("");
  }
  function field<K extends keyof HermesConnection>(
    key: K,
    value: HermesConnection[K],
  ) {
    if (key === "apiUrl") setApiToken("");
    if (["apiUrl", "dashboardUrl", "profile", "timeoutSeconds"].includes(key))
      invalidate();
    setConfig((current) => ({ ...current, [key]: value }));
  }
  async function perform(
    name: string,
    action: (signal: AbortSignal) => Promise<string>,
  ) {
    const id = ++seq.current;
    control.current?.abort();
    const controller = new AbortController();
    control.current = controller;
    setBusy(name);
    setFeedback("");
    try {
      const text = await action(controller.signal);
      if (id !== seq.current) return;
      setFeedback(text);
      setLogs((list) =>
        [
          {
            time: new Date().toLocaleTimeString("zh-CN"),
            text: safe(text),
            ok: true,
          },
          ...list,
        ].slice(0, 12),
      );
    } catch (error) {
      if (id !== seq.current) return;
      const text = safe(error instanceof Error ? error.message : "操作失败");
      setFeedback(text);
      setLogs((list) =>
        [
          { time: new Date().toLocaleTimeString("zh-CN"), text, ok: false },
          ...list,
        ].slice(0, 12),
      );
    } finally {
      if (id === seq.current) setBusy("");
    }
  }
  async function probe(signal: AbortSignal) {
    setAuthorized(false);
    setWeixin({ state: "unknown" });
    setModels([]);
    setVersion("");
    setService("检测中");
    try {
      const health = apiHealth(
        await hermesRequest(config, "health", "", undefined, signal),
      );
      setService("服务可达");
      setVersion(health.version);
    } catch (error) {
      setService("服务不可用");
      throw error;
    }
    const details = await hermesRequest(
      config,
      "details",
      apiToken,
      undefined,
      signal,
    );
    setAuthorized(true);
    setWeixin(weixinStatus(details, "api"));
    setCheckedAt(new Date().toLocaleTimeString("zh-CN"));
    const list = await hermesRequest(
      config,
      "models",
      apiToken,
      undefined,
      signal,
    );
    if (
      list &&
      typeof list === "object" &&
      "data" in list &&
      Array.isArray(list.data)
    )
      setModels(
        list.data
          .filter(
            (m): m is { id: string } =>
              !!m && typeof m === "object" && typeof m.id === "string",
          )
          .map((m) => m.id),
      );
    return "Hermes API 认证通过，微信状态与模型列表已更新；未执行模型调用。";
  }
  async function readChannel(signal: AbortSignal) {
    setDashboardReady(false);
    setCatalog(null);
    const result = await hermesRequest(
        config,
        "channels",
        dashboardToken,
        undefined,
        signal,
      ),
      catalog = weixinCatalog(result);
    setDashboardReady(true);
    setCatalog(catalog.keys);
    setWeixin(weixinStatus(result, "dashboard"));
    setCheckedAt(new Date().toLocaleTimeString("zh-CN"));
    return "Dashboard 认证通过，已读取微信通道状态；未读取账号密钥。";
  }
  async function apply(enabled: boolean, signal: AbortSignal) {
    if (!catalog) throw new Error("请先读取微信通道，确认 Dashboard 接口可用");
    const payload = enabled
      ? weixinPayload(config, weixinToken, catalog, true)
      : { enabled: false, env: {} };
    const result = await hermesRequest(
      config,
      "configure",
      dashboardToken,
      payload,
      signal,
    );
    if (
      !result ||
      typeof result !== "object" ||
      !("ok" in result) ||
      result.ok !== true
    )
      throw new Error("Hermes 未确认配置保存，请检查 Dashboard");
    onChange({ hermes: cleanHermesConnection(config) });
    setWeixinToken("");
    setWeixin({ state: enabled ? "pending_restart" : "disabled" });
    setCheckedAt("");
    return enabled
      ? "微信配置已写入 Hermes。请在 Hermes 中启动或重启网关，再刷新微信状态。"
      : "已向 Hermes 停用微信通道；若网关仍在运行，请在 Hermes 中重启以生效。";
  }
  let snippet = "",
    snippetError = "";
  try {
    snippet = hermesSetupSnippet(config);
  } catch (e) {
    snippetError = (e as Error).message;
  }
  const profile =
    config.profile === "default" ? "" : ` --profile ${config.profile}`;
  const command = (suffix: string) => `hermes${profile} ${suffix}`;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify("已复制");
    } catch {
      onNotify("复制失败，请手动选中文本复制。");
    }
  };
  let dashboardLink = "";
  try {
    dashboardLink = cleanHermesConnection(config).dashboardUrl;
  } catch {}
  return (
    <div className="wx-settings">
      <div className="wx-intro">
        <div>
          <h2>微信 · Hermes Agent</h2>
          <p>配置并检测 Hermes 微信通道，按项目授权本机任务操作。</p>
        </div>
        <a
          href="https://hermes-agent.nousresearch.com/docs/user-guide/messaging/weixin"
          target="_blank"
          rel="noreferrer"
        >
          接入文档 <ArrowUpRight size={12} />
        </a>
      </div>
      <RemoteTaskSettings projects={state.projects} config={config} />
      <div className="wx-status" aria-label="Hermes连接状态">
        <div>
          <span>API 服务</span>
          <strong>{service}</strong>
          {version && <small>{version}</small>}
        </div>
        <div>
          <span>接口认证</span>
          <strong>{authorized ? "已验证" : "未验证"}</strong>
        </div>
        <div>
          <span>微信通道</span>
          <strong
            className={weixin.state === "connected" ? "wx-connected" : ""}
          >
            {weixinStateLabels[weixin.state] || `Hermes 报告：${weixin.state}`}
          </strong>
          {checkedAt && <small>{checkedAt} 检测</small>}
        </div>
      </div>
      <section className="wx-card" aria-label="Hermes服务接口">
        <header>
          <h3>服务接口</h3>
          <span>Hermes Agent</span>
        </header>
        <div className="settings-form wx-form">
          <label>
            API Server 地址
            <input
              aria-label="Hermes API地址"
              placeholder="http://127.0.0.1:8642"
              value={config.apiUrl}
              onChange={(e) => field("apiUrl", e.target.value)}
            />
          </label>
          <label>
            API Server 令牌
            <input
              type="password"
              autoComplete="off"
              aria-label="Hermes API令牌"
              placeholder="对应 API_SERVER_KEY · 仅当前页面会话"
              value={apiToken}
              onChange={(e) => {
                invalidate();
                setApiToken(e.target.value);
              }}
            />
          </label>
          <div className="wx-two">
            <label>
              Profile
              <input
                aria-label="Hermes Profile"
                value={config.profile}
                onChange={(e) => field("profile", e.target.value)}
                maxLength={80}
              />
            </label>
            <label>
              请求超时（秒）
              <input
                aria-label="Hermes请求超时"
                type="number"
                min={3}
                max={30}
                value={config.timeoutSeconds}
                onChange={(e) =>
                  field("timeoutSeconds", Number(e.target.value))
                }
              />
            </label>
          </div>
          <div className="wx-actions">
            <button
              className="primary settings-action"
              disabled={!!busy}
              onClick={() => perform("probe", probe)}
            >
              {busy === "probe" ? (
                <LoaderCircle size={14} className="wx-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              检测接口连接
            </button>
            <button
              className="secondary settings-action"
              disabled={!!busy}
              onClick={() => {
                try {
                  const cleaned = cleanHermesConnection(config);
                  setConfig(cleaned);
                  onChange({ hermes: cleaned });
                  setFeedback("连接信息已保存到本机；令牌不会保存。");
                  onNotify("Hermes 接口设置已保存。");
                } catch (e) {
                  setFeedback((e as Error).message);
                }
              }}
            >
              保存接口设置
            </button>
            <button
              className="settings-text-button"
              onClick={() => {
                invalidate();
                setApiToken("");
                setDashboardToken("");
                setWeixinToken("");
              }}
            >
              断开本页连接
            </button>
          </div>
          {models.length > 0 && (
            <p className="wx-note">Hermes 可用模型：{models.join("、")}</p>
          )}
        </div>
      </section>
      <section className="wx-card" aria-label="微信账号与通道">
        <header>
          <h3>微信账号与通道</h3>
          <span>
            {dashboardReady ? "Dashboard 已验证" : "Dashboard 未验证"}
          </span>
        </header>
        <div className="settings-form wx-form">
          <div className="wx-two">
            <label>
              Dashboard 地址
              <input
                aria-label="Hermes Dashboard地址"
                value={config.dashboardUrl}
                placeholder="http://127.0.0.1:8080"
                onChange={(e) => {
                  field("dashboardUrl", e.target.value);
                  setDashboardToken("");
                }}
              />
            </label>
            <label>
              Dashboard 会话令牌
              <input
                type="password"
                autoComplete="off"
                aria-label="Hermes Dashboard令牌"
                value={dashboardToken}
                placeholder="X-Hermes-Session-Token · 仅当前页面会话"
                onChange={(e) => {
                  invalidate();
                  setDashboardToken(e.target.value);
                }}
              />
            </label>
          </div>
          <p className="wx-note">
            Dashboard 令牌与 API_SERVER_KEY 分开配置。扫码请在 Hermes 中运行{" "}
            <code>{command("gateway setup")}</code> 并选择 Weixin。
          </p>
          <div className="wx-actions">
            <button
              className="secondary settings-action"
              disabled={!!busy}
              onClick={() => perform("channel", readChannel)}
            >
              {busy === "channel" ? (
                <LoaderCircle size={14} className="wx-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              读取微信状态
            </button>
            {dashboardLink && (
              <a
                className="secondary settings-action"
                href={dashboardLink}
                target="_blank"
                rel="noreferrer"
              >
                打开 Hermes Dashboard <ArrowUpRight size={12} />
              </a>
            )}
            <button
              className="settings-text-button"
              onClick={() => copy(command("gateway setup"))}
            >
              <Copy size={12} />
              复制扫码命令
            </button>
          </div>
          <div className="wx-two">
            <label>
              微信机器人 Account ID
              <input
                aria-label="微信机器人账号"
                value={config.accountId}
                placeholder="扫码后取得的 iLink Bot account_id"
                onChange={(e) => field("accountId", e.target.value)}
              />
            </label>
            <label>
              私聊接收范围
              <select
                aria-label="微信私聊策略"
                value={config.dmPolicy}
                onChange={(e) =>
                  field(
                    "dmPolicy",
                    e.target.value as HermesConnection["dmPolicy"],
                  )
                }
              >
                <option value="allowlist">仅授权用户</option>
                <option value="open">所有人（开放私聊）</option>
                <option value="disabled">停用私聊</option>
              </select>
            </label>
          </div>
          <label>
            授权用户 ID
            <input
              aria-label="微信授权用户"
              value={config.allowedUsers}
              placeholder="user_id_1,user_id_2 · 不是微信昵称"
              onChange={(e) => field("allowedUsers", e.target.value)}
            />
          </label>
          <label>
            通知接收会话
            <input
              aria-label="微信通知会话"
              value={config.homeChannel}
              placeholder="可选 · WEIXIN_HOME_CHANNEL 的 chat_id"
              onChange={(e) => field("homeChannel", e.target.value)}
            />
          </label>
          <details className="wx-details">
            <summary>手动更新微信凭据</summary>
            <label>
              微信 Token
              <input
                aria-label="微信机器人令牌"
                type="password"
                autoComplete="off"
                value={weixinToken}
                placeholder="可留空以保留 Hermes 中已保存的扫码凭据"
                onChange={(e) => setWeixinToken(e.target.value)}
              />
            </label>
            <p className="wx-note">
              仅在“应用并启用微信”时传给 Hermes，不保存到本机项目。
            </p>
          </details>
          <div className="wx-actions">
            <button
              className="primary settings-action"
              disabled={!!busy || !dashboardReady}
              onClick={() => perform("apply", (signal) => apply(true, signal))}
            >
              {busy === "apply" ? (
                <LoaderCircle size={14} className="wx-spin" />
              ) : (
                <Check size={14} />
              )}
              应用并启用微信
            </button>
            <button
              className="secondary settings-action"
              disabled={!!busy || !dashboardReady}
              onClick={() =>
                perform("disable", (signal) => apply(false, signal))
              }
            >
              <Unplug size={14} />
              停用微信通道
            </button>
            <button
              className="settings-text-button"
              disabled={!!busy || !dashboardReady}
              onClick={() =>
                perform("channelTest", async (signal) => {
                  const result = await hermesRequest(
                    config,
                    "channelTest",
                    dashboardToken,
                    undefined,
                    signal,
                  );
                  const status = weixinDiagnostic(result);
                  setWeixin(status);
                  if (!status.ok)
                    throw new Error(status.message || "微信通道诊断未通过");
                  return status.state === "restricted"
                    ? "微信已连接，但尚无授权用户；请设置授权用户 ID。"
                    : `通道诊断完成：${weixinStateLabels[status.state] || status.state}。没有发送测试消息。`;
                })
              }
            >
              诊断通道
            </button>
          </div>
          <p className="wx-note">
            软件只在你点击后写入 Hermes 配置，不会自动重启网关。iLink
            机器人以私聊为主，普通微信群消息不保证可达。
          </p>
        </div>
      </section>
      {feedback && (
        <div className="wx-feedback" role="status">
          {safe(feedback)}
        </div>
      )}
      <details className="wx-card wx-guide" open={!state.hermes}>
        <summary>首次部署与扫码</summary>
        <ol>
          <li>
            <b>准备 Hermes</b>
            <p>先按官方安装文档部署 Hermes Agent，并在该环境中完成模型配置。</p>
            <a
              href="https://hermes-agent.nousresearch.com/docs/getting-started/installation"
              target="_blank"
              rel="noreferrer"
            >
              查看安装说明 <ArrowUpRight size={12} />
            </a>
          </li>
          <li>
            <b>扫码绑定微信</b>
            <div className="wx-command">
              <code>{command("gateway setup")}</code>
              <button
                aria-label="复制微信扫码命令"
                onClick={() => copy(command("gateway setup"))}
              >
                <Copy size={13} />
              </button>
            </div>
            <p>
              选择 Weixin，使用手机微信扫描 Hermes
              显示的二维码并确认。账号凭据由 Hermes 保存。
            </p>
          </li>
          <li>
            <b>启用 API 并启动网关</b>
            <p>
              将下方设置合并到对应 Profile 的 .env，单独设置
              API_SERVER_KEY，然后运行网关。
            </p>
            <div className="wx-command">
              <code>{command("gateway")}</code>
              <button
                aria-label="复制网关启动命令"
                onClick={() => copy(command("gateway"))}
              >
                <Copy size={13} />
              </button>
            </div>
          </li>
          <li>
            <b>打开通道管理</b>
            <div className="wx-command">
              <code>{command("dashboard")}</code>
              <button
                aria-label="复制Dashboard启动命令"
                onClick={() => copy(command("dashboard"))}
              >
                <Copy size={13} />
              </button>
            </div>
            <p>
              将 API 和 Dashboard
              地址、各自令牌填入上方，再检测接口与微信状态。让授权用户先给 iLink
              机器人发一条消息，以取得用户和会话 ID。
            </p>
          </li>
        </ol>
        <div className="wx-actions">
          <button
            className="secondary settings-action"
            disabled={!snippet}
            onClick={() => copy(snippet)}
          >
            <Copy size={13} />
            复制配置片段
          </button>
          <button
            className="secondary settings-action"
            disabled={!snippet}
            onClick={() =>
              downloadFile("hermes-weixin.env.example", snippet, "text/plain")
            }
          >
            <Download size={13} />
            下载配置片段
          </button>
        </div>
        <pre>{snippet || snippetError}</pre>
        <p className="wx-note">
          片段不含密钥，不覆盖已有 Hermes
          文件。当前接入提供通道设置与状态检测；微信操控 Twin Stars
          本机任务尚未接通。
        </p>
      </details>
      {logs.length > 0 && (
        <section className="wx-card wx-log" aria-label="Hermes连接记录">
          <header>
            <h3>连接记录</h3>
            <button
              className="settings-text-button"
              onClick={() => setLogs([])}
            >
              清空本页记录
            </button>
          </header>
          {logs.map((log, i) => (
            <div key={i}>
              <time>{log.time}</time>
              <span>{log.ok ? "完成" : "失败"}</span>
              <p>{log.text}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
