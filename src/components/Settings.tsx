import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Code2,
  Cpu,
  Download,
  FlaskConical,
  Globe2,
  ImagePlus,
  KeyRound,
  Link2,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Pencil,
  Plus,
  Plug,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { Connector, ModelConfig, Persona, SettingsProps } from "../types";
import "./Settings.css";
import WeChatSettings from "./WeChatSettings";
import UpdateSettings from "./UpdateSettings";
import ModelConnection, {
  ModelProtocolFields,
  ModelTestResult,
} from "./ModelConnection";
import {
  removeSavedModelKey,
  getModelKey,
  saveModelKey,
  hasLocalKeyStorage,
  getModelTest,
  rememberModelTest,
} from "../modelApi";

type Section =
  "models" | "personas" | "connectors" | "remote" | "team" | "updates";
const sections = [
  { id: "models", label: "模型服务", icon: Cpu, caption: "连接你的创作引擎" },
  {
    id: "personas",
    label: "聊天身份",
    icon: Users,
    caption: "组建你的 AI 设计团队",
  },
  {
    id: "connectors",
    label: "工具与连接器",
    icon: Plug,
    caption: "让工具进入工作流",
  },
  {
    id: "remote",
    label: "微信遥控",
    icon: MessageCircle,
    caption: "Hermes Agent 微信连接",
  },
  {
    id: "team",
    label: "团队与权限",
    icon: ShieldCheck,
    caption: "让每个人专注所长",
  },
  {
    id: "updates",
    label: "版本与更新",
    icon: RefreshCw,
    caption: "持续进化的工作空间",
  },
] as const;
const capabilities = [
  { id: "text", label: "文本推理" },
  { id: "vision", label: "图片理解" },
  { id: "image", label: "图片生成" },
  { id: "edit", label: "图片编辑" },
  { id: "mask", label: "局部重绘" },
];
const colors = [
  "#667d70",
  "#9b7557",
  "#8b80ad",
  "#60849a",
  "#bd7882",
  "#a58b47",
];
const uid = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
type ModelCategory = "reasoning" | "image";
function modelCategory(model: ModelConfig): ModelCategory {
  return (
    model.category ??
    (model.capabilities.some((capability) =>
      ["image", "edit", "mask"].includes(capability),
    )
      ? "image"
      : "reasoning")
  );
}
const blankModel = (category: ModelCategory): ModelConfig => ({
  id: uid("model"),
  name: "",
  provider: "自定义兼容接口",
  baseUrl: "",
  modelId: "",
  category,
  capabilities: category === "image" ? ["image"] : ["text"],
  status: "unverified",
  concurrency: 1,
});
const blankPersona = (modelId: string): Persona => ({
  id: uid("persona"),
  name: "",
  role: "创意策划",
  tone: "清晰、专业，先给结论，再解释设计选择。",
  avatar: "✦",
  color: colors[0],
  modelId,
  enabled: true,
});

function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`settings-toggle ${checked ? "is-on" : ""}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
    >
      <span />
    </button>
  );
}
function Avatar({
  persona,
}: {
  persona: Pick<Persona, "name" | "avatar" | "color">;
}) {
  return (
    <span
      className="settings-avatar"
      style={{ background: `${persona.color}18`, color: persona.color }}
    >
      {persona.avatar.startsWith("data:image/") ? (
        <img src={persona.avatar} alt={persona.name} />
      ) : (
        persona.avatar || persona.name.slice(0, 1)
      )}
    </span>
  );
}
function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first =
      panel.current?.querySelector<HTMLElement>("input, select, textarea") ??
      panel.current?.querySelector<HTMLElement>("button");
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab") return;
      const items = panel.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select, textarea, [tabindex="0"]',
      );
      if (!items?.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === items[items.length - 1]
      ) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus();
    };
  }, []);
  return (
    <div
      className="settings-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={panel}
      >
        <div className="settings-modal-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭弹窗"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Settings({
  state,
  onChange,
  onNotify,
  updatesRequest,
}: SettingsProps) {
  const [section, setSection] = useState<Section>("models");
  useEffect(() => {
    if (updatesRequest) setSection("updates");
  }, [updatesRequest]);
  const [feedback, setFeedback] = useState("");
  const [modelDraft, setModelDraft] = useState<ModelConfig | null>(null);
  const [personaDraft, setPersonaDraft] = useState<Persona | null>(null);
  const [connectorDraft, setConnectorDraft] = useState<Connector | null>(null);
  const [transport, setTransport] = useState<"http" | "stdio">("http");
  const [sessionKeys, setSessionKeys] = useState<Record<string, string>>({});
  const [keyBusy, setKeyBusy] = useState(false);
  const keyBusyRef = useRef(false);
  const localKeys = hasLocalKeyStorage();
  const [, refreshModelTests] = useState(0);
  const draftToken = modelDraft
    ? (sessionKeys[modelDraft.id] ?? getModelKey(modelDraft))
    : "";
  const testFor = getModelTest;
  function editModel(model: ModelConfig) {
    setSessionKeys((previous) => ({
      ...previous,
      [model.id]: getModelKey(model),
    }));
    setModelDraft({ ...model, capabilities: [...model.capabilities] });
  }
  const [teamName, setTeamName] = useState(state.teamName);
  const [inviteName, setInviteName] = useState("");
  const [members, setMembers] = useState([
    {
      id: "owner",
      name: "你",
      subtitle: "工作空间所有者",
      role: "管理员",
      avatar: "Y",
      color: "#657b6c",
    },
    {
      id: "demo-1",
      name: "林小满",
      subtitle: "示例成员 · 初级设计师",
      role: "设计师",
      avatar: "林",
      color: "#a88565",
    },
    {
      id: "demo-2",
      name: "陈亦",
      subtitle: "示例成员 · 资深设计师",
      role: "审核者",
      avatar: "陈",
      color: "#8a80a2",
    },
  ]);
  const fileInput = useRef<HTMLInputElement>(null);
  const activeSection = sections.find((item) => item.id === section)!;
  const tell = (text: string) => {
    setFeedback(text);
    onNotify(text);
  };
  const moveSection = (next: Section) => {
    setSection(next);
    setFeedback("");
  };
  async function saveModel(event: FormEvent) {
    event.preventDefault();
    if (!modelDraft) return;
    if (!modelDraft.capabilities.length) {
      tell("请至少选择一种模型能力。");
      return;
    }
    const draft = {
      ...modelDraft,
      category: modelCategory(modelDraft),
      name: modelDraft.name.trim(),
      modelId: modelDraft.modelId.trim(),
      baseUrl: modelDraft.baseUrl.trim(),
      status: "unverified" as const,
    };
    if (!draft.name || !draft.modelId || !draft.baseUrl) {
      tell("请填写显示名称、接口地址和模型 ID。");
      return;
    }
    try {
      const url = new URL(draft.baseUrl);
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw Error();
      if (
        url.protocol === "http:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )
        throw Error();
    } catch {
      tell(
        "请输入有效的 HTTPS 接口地址，本机接口可使用 HTTP；密钥请填入专用输入框。",
      );
      return;
    }
    for (const path of [draft.modelsPath, draft.chatPath, draft.imagePath]) {
      if (
        path?.trim() &&
        (!/^\/[a-zA-Z0-9_./{}:-]+$/.test(path.trim()) ||
          path.startsWith("//") ||
          path.includes(".."))
      ) {
        tell("接口路径必须为 / 开头的相对路径，不能包含域名或 ..");
        return;
      }
    }
    if (keyBusyRef.current) return;
    keyBusyRef.current = true;
    setKeyBusy(true);
    try {
      await saveModelKey(draft, draftToken);
    } catch (error) {
      tell(
        error instanceof Error ? error.message : "密钥保存失败，未保存配置。",
      );
      return;
    } finally {
      keyBusyRef.current = false;
      setKeyBusy(false);
    }
    onChange({
      models: state.models.some((item) => item.id === draft.id)
        ? state.models.map((item) => (item.id === draft.id ? draft : item))
        : [...state.models, draft],
    });
    setModelDraft(null);
    tell(
      localKeys
        ? "模型配置已保存，API Key 已加密保存在本机，下次启动自动读取。"
        : "配置已保存；网页版密钥仅当前会话有效。使用桌面安装版可加密保存密钥。",
    );
  }
  async function removeModel(model: ModelConfig) {
    if (state.models.length <= 1) {
      tell("至少保留一个模型配置。你可以编辑当前模型，或先添加替代模型。");
      return;
    }
    const models = state.models.filter((item) => item.id !== model.id);
    if (keyBusyRef.current) return;
    keyBusyRef.current = true;
    setKeyBusy(true);
    try {
      await removeSavedModelKey(model.id);
    } catch (error) {
      tell(
        error instanceof Error ? error.message : "密钥清除失败，未删除模型。",
      );
      return;
    } finally {
      keyBusyRef.current = false;
      setKeyBusy(false);
    }
    const affected = state.personas.filter(
      (persona) => persona.modelId === model.id,
    ).length;
    onChange({
      models,
      personas: state.personas.map((persona) =>
        persona.modelId === model.id
          ? { ...persona, modelId: models[0].id }
          : persona,
      ),
    });
    setSessionKeys((previous) => {
      const next = { ...previous };
      delete next[model.id];
      return next;
    });
    tell(
      `已删除“${model.name}”配置。${affected ? `${affected} 个聊天身份已改为使用“${models[0].name}”。` : ""}`,
    );
  }
  function savePersona(event: FormEvent) {
    event.preventDefault();
    if (!personaDraft || !personaDraft.name.trim()) return;
    if (!state.models.some((model) => model.id === personaDraft.modelId)) {
      tell("请先配置一个模型，再绑定聊天身份。");
      return;
    }
    const draft = { ...personaDraft, name: personaDraft.name.trim() };
    onChange({
      personas: state.personas.some((item) => item.id === draft.id)
        ? state.personas.map((item) => (item.id === draft.id ? draft : item))
        : [...state.personas, draft],
    });
    setPersonaDraft(null);
    tell(`“${draft.name}”已保存，可在 01 全流程工作台中使用。`);
  }
  function editConnector(connector: Connector) {
    setConnectorDraft({ ...connector });
    setTransport(connector.endpoint.trim().startsWith("{") ? "stdio" : "http");
  }
  function saveConnector(event: FormEvent) {
    event.preventDefault();
    if (!connectorDraft) return;
    const draft = {
      ...connectorDraft,
      name: connectorDraft.name.trim(),
      endpoint: connectorDraft.endpoint.trim(),
      status: "unverified" as const,
    };
    if (!draft.name || !draft.endpoint) {
      tell("请填写连接器名称与配置。");
      return;
    }
    if (draft.type === "MCP" && transport === "stdio") {
      try {
        const config = JSON.parse(draft.endpoint);
        if (
          !config.command ||
          typeof config.command !== "string" ||
          (config.args !== undefined && !Array.isArray(config.args))
        )
          throw Error();
      } catch {
        tell("stdio 配置需要有效 JSON，包含 command 字符串与可选 args 数组。");
        return;
      }
    } else if (!/^https?:\/\//i.test(draft.endpoint)) {
      tell("HTTP 接口地址需以 https:// 或 http:// 开头。");
      return;
    }
    onChange({
      connectors: state.connectors.some((item) => item.id === draft.id)
        ? state.connectors.map((item) => (item.id === draft.id ? draft : item))
        : [...state.connectors, draft],
    });
    setConnectorDraft(null);
    tell("连接器配置已保存；未执行命令或网络请求，连接仍未验证。");
  }

  return (
    <div className="settings-shell">
      <aside className="settings-nav">
        <div className="settings-nav-title">
          <Settings2 size={19} />
          <span>设置中心</span>
        </div>
        <p className="settings-nav-subtitle">让工作空间更合你意</p>
        <nav aria-label="设置导航">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`settings-nav-item ${section === id ? "is-active" : ""}`}
              onClick={() => moveSection(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
              {section === id && <ChevronRight size={14} />}
            </button>
          ))}
        </nav>
        <div className="settings-nav-footer">
          <span className="settings-mini-mark">✦</span>
          <div>
            <strong>Twin Stars Studio</strong>
            <span>本机工作空间</span>
          </div>
          <span className="settings-small-dot" />
        </div>
      </aside>
      <main className="settings-main">
        <div className="settings-content">
          <header className="settings-page-heading">
            <div>
              <span className="settings-eyebrow">WORKSPACE / SETTINGS</span>
              <h1>{activeSection.label}</h1>
              <p>{activeSection.caption}</p>
            </div>
            <span className="settings-prototype-badge">
              <FlaskConical size={13} />
              配置保存在本机
            </span>
          </header>
          {feedback && (
            <div className="settings-feedback" role="status">
              <CheckCircle2 size={17} />
              <span>{feedback}</span>
              <button
                className="icon-button"
                aria-label="关闭提示"
                onClick={() => setFeedback("")}
              >
                <X size={14} />
              </button>
            </div>
          )}

          {section === "models" && (
            <>
              {(["reasoning", "image"] as const).map((category) => {
                const models = state.models.filter(
                  (model) => modelCategory(model) === category,
                );
                const title =
                  category === "reasoning" ? "推理模型" : "图像模型";
                return (
                  <section
                    className="settings-model-group"
                    key={category}
                    aria-label={title}
                  >
                    <div className="settings-section-heading">
                      <div>
                        <h2>
                          {title}
                          <span className="settings-group-count">
                            {models.length}
                          </span>
                        </h2>
                        <p>
                          {category === "reasoning"
                            ? "文本推理、图片理解与项目协作"
                            : "图片生成、图片编辑与局部重绘"}
                        </p>
                      </div>
                      <button
                        className="primary settings-action"
                        onClick={() => setModelDraft(blankModel(category))}
                      >
                        <Plus size={15} />
                        添加{title}
                      </button>
                    </div>
                    <div className="settings-model-list">
                      {models.map((model, index) => (
                        <article className="settings-model-card" key={model.id}>
                          <div className="settings-model-top">
                            <div
                              className={`settings-model-symbol settings-symbol-${index % 4}`}
                            >
                              {category === "reasoning" ? (
                                <Cpu size={23} />
                              ) : (
                                <ImagePlus size={23} />
                              )}
                            </div>
                            <div className="settings-model-title">
                              <h3>
                                {model.name}
                                <span className="settings-state-badge">
                                  {testFor(model)
                                    ? testFor(model)!.ok
                                      ? "测试成功"
                                      : "测试失败"
                                    : model.status === "demo"
                                      ? "演示配置"
                                      : "未验证"}
                                </span>
                              </h3>
                              <p>
                                {model.provider} <span> / </span>{" "}
                                <code>{model.modelId}</code>
                              </p>
                            </div>
                            <div className="settings-card-actions">
                              <button
                                className="icon-button"
                                aria-label={`编辑 ${model.name}`}
                                onClick={() => editModel(model)}
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                className="icon-button settings-delete"
                                disabled={state.models.length <= 1}
                                title={
                                  state.models.length <= 1
                                    ? "至少保留一个模型配置"
                                    : "删除模型"
                                }
                                aria-label={`删除 ${model.name}`}
                                onClick={() => removeModel(model)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                          <div className="settings-model-info">
                            <span className="settings-model-url">
                              <Link2 size={13} />
                              {model.baseUrl || "尚未设置接口地址"}
                            </span>
                            <span>并发 {model.concurrency}</span>
                          </div>
                          <div className="settings-model-bottom">
                            <div className="settings-chips">
                              {model.capabilities.map((capability) => (
                                <span
                                  className="settings-chip"
                                  key={capability}
                                >
                                  {capabilities.find(
                                    (item) => item.id === capability,
                                  )?.label ?? capability}
                                </span>
                              ))}
                            </div>
                            <button
                              className="settings-text-button"
                              onClick={() => editModel(model)}
                            >
                              <FlaskConical size={14} />
                              连接测试 / 获取模型
                            </button>
                          </div>
                          {testFor(model) && (
                            <ModelTestResult result={testFor(model)!} />
                          )}
                        </article>
                      ))}
                    </div>
                    {!models.length && (
                      <div className="settings-model-group-empty">
                        尚未配置{title}
                      </div>
                    )}
                  </section>
                );
              })}
              <div className="settings-footnote">
                <LockKeyhole size={15} />
                <p>
                  {localKeys
                    ? "API Key 加密保存在本机，重启后自动读取，可随时清除。"
                    : "网页版 API Key 仅当前会话有效；桌面安装版支持本机加密保存。"}
                  测试会发送真实请求；测试结果仅代表当前配置与当前时刻。
                </p>
              </div>
            </>
          )}

          {section === "personas" && (
            <>
              <div className="settings-section-heading">
                <div>
                  <h2>你的 AI 设计团队</h2>
                  <p>
                    每个身份都有自己的职责、表达方式和模型。仅在 01 工作台出现。
                  </p>
                </div>
                <button
                  className="primary settings-action"
                  disabled={!state.models.length}
                  onClick={() =>
                    setPersonaDraft(blankPersona(state.models[0]?.id ?? ""))
                  }
                >
                  <Plus size={16} />
                  添加身份
                </button>
              </div>
              <div className="settings-persona-grid">
                {state.personas.map((persona) => (
                  <article
                    className={`settings-persona-card ${!persona.enabled ? "is-disabled" : ""}`}
                    key={persona.id}
                  >
                    <div className="settings-persona-top">
                      <Avatar persona={persona} />
                      <Toggle
                        label={`启用 ${persona.name}`}
                        checked={persona.enabled}
                        onChange={() =>
                          onChange({
                            personas: state.personas.map((item) =>
                              item.id === persona.id
                                ? { ...item, enabled: !item.enabled }
                                : item,
                            ),
                          })
                        }
                      />
                    </div>
                    <h3>
                      {persona.name}
                      <span>AI 身份</span>
                    </h3>
                    <p className="settings-persona-role">{persona.role}</p>
                    <p className="settings-persona-tone">“{persona.tone}”</p>
                    <div className="settings-persona-model">
                      <Cpu size={13} />
                      {state.models.find((item) => item.id === persona.modelId)
                        ?.name ?? "未绑定模型"}
                    </div>
                    <div className="settings-persona-footer">
                      <button
                        className="settings-text-button"
                        onClick={() => setPersonaDraft({ ...persona })}
                      >
                        <Pencil size={14} />
                        编辑身份
                      </button>
                      <button
                        className="icon-button settings-delete"
                        aria-label={`删除身份 ${persona.name}`}
                        onClick={() => {
                          onChange({
                            personas: state.personas.filter(
                              (item) => item.id !== persona.id,
                            ),
                          });
                          tell(
                            `已删除聊天身份“${persona.name}”。历史消息保留原有署名。`,
                          );
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                ))}
                <button
                  className="settings-persona-add"
                  disabled={!state.models.length}
                  onClick={() =>
                    setPersonaDraft(blankPersona(state.models[0]?.id ?? ""))
                  }
                >
                  <span>
                    <Plus size={24} />
                  </span>
                  <strong>邀请一位新搭档</strong>
                  <p>角色数量不设固定上限</p>
                </button>
              </div>
              <div className="settings-footnote">
                <ShieldCheck size={16} />
                <p>
                  头像代表 AI
                  角色，不代表真人。同模型的不同身份也不自动构成独立审核；审核隔离将在正式执行引擎中实现。
                </p>
              </div>
            </>
          )}

          {section === "connectors" && (
            <>
              <div className="settings-section-heading">
                <div>
                  <h2>连接工作流里的工具</h2>
                  <p>统一管理 MCP、服务 API 与消息通道。</p>
                </div>
                <button
                  className="primary settings-action"
                  onClick={() => {
                    setTransport("http");
                    setConnectorDraft({
                      id: uid("connector"),
                      name: "",
                      type: "MCP",
                      endpoint: "",
                      enabled: false,
                      status: "unconfigured",
                    });
                  }}
                >
                  <Plus size={16} />
                  添加连接器
                </button>
              </div>
              <div className="settings-connector-list">
                {state.connectors.map((connector) => (
                  <article
                    className="settings-connector-card"
                    key={connector.id}
                  >
                    <span className="settings-connector-icon">
                      {connector.type === "Channel" ? (
                        <MessageCircle size={21} />
                      ) : connector.type === "MCP" ? (
                        <Plug size={21} />
                      ) : (
                        <Code2 size={21} />
                      )}
                    </span>
                    <div className="settings-connector-body">
                      <h3>
                        {connector.name}
                        <span className="settings-chip">{connector.type}</span>
                        <span className="settings-state-badge">
                          {connector.status === "demo"
                            ? "演示接入"
                            : connector.status === "unverified"
                              ? "未验证"
                              : "待配置"}
                        </span>
                      </h3>
                      <p>
                        {connector.name.toLowerCase().includes("lovart")
                          ? "预留接入 · 等待可验证的官方或自有服务配置"
                          : connector.name.toLowerCase().includes("liblib")
                            ? "API 适配入口 · 此处不代表官方 MCP"
                            : connector.name.includes("钉")
                              ? "组织授权后接入官方 MCP / API"
                              : connector.name.includes("微信") ||
                                  connector.name
                                    .toLowerCase()
                                    .includes("wechat")
                                ? "消息通道演示 · 普通微信与企业微信分别接入"
                                : connector.endpoint ||
                                  "添加 HTTP 地址或 stdio 命令配置"}
                      </p>
                    </div>
                    <div className="settings-connector-controls">
                      <Toggle
                        label={`启用 ${connector.name} 配置`}
                        checked={connector.enabled}
                        onChange={() => {
                          onChange({
                            connectors: state.connectors.map((item) =>
                              item.id === connector.id
                                ? { ...item, enabled: !item.enabled }
                                : item,
                            ),
                          });
                          tell(
                            `${connector.name} 配置已${connector.enabled ? "停用" : "启用"}；原型不建立实际连接。`,
                          );
                        }}
                      />
                      <button
                        className="icon-button"
                        aria-label={`配置 ${connector.name}`}
                        onClick={() => editConnector(connector)}
                      >
                        <Settings2 size={17} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              <div className="settings-info-panel">
                <Terminal size={20} />
                <div>
                  <h3>标准协议，自由扩展</h3>
                  <p>
                    MCP 支持 HTTP 地址与本机 stdio 命令配置；API
                    连接器使用服务端适配器。当前配置可编辑保存，但不会启动命令、验证凭据或调用外部服务。
                  </p>
                </div>
              </div>
              <div className="settings-footnote">
                <KeyRound size={15} />
                <p>
                  请勿把密钥或令牌写入连接器地址、命令或
                  JSON；当前连接器配置会保存在本机。
                </p>
              </div>
            </>
          )}

          {section === "remote" && (
            <WeChatSettings
              state={state}
              onChange={onChange}
              onNotify={onNotify}
            />
          )}

          {section === "team" && (
            <>
              <div className="settings-panel settings-team-name">
                <div>
                  <h3>工作空间</h3>
                  <p>团队名称用于工作台与项目的归属展示。</p>
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!teamName.trim()) return;
                    onChange({ teamName: teamName.trim() });
                    tell("团队名称已保存到本机。");
                  }}
                >
                  <input
                    aria-label="团队名称"
                    value={teamName}
                    onChange={(event) => setTeamName(event.target.value)}
                    required
                  />
                  <button className="secondary" type="submit">
                    保存
                  </button>
                </form>
              </div>
              <div className="settings-section-heading">
                <div>
                  <h2>成员与权限</h2>
                  <p>以下为权限界面示意。成员与权限操作仅在本次会话展示。</p>
                </div>
                <span className="settings-count-pill">
                  {members.length} 位成员 · 演示
                </span>
              </div>
              <div className="settings-member-list">
                {members.map((member) => (
                  <div className="settings-member" key={member.id}>
                    <Avatar persona={member} />
                    <div>
                      <h3>
                        {member.name}
                        {member.id === "owner" && (
                          <span className="settings-state-badge">你</span>
                        )}
                      </h3>
                      <p>{member.subtitle}</p>
                    </div>
                    <select
                      aria-label={`${member.name} 的演示权限`}
                      disabled={member.id === "owner"}
                      value={member.role}
                      onChange={(event) => {
                        setMembers((items) =>
                          items.map((item) =>
                            item.id === member.id
                              ? { ...item, role: event.target.value }
                              : item,
                          ),
                        );
                        tell("演示权限已调整；未修改服务端授权。");
                      }}
                    >
                      <option>管理员</option>
                      <option>设计师</option>
                      <option>审核者</option>
                      <option>访客</option>
                    </select>
                  </div>
                ))}
              </div>
              <form
                className="settings-invite-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!inviteName.trim()) return;
                  setMembers((items) => [
                    ...items,
                    {
                      id: uid("member"),
                      name: inviteName.trim(),
                      subtitle: "演示成员 · 未发送邀请",
                      role: "设计师",
                      avatar: inviteName.trim().slice(0, 1),
                      color: colors[items.length % colors.length],
                    },
                  ]);
                  setInviteName("");
                  tell("已添加演示成员，没有发送邀请或创建真实账号。");
                }}
              >
                <Plus size={17} />
                <input
                  aria-label="演示成员昵称"
                  value={inviteName}
                  onChange={(event) => setInviteName(event.target.value)}
                  placeholder="输入昵称，体验成员管理"
                  required
                />
                <button className="secondary" type="submit">
                  添加演示成员
                </button>
              </form>
              <div className="settings-section-heading">
                <div>
                  <h2>角色能力概览</h2>
                  <p>
                    权限与设计经验分开管理；初级与高级界面都遵守同一权限规则。
                  </p>
                </div>
              </div>
              <div className="settings-permission-table">
                <table>
                  <thead>
                    <tr>
                      <th>能力</th>
                      <th>管理员</th>
                      <th>设计师</th>
                      <th>审核者</th>
                      <th>访客</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        label: "查看共享项目",
                        allowed: [true, true, true, true],
                      },
                      {
                        label: "创作与生成图片",
                        allowed: [true, true, false, false],
                      },
                      {
                        label: "确认方向与审核",
                        allowed: [true, false, true, false],
                      },
                      {
                        label: "模型、额度与成员管理",
                        allowed: [true, false, false, false],
                      },
                    ].map((row) => (
                      <tr key={row.label}>
                        <td>{row.label}</td>
                        {row.allowed.map((allowed, index) => (
                          <td key={index}>
                            {allowed ? (
                              <Check size={15} aria-label="允许" />
                            ) : (
                              <span aria-label="不允许">—</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {section === "updates" && <UpdateSettings onNotify={onNotify} />}
        </div>
      </main>

      {modelDraft && (
        <Modal
          title={
            state.models.some((model) => model.id === modelDraft.id)
              ? "编辑模型服务"
              : modelCategory(modelDraft) === "reasoning"
                ? "添加推理模型"
                : "添加图像模型"
          }
          subtitle="配置接口、获取模型并验证实际调用。保存后可在工作台进行文本对话或图片生成。"
          onClose={() => setModelDraft(null)}
        >
          <form className="settings-form" onSubmit={saveModel}>
            <fieldset disabled={keyBusy} style={{ display: "contents" }}>
              <ModelProtocolFields
                model={modelDraft}
                onChange={setModelDraft}
              />
              <label>
                模型板块
                <select
                  aria-label="模型板块"
                  value={modelCategory(modelDraft)}
                  onChange={(event) =>
                    setModelDraft({
                      ...modelDraft,
                      category: event.target.value as ModelCategory,
                    })
                  }
                >
                  <option value="reasoning">推理模型</option>
                  <option value="image">图像模型</option>
                </select>
              </label>
              <div className="settings-form-grid">
                <label>
                  显示名称
                  <input
                    value={modelDraft.name}
                    onChange={(event) =>
                      setModelDraft({ ...modelDraft, name: event.target.value })
                    }
                    placeholder={
                      modelCategory(modelDraft) === "reasoning"
                        ? "例如：创意推理引擎"
                        : "例如：图像创作引擎"
                    }
                    required
                  />
                </label>
                <label>
                  服务提供方
                  <input
                    value={modelDraft.provider}
                    onChange={(event) =>
                      setModelDraft({
                        ...modelDraft,
                        provider: event.target.value,
                      })
                    }
                    placeholder="自定义兼容接口"
                  />
                </label>
              </div>
              <label>
                接口地址 <span>Base URL</span>
                <input
                  value={modelDraft.baseUrl}
                  onChange={(event) => {
                    if (event.target.value.trim() !== modelDraft.baseUrl.trim())
                      setSessionKeys((previous) => ({
                        ...previous,
                        [modelDraft.id]: "",
                      }));
                    setModelDraft({
                      ...modelDraft,
                      baseUrl: event.target.value,
                    });
                  }}
                  placeholder="https://api.example.com/v1"
                  required
                />
              </label>
              <label>
                模型标识 <span>Model ID</span>
                <input
                  value={modelDraft.modelId}
                  onChange={(event) =>
                    setModelDraft({
                      ...modelDraft,
                      modelId: event.target.value,
                    })
                  }
                  placeholder="填写服务商提供的实际模型 ID"
                  required
                />
              </label>
              <label>
                API Key{" "}
                <span>
                  {localKeys
                    ? "本机加密保存，重启自动读取"
                    : "网页版仅当前会话；桌面版可保存"}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={draftToken}
                  onChange={(event) =>
                    setSessionKeys({
                      ...sessionKeys,
                      [modelDraft.id]: event.target.value,
                    })
                  }
                  placeholder="服务商 API Key；本机免认证接口可留空"
                />
              </label>
              <ModelConnection
                model={modelDraft}
                token={draftToken}
                onChange={setModelDraft}
                onResult={(model, token, result) => {
                  rememberModelTest(model, token, result);
                  refreshModelTests((value) => value + 1);
                }}
              />
              <fieldset className="settings-capabilities">
                <legend>
                  模型能力 <span>按实际接口选择</span>
                </legend>
                {capabilities.map((capability) => (
                  <label key={capability.id}>
                    <input
                      type="checkbox"
                      checked={modelDraft.capabilities.includes(capability.id)}
                      onChange={() =>
                        setModelDraft({
                          ...modelDraft,
                          capabilities: modelDraft.capabilities.includes(
                            capability.id,
                          )
                            ? modelDraft.capabilities.filter(
                                (item) => item !== capability.id,
                              )
                            : [...modelDraft.capabilities, capability.id],
                        })
                      }
                    />
                    {capability.label}
                  </label>
                ))}
              </fieldset>
              <label>
                并发任务数
                <input
                  className="settings-small-input"
                  type="number"
                  min={1}
                  step={1}
                  value={modelDraft.concurrency}
                  onChange={(event) =>
                    setModelDraft({
                      ...modelDraft,
                      concurrency: Math.max(
                        1,
                        Math.floor(Number(event.target.value) || 1),
                      ),
                    })
                  }
                />
              </label>
              <div className="settings-form-note">
                <LockKeyhole size={15} />
                <p>
                  {localKeys
                    ? "密钥使用系统加密保存，随当前 Windows 账户自动读取，不包含在导出的项目文件中。"
                    : "网页版本暂存密钥；需要重启后继续使用，请打开桌面安装版。"}
                  能力标签不会自动启用尚未接入的画布操作。
                </p>
              </div>
              <div className="settings-modal-footer">
                <button
                  type="button"
                  className="settings-text-button"
                  onClick={async () => {
                    if (keyBusyRef.current) return;
                    keyBusyRef.current = true;
                    setKeyBusy(true);
                    try {
                      await removeSavedModelKey(modelDraft.id);
                      setSessionKeys((previous) => ({
                        ...previous,
                        [modelDraft.id]: "",
                      }));
                      tell("密钥已清除。");
                    } catch (error) {
                      tell(
                        error instanceof Error
                          ? error.message
                          : "密钥清除失败。",
                      );
                    } finally {
                      keyBusyRef.current = false;
                      setKeyBusy(false);
                    }
                  }}
                >
                  <FlaskConical size={15} />
                  清除密钥
                </button>
                <div>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => setModelDraft(null)}
                  >
                    取消
                  </button>
                  <button className="primary" type="submit">
                    {keyBusy ? "正在保存…" : "保存配置"}
                  </button>
                </div>
              </div>
            </fieldset>
          </form>
        </Modal>
      )}
      {personaDraft && (
        <Modal
          title={
            state.personas.some((persona) => persona.id === personaDraft.id)
              ? "编辑聊天身份"
              : "创建聊天身份"
          }
          subtitle="让你的 AI 搭档有清晰的职责与独特的表达。"
          onClose={() => setPersonaDraft(null)}
        >
          <form className="settings-form" onSubmit={savePersona}>
            <div className="settings-avatar-editor">
              <Avatar persona={personaDraft} />
              <div>
                <label>
                  头像符号
                  <input
                    maxLength={8}
                    value={
                      personaDraft.avatar.startsWith("data:image/")
                        ? ""
                        : personaDraft.avatar
                    }
                    placeholder="✦ / emoji / 姓名首字"
                    onChange={(event) =>
                      setPersonaDraft({
                        ...personaDraft,
                        avatar: event.target.value,
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="settings-text-button"
                  onClick={() => fileInput.current?.click()}
                >
                  <ImagePlus size={14} />
                  上传头像
                </button>
                <input
                  className="settings-hidden"
                  ref={fileInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    if (file.size > 2 * 1024 * 1024) {
                      tell("请选择小于 2 MB 的头像图片。");
                      return;
                    }
                    const reader = new FileReader();
                    reader.onload = () =>
                      setPersonaDraft((previous) =>
                        previous
                          ? { ...previous, avatar: String(reader.result) }
                          : null,
                      );
                    reader.readAsDataURL(file);
                  }}
                />
              </div>
            </div>
            <div className="settings-colors" role="group" aria-label="身份颜色">
              {colors.map((color) => (
                <button
                  type="button"
                  key={color}
                  aria-label={`选择颜色 ${color}`}
                  aria-pressed={personaDraft.color === color}
                  style={{ background: color }}
                  onClick={() => setPersonaDraft({ ...personaDraft, color })}
                >
                  {personaDraft.color === color && <Check size={14} />}
                </button>
              ))}
            </div>
            <div className="settings-form-grid">
              <label>
                昵称
                <input
                  value={personaDraft.name}
                  onChange={(event) =>
                    setPersonaDraft({
                      ...personaDraft,
                      name: event.target.value,
                    })
                  }
                  placeholder="例如：星野"
                  required
                />
              </label>
              <label>
                职责
                <input
                  value={personaDraft.role}
                  onChange={(event) =>
                    setPersonaDraft({
                      ...personaDraft,
                      role: event.target.value,
                    })
                  }
                  placeholder="例如：视觉总监"
                />
              </label>
            </div>
            <label>
              说话语气与工作风格
              <textarea
                rows={3}
                value={personaDraft.tone}
                onChange={(event) =>
                  setPersonaDraft({ ...personaDraft, tone: event.target.value })
                }
              />
            </label>
            <label>
              绑定模型
              <select
                value={personaDraft.modelId}
                onChange={(event) =>
                  setPersonaDraft({
                    ...personaDraft,
                    modelId: event.target.value,
                  })
                }
              >
                {state.models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="settings-setting-row">
              <div>
                <h3>启用聊天身份</h3>
                <p>在 01 工作台显示；不影响无限画布的模型选择。</p>
              </div>
              <Toggle
                label="启用身份"
                checked={personaDraft.enabled}
                onChange={() =>
                  setPersonaDraft({
                    ...personaDraft,
                    enabled: !personaDraft.enabled,
                  })
                }
              />
            </div>
            <div className="settings-modal-footer">
              <span className="settings-muted-small">AI 身份 · 非真人账号</span>
              <div>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => setPersonaDraft(null)}
                >
                  取消
                </button>
                <button className="primary" type="submit">
                  保存身份
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {connectorDraft && (
        <Modal
          title="配置工具连接器"
          subtitle="保存接入参数，不建立真实连接。请勿在配置中填写密钥。"
          onClose={() => setConnectorDraft(null)}
        >
          <form className="settings-form" onSubmit={saveConnector}>
            <div className="settings-form-grid">
              <label>
                连接器名称
                <input
                  required
                  value={connectorDraft.name}
                  onChange={(event) =>
                    setConnectorDraft({
                      ...connectorDraft,
                      name: event.target.value,
                    })
                  }
                  placeholder="例如：自有设计工具"
                />
              </label>
              <label>
                连接类型
                <select
                  value={connectorDraft.type}
                  onChange={(event) =>
                    setConnectorDraft({
                      ...connectorDraft,
                      type: event.target.value as Connector["type"],
                    })
                  }
                >
                  <option value="MCP">MCP</option>
                  <option value="API">API</option>
                  <option value="Channel">消息通道</option>
                </select>
              </label>
            </div>
            {connectorDraft.type === "MCP" && (
              <label>
                传输方式
                <select
                  value={transport}
                  onChange={(event) => {
                    setTransport(event.target.value as "stdio" | "http");
                    setConnectorDraft({ ...connectorDraft, endpoint: "" });
                  }}
                >
                  <option value="http">HTTP / Streamable HTTP</option>
                  <option value="stdio">本机 stdio 命令</option>
                </select>
              </label>
            )}
            <label>
              {connectorDraft.type === "MCP" && transport === "stdio"
                ? "命令配置 JSON"
                : "服务地址"}
              <textarea
                className="settings-code-input"
                rows={
                  connectorDraft.type === "MCP" && transport === "stdio" ? 6 : 3
                }
                value={connectorDraft.endpoint}
                onChange={(event) =>
                  setConnectorDraft({
                    ...connectorDraft,
                    endpoint: event.target.value,
                  })
                }
                required
                placeholder={
                  connectorDraft.type === "MCP" && transport === "stdio"
                    ? '{\n  "command": "npx",\n  "args": ["-y", "your-mcp-server"]\n}'
                    : "https://your-service.example.com/mcp"
                }
              />
            </label>
            <div className="settings-form-note">
              <FlaskConical size={16} />
              <p>
                所有配置保持未验证状态。启用开关只保存偏好，不会运行 stdio
                命令或调用 HTTP 服务。
              </p>
            </div>
            <div className="settings-modal-footer">
              <div>
                {state.connectors.some(
                  (item) => item.id === connectorDraft.id,
                ) && (
                  <button
                    className="settings-text-button settings-delete"
                    type="button"
                    onClick={() => {
                      onChange({
                        connectors: state.connectors.filter(
                          (item) => item.id !== connectorDraft.id,
                        ),
                      });
                      setConnectorDraft(null);
                      tell("连接器配置已删除。");
                    }}
                  >
                    <Trash2 size={14} />
                    删除配置
                  </button>
                )}
              </div>
              <div>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => setConnectorDraft(null)}
                >
                  取消
                </button>
                <button className="primary" type="submit">
                  保存配置
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
