import ConnectorSession from './ConnectorSession';
import PersonalProfile from './PersonalProfile';
import BrowserAppearance from './BrowserAppearance';
import { browserRedesignEnabled } from '../browserAppearance';
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Bell,
  Bot,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  SunMoon,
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
import SkillHub from "./SkillHub";
import StorageMaintenance from './StorageMaintenance';
import OcrSettings from './OcrSettings';
import { ProjectSettings } from './ProjectCoordinator';
import { ModelTestResult } from "./ModelConnection";
import ModelSetupFields from "./ModelSetupFields";
import { capabilityLabels, CapabilityStatus } from "./ModelCapabilityChecks";
import { modelCapabilities, type ModelCapability } from "../modelCapabilities";
import { resolveModelProfile } from "../../server/modelProfile.mjs";
import {
  removeSavedModelKey,
  getModelKey,
  saveModelKey,
  hasLocalKeyStorage,
  getModelTest,
  rememberModelTest,
} from "../modelApi";

type Section =
  "models" | "project" | "skills" | "personas" | "connectors" | "remote" | "team" | "updates" | "profile" | "appearance";
const sections = [
  { id: "profile", label: "个人资料", icon: Users, caption: "" },
  { id: "models", label: "模型服务", icon: Cpu, caption: "连接你的创作引擎" },
  { id: "project", label: "项目", icon: Settings2, caption: "默认模型、项目记忆、学习与诊断" },
  { id: "skills", label: "Skill 管理", icon: Sparkles, caption: "安装自己的技能，为项目选择合适的工作方法" },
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
    caption: "连接服务、发现工具并确认调用",
  },
  {
    id: "remote",
    label: "微信连接设置",
    icon: MessageCircle,
    caption: "Hermes Agent 微信连接",
  },
  {
    id: "team",
    label: "工作空间",
    icon: ShieldCheck,
    caption: "管理本机工作空间",
  },
  {
    id: "updates",
    label: "版本与更新",
    icon: RefreshCw,
    caption: "持续进化的工作空间",
  },
] as const;
const browserSections = [sections[0], { id: 'appearance', label: '外观', icon: SunMoon, caption: 'ChatStars 浅色，无限画布深色。' } as const, ...sections.slice(1)];
const sectionColors: Record<Section, string> = { profile: '#8e8e93', appearance: '#5354d5', models: '#087af5', project: '#f39628', skills: '#af52de', personas: '#536ce4', connectors: '#7e7e86', remote: '#258b44', team: '#0089c9', updates: '#777b88' };
const colors = [
  "#667d70",
  "#9b7557",
  "#8b80ad",
  "#60849a",
  "#bd7882",
  "#a58b47",
];
const uid = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const blankModel = (): ModelConfig => ({
  id: uid("model"),
  name: "",
  provider: "自定义兼容接口",
  baseUrl: "",
  modelId: "",
  category: "reasoning",
  connectionMode: "auto",
  capabilities: ["text"],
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
  onClose,
  state,
  onChange,
  onNotify,
  updatesRequest,
  onUseModel,
  initialSection,
  project,
  onProjectChange,
  onOpenProject,
  onAllProjects,
  profileRequest,
}: SettingsProps) {
  const [section, setSection] = useState<Section>(initialSection || "models");
  useEffect(() => { if(profileRequest) setSection('profile'); }, [profileRequest]);
  useEffect(() => {
    if (updatesRequest) setSection("updates");
  }, [updatesRequest]);
  const [feedback, setFeedback] = useState("");
  const [modelSearch, setModelSearch] = useState("");
  const [capabilityFilter, setCapabilityFilter] = useState<ModelCapability | 'all'>('all');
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
    setModelDraft({
      ...model,
      capabilities: [...modelCapabilities(model)],
    });
  }
  const [teamName, setTeamName] = useState(state.teamName);
  const fileInput = useRef<HTMLInputElement>(null);
  const visibleSections = browserRedesignEnabled ? browserSections : sections;
  const activeSection = visibleSections.find((item) => item.id === section) || sections[1];
  const SectionIcon = activeSection.icon;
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
    const draft = resolveModelProfile({
      ...modelDraft,
      name: modelDraft.name.trim() || modelDraft.modelId.trim(),
      modelId: modelDraft.modelId.trim(),
      baseUrl: modelDraft.baseUrl.trim(),
      status: "unverified" as const,
    });
    if (!draft.name || !draft.modelId || !draft.baseUrl) {
      tell("请填写接口地址和模型 ID。");
      return;
    }
    if (!modelCapabilities(draft).length) { tell('请至少选择一项模型能力。'); return; }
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
    for (const path of [
      draft.modelsPath,
      draft.chatPath,
      draft.imagePath,
      draft.imageEditPath,
    ]) {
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
      enabled: false,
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
        {browserRedesignEnabled && onAllProjects && <button className="browser-settings-back" onClick={onAllProjects}><ChevronLeft size={18}/>工作空间</button>}
        <div className="settings-nav-title">
          <Settings2 size={19} />
          <span>{browserRedesignEnabled ? '设置' : '设置中心'}</span>
        </div>
        {browserRedesignEnabled && <button className="browser-settings-profile" onClick={() => moveSection('profile')}>
          <span className="browser-profile-avatar">{state.personalProfile?.avatar ? <img src={state.personalProfile.avatar} alt="个人头像"/> : (state.personalProfile?.name || '设计师').slice(0, 1)}</span>
          <span><strong>{state.personalProfile?.name || '设计师'}</strong><small>个人资料</small></span><ChevronRight size={15}/>
        </button>}

        <nav aria-label="设置导航">
          {visibleSections
            .map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`settings-nav-item ${section === id ? "is-active" : ""}`}
                data-section={id}
                aria-current={section === id ? 'page' : undefined}
                onClick={() => moveSection(id)}
              >
                {browserRedesignEnabled ? <span className="browser-settings-symbol" style={{ background: sectionColors[id] }}><Icon size={18}/></span> : <Icon size={17} />}
                <span>{label}</span>
                {(browserRedesignEnabled || section === id) && <ChevronRight size={14} />}
              </button>
            ))}
          {onAllProjects && <button className="settings-nav-item" onClick={onAllProjects}><BookOpen size={17}/><span>全部项目与归档</span><ChevronRight size={14}/></button>}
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
          {browserRedesignEnabled && onClose && <div className="browser-settings-done"><button onClick={onClose}>完成</button></div>}
          <header className="settings-page-heading">
            {browserRedesignEnabled && <span className="browser-settings-symbol browser-settings-hero" style={{ background: sectionColors[section] }}><SectionIcon size={31}/></span>}
            <div>

              <h1>{activeSection.label}</h1>
              {browserRedesignEnabled && <p>{activeSection.caption}</p>}

            </div>
            {!browserRedesignEnabled && <span className="settings-prototype-badge">
              <LockKeyhole size={13} />
              配置保存在本机
            </span>}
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

          {browserRedesignEnabled && section === 'appearance' && <BrowserAppearance/>}
          {section === "project" && (project ? <ProjectSettings project={project} models={state.models} onChange={onProjectChange}/> : <p>打开一个项目后，可在这里管理默认分工、记忆与学习。</p>)}
          {section === "skills" && <SkillHub models={state.models} project={project} onProjectChange={onProjectChange} onOpenProject={onOpenProject} />}
          {section === "models" && (
            <>
              <OcrSettings />
              <label className="api-model-search">
                查找模型
                <input
                  aria-label="搜索已配置模型"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder="搜索名称、模型 ID 或服务商"
                />
              </label>
              <div className="settings-capability-filters" role="group" aria-label="按能力筛选模型">
                <button aria-pressed={capabilityFilter === 'all'} onClick={() => setCapabilityFilter('all')}>全部能力</button>
                {capabilityLabels.map(({ id, label }) => <button key={id} aria-pressed={capabilityFilter === id} onClick={() => setCapabilityFilter(id)}>{label}</button>)}
              </div>
              {(() => {
                const models = state.models.filter(
                  (model) =>
                    (capabilityFilter === 'all' || modelCapabilities(model).includes(capabilityFilter)) &&
                    `${model.name} ${model.modelId} ${model.provider}`
                      .toLowerCase()
                      .includes(modelSearch.toLowerCase()),
                );
                const title = "已配置模型";
                return (
                  <section
                    className="settings-model-group"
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
                          同一模型可拥有多项能力，按当前任务调用。
                        </p>
                      </div>
                      <button
                        className="primary settings-action"
                        onClick={() => setModelDraft(blankModel())}
                      >
                        <Plus size={15} />
                        添加模型
                      </button>
                    </div>
                    <div className="settings-model-list">
                      {models.map((model, index) => (
                        <article className="settings-model-card" key={model.id}>
                          <div className="settings-model-top">
                            <div
                              className={`settings-model-symbol settings-symbol-${index % 4}`}
                            >
                              <Cpu size={23} />
                            </div>
                            <div className="settings-model-title">
                              <h3>
                                {model.name}
                                <span className="settings-state-badge">
                                  {testFor(model)
                                    ? testFor(model)!.ok
                                      ? "连接成功"
                                      : "连接失败"
                                    : model.status === "demo"
                                      ? "演示配置"
                                      : "未测试连接"}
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
                              {modelCapabilities(model).map((capability) => (
                                <span
                                  className="settings-chip"
                                  key={capability}
                                >
                                  {capabilityLabels.find(
                                    (item) => item.id === capability,
                                  )?.label ?? capability}
                                  <CapabilityStatus model={model} capability={capability} />
                                </span>
                              ))}
                            </div>
                            {onUseModel && (
                              <button
                                className="settings-text-button"
                                disabled={
                                  model.status === "demo" ||
                                  !model.baseUrl ||
                                  !model.modelId
                                }
                                onClick={() => onUseModel(model.id)}
                              >
                                <ArrowRight size={14} />
                                加入项目
                              </button>
                            )}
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
                        {modelSearch ? "没有匹配的模型" : `尚未配置${title}`}
                      </div>
                    )}
                  </section>
                );
              })()}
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
                  角色，不代表真人。聊天身份不构成独立审核；项目审核使用独立上下文，仍需核对真实交付质量。
                </p>
              </div>
            </>
          )}

          {section === "connectors" && (
            <>
              <div className="settings-section-heading">
                <div>
                  <h2>工具连接器</h2>
                  <p>手动连接 MCP / HTTP API，发现工具后核对参数并执行。模型服务请在“模型服务”中设置。</p>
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
                          ? "填写可验证的官方或自有 MCP 服务地址"
                          : connector.name.toLowerCase().includes("liblib")
                            ? "API 适配入口 · 此处不代表官方 MCP"
                            : connector.name.includes("钉")
                              ? "组织授权后接入官方 MCP / API"
                              : connector.name.includes("微信") ||
                                  connector.name
                                    .toLowerCase()
                                    .includes("wechat")
                                ? "消息通道请前往微信连接设置，按项目授权本机任务"
                                : connector.endpoint ||
                                  "添加 HTTP 地址或 stdio 命令配置"}
                      </p>
                      {connector.type !== "Channel" ? <ConnectorSession connector={connector} /> : <button onClick={() => setSection("remote")}>前往微信连接设置</button>}
                    </div>
                    <div className="settings-connector-controls">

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
                    连接器支持固定地址的 GET / POST JSON。保存配置后手动连接；每次工具执行都需要确认。令牌仅在本次连接期间保存在内存。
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
                  <p>工作空间名称用于本机的项目归属展示。</p>
                </div>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!teamName.trim()) return;
                    onChange({ teamName: teamName.trim() });
                    tell("工作空间名称已保存到本机。");
                  }}
                >
                  <input
                    aria-label="工作空间名称"
                    value={teamName}
                    onChange={(event) => setTeamName(event.target.value)}
                    required
                  />
                  <button className="secondary" type="submit">
                    保存
                  </button>
                </form>
              </div>
              <StorageMaintenance />
            </>
          )}

          {section === "profile" && <PersonalProfile state={state} onChange={onChange}/>}
          {section === "updates" && <UpdateSettings onNotify={onNotify} />}
        </div>
      </main>

      {modelDraft && (
        <Modal
          title={
            state.models.some((model) => model.id === modelDraft.id)
              ? "编辑模型服务"
              : "添加模型"
          }
          subtitle="连接你的模型，随时在工作台和画布调用。"
          onClose={() => setModelDraft(null)}
        >
          <form className="settings-form" onSubmit={saveModel}>
            <fieldset disabled={keyBusy} style={{ display: "contents" }}>
              <ModelSetupFields
                model={modelDraft}
                token={draftToken}
                localKeys={localKeys}
                onChange={(next) => setModelDraft(resolveModelProfile(next))}
                onToken={(value) => {
                  setModelDraft(current => current ? { ...current, capabilityVerification: undefined } : current);
                  setSessionKeys((previous) => ({
                    ...previous,
                    [modelDraft.id]: value,
                  }));
                }}
                onResult={(model, token, result) => {
                  rememberModelTest(model, token, result);
                  refreshModelTests((value) => value + 1);
                }}
              />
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
                      setModelDraft(current => current ? { ...current, capabilityVerification: undefined } : current);
                      onChange({ models: state.models.map(model => model.id === modelDraft.id ? { ...model, capabilityVerification: undefined } : model) });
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
          subtitle="保存后点击连接。请勿在地址或命令中填写密钥，访问令牌使用连接面板专用输入框。"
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
