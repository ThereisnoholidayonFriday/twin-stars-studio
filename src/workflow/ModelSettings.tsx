import { useEffect, useState } from "react";
import {
  Cpu,
  FolderPlus,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { api } from "./api";
import { SettingsDialog } from "./SettingsDialog";
import type { Dispatch } from "./Workspace";
import type { Model, Settings, Workspace } from "./types";
import "./settings-editors.css";
const labels: Record<string, string> = {
  text: "文本对话",
  vision: "图片理解",
  image: "图片生成",
  edit: "图片编辑",
  mask: "局部重绘",
};
const roles = {
  analysis: "资料分析与方案",
  vision: "视觉读取 / OCR / 复核",
  image: "图片生成与修改",
} as const;
const infer = (id: string) =>
  /nano[-_ ]?banana|gpt-image|dall-e|seedream|(?:^|\/)flux[.-]|gemini.*image/i.test(
    id,
  )
    ? ["image"]
    : ["text"];
export function ModelSettings({
  workspace,
  act,
  refresh,
}: {
  workspace?: Workspace;
  act: Dispatch;
  refresh: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editingGroups, setEditingGroups] = useState(false);
  const [draft, setDraft] = useState<Model>();
  const [notice, setNotice] = useState("");
  const [defaults, setDefaults] = useState<Settings["defaults"]>({
    analysis: "",
    vision: "",
    image: "",
  });
  const [saving, setSaving] = useState(false);
  const config = workspace?.settings || {
    models: [],
    defaults: { analysis: "", vision: "", image: "" },
  };
  const groups = config.modelGroups || [];
  const visibleModels = config.models.filter(
    (m) =>
      (!filter ||
        (filter === "ungrouped" ? !m.groupId : m.groupId === filter)) &&
      `${m.name} ${m.modelId} ${m.baseUrl}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  useEffect(() => {
    if (
      filter &&
      filter !== "ungrouped" &&
      !groups.some((g) => g.id === filter)
    )
      setFilter("");
  }, [filter, JSON.stringify(groups)]);
  const defaultsVersion = JSON.stringify(config.defaults);
  useEffect(() => setDefaults(config.defaults), [defaultsVersion]);
  const persist = async (model: Model, key: string, removeKey: boolean) => {
    const { groupId: _nextGroup, ...nextDetails } = model;
    const { groupId: _previousGroup, ...previousDetails } =
      config.models.find((m) => m.id === model.id) || {};
    if (
      !key &&
      !removeKey &&
      JSON.stringify(nextDetails) === JSON.stringify(previousDetails)
    ) {
      await act("settings.groups", {
        assignments: [{ id: model.id, groupId: model.groupId || "" }],
      });
      setNotice("模型分组已保存。");
      return;
    }
    if (key && !window.workflow)
      throw new Error(
        "网页预览可用密钥测试连接；请在桌面版保存新密钥，现有密钥不会改变。",
      );
    if (removeKey && !window.workflow)
      throw new Error("请在桌面版清除已保存的密钥。");
    const next = {
      ...config,
      models: [
        ...config.models.filter((m) => m.id !== model.id),
        { ...model, name: model.name.trim() || model.modelId },
      ],
    };
    // Save config first so rejected input never changes the encrypted credential store.
    const saved = (await act("settings.save", next)) as unknown as Settings;
    const savedModel = saved.models.find((item) => item.id === model.id);
    if (!savedModel) throw new Error("模型配置未保存，请重试。");
    if (key)
      await api.credentials("save", {
        id: model.id,
        baseUrl: savedModel.baseUrl,
        key,
      });
    else if (removeKey) await api.credentials("remove", model.id);
    await refresh();
    setNotice("模型配置已保存。现有任务继续使用已确认的模型版本。");
  };
  return (
    <div className="model-settings">
      <label className="model-search">
        <Search size={16} />
        <input
          aria-label="查找模型"
          placeholder="搜索名称、模型 ID 或服务商"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <nav className="model-filters" aria-label="模型分组筛选">
        {[
          ["", "全部"],
          ["ungrouped", "未分组"],
          ...groups.map((g) => [g.id, g.name]),
        ].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
        <button
          className="manage-model-groups"
          onClick={() => setEditingGroups(true)}
        >
          <FolderPlus size={14} />
          新建 / 管理分组
        </button>
      </nav>
      <div className="settings-list-heading">
        <h2>
          已配置模型 <small>{config.models.length}</small>
        </h2>
        <button
          className="primary"
          onClick={() =>
            setDraft({
              id: crypto.randomUUID(),
              name: "",
              modelId: "",
              baseUrl: "",
              protocol: "openai",
              connectionMode: "auto",
              capabilities: ["text"],
              concurrency: 1,
              groupId: groups.some((g) => g.id === filter) ? filter : "",
            })
          }
        >
          <Plus size={16} />
          添加模型
        </button>
      </div>
      <section className="settings-section model-list">
        {visibleModels.map((m) => (
          <article className="configured-model" key={m.id}>
            <span className="model-summary-icon">
              <Cpu size={21} />
            </span>
            <div>
              <strong>{m.name || m.modelId}</strong>
              <small>
                {m.protocol} / {m.modelId}
              </small>
              <p className="model-url">{m.baseUrl}</p>
              {m.groupId && (
                <small className="model-group-name">
                  {groups.find((g) => g.id === m.groupId)?.name}
                </small>
              )}
              <div className="model-capability-tags">
                {m.capabilities.map((c) => (
                  <i key={c}>{labels[c] || c}</i>
                ))}
              </div>
            </div>
            <button
              className="model-edit-button"
              aria-label={`编辑模型 ${m.name || m.modelId}`}
              onClick={() => setDraft(structuredClone(m))}
            >
              <Pencil size={17} />
            </button>
          </article>
        ))}
        {!config.models.length && (
          <p className="muted">添加你的模型，即可在工作台调用。</p>
        )}
        {!!config.models.length && !visibleModels.length && (
          <p className="muted">暂无匹配模型。可在编辑模型时选择所属分组。</p>
        )}
      </section>
      <details className="settings-section model-defaults">
        <summary>默认模型分工</summary>
        <div className="three-fields">
          {(Object.keys(roles) as (keyof typeof roles)[]).map((role) => (
            <label key={role}>
              {roles[role]}
              <select
                value={defaults[role]}
                onChange={(e) =>
                  setDefaults({ ...defaults, [role]: e.target.value })
                }
              >
                <option value="">请选择模型</option>
                {config.models
                  .filter((m) =>
                    m.capabilities.includes(
                      role === "analysis" ? "text" : role,
                    ),
                  )
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name || m.modelId}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        <button
          disabled={saving || JSON.stringify(defaults) === defaultsVersion}
          onClick={async () => {
            setSaving(true);
            try {
              await act("settings.save", { ...config, defaults });
              setNotice("默认模型已保存");
            } catch {
            } finally {
              setSaving(false);
            }
          }}
        >
          保存默认设置
        </button>
      </details>
      {notice && (
        <p role="status" className="note">
          {notice}
        </p>
      )}
      {draft && (
        <ModelEditor
          initial={draft}
          groups={groups}
          existing={config.models.some((m) => m.id === draft.id)}
          save={persist}
          close={() => setDraft(undefined)}
          act={act}
          remove={async () => {
            await act("settings.save", {
              ...config,
              models: config.models.filter((m) => m.id !== draft.id),
              defaults: Object.fromEntries(
                Object.entries(config.defaults).map(([k, v]) => [
                  k,
                  v === draft.id ? "" : v,
                ]),
              ),
            });
            setDraft(undefined);
          }}
        />
      )}
      {editingGroups && (
        <ModelGroupsEditor
          initial={groups}
          models={config.models}
          close={() => setEditingGroups(false)}
          save={async (modelGroups) => {
            await act("settings.groups", { modelGroups });
            setNotice("模型分组已保存。");
          }}
        />
      )}
    </div>
  );
}
function ModelGroupsEditor({
  initial,
  models,
  close,
  save,
}: {
  initial: NonNullable<Settings["modelGroups"]>;
  models: Model[];
  close: () => void;
  save: (groups: NonNullable<Settings["modelGroups"]>) => Promise<void>;
}) {
  const [groups, setGroups] = useState(() =>
    initial.length
      ? structuredClone(initial)
      : [{ id: crypto.randomUUID(), name: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = groups.map((g) => g.name.trim().toLowerCase());
  const duplicates = new Set(names).size !== names.length;
  return (
    <SettingsDialog
      title="模型分组"
      subtitle="按你的使用习惯整理模型。"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await save(groups.map((g) => ({ ...g, name: g.name.trim() })));
            close();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="settings-dialog-body" disabled={busy}>
          <div className="model-group-editor-list">
            {groups.map((group, index) => (
              <div className="model-group-editor-row" key={group.id}>
                <input
                  aria-label={`分组名称 ${index + 1}`}
                  autoFocus={index === 0}
                  required
                  maxLength={60}
                  value={group.name}
                  placeholder="输入分组名称"
                  onChange={(e) =>
                    setGroups(
                      groups.map((g) =>
                        g.id === group.id ? { ...g, name: e.target.value } : g,
                      ),
                    )
                  }
                />
                <small>
                  {models.filter((m) => m.groupId === group.id).length} 个模型
                </small>
                <button
                  type="button"
                  aria-label={`删除分组 ${group.name || index + 1}`}
                  onClick={() =>
                    setGroups(groups.filter((g) => g.id !== group.id))
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="model-group-add"
            disabled={groups.length >= 100}
            onClick={() =>
              setGroups([...groups, { id: crypto.randomUUID(), name: "" }])
            }
          >
            <Plus size={15} />
            新建分组
          </button>
          <p className="muted">删除分组后，组内模型会移到“未分组”。</p>
          {(error || duplicates) && (
            <p role="alert" className="error">
              {error || "分组名称不能重复"}
            </p>
          )}
        </fieldset>
        <footer className="settings-dialog-footer">
          <span />
          <button type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="primary"
            disabled={busy || duplicates || names.some((n) => !n)}
          >
            保存分组
          </button>
        </footer>
      </form>
    </SettingsDialog>
  );
}

function ModelEditor({
  initial,
  groups,
  existing,
  save,
  close,
  act,
  remove,
}: {
  initial: Model;
  groups: NonNullable<Settings["modelGroups"]>;
  existing: boolean;
  save: (model: Model, key: string, removeKey: boolean) => Promise<void>;
  close: () => void;
  act: Dispatch;
  remove: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial),
    [key, setKey] = useState(""),
    [removeKey, setRemoveKey] = useState(false),
    [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [available, setAvailable] = useState<{ id: string; name: string }[]>([]);
  const update = (values: Partial<Model>) =>
    setDraft((previous) => ({ ...previous, ...values }));
  const valid = !!draft.baseUrl.trim() && !!draft.modelId.trim();
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const probe = (kind: string) =>
    run(async () => {
      const r = await api.call<{
        ok: boolean;
        error?: string;
        models?: { id: string; name: string }[];
        modelAvailable?: boolean;
        elapsedMs: number;
      }>("settings.probe", { config: draft, token: key || undefined, kind });
      if (r.models) setAvailable(r.models);
      setNotice(
        r.ok
          ? kind === "models"
            ? `已获取 ${r.models?.length || 0} 个模型，可从下方选择。`
            : "连接成功，模型 ID 已确认。"
          : r.error || "连接未通过，请核对接口与模型 ID。",
      );
    });
  return (
    <SettingsDialog
      title={existing ? "编辑模型" : "添加模型"}
      subtitle="连接你的模型，随时在工作台调用。"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await save(draft, key, removeKey);
            close();
          });
        }}
      >
        <fieldset disabled={busy} className="settings-dialog-body">
          <div className="model-detected">
            <span>模型能力</span>
            <div className="model-capability-tags">
              {draft.capabilities.map((c) => (
                <i key={c}>{labels[c] || c}</i>
              ))}
            </div>
            <small>
              保留已有能力；新模型按标识初步识别，可在下方逐项验证。
            </small>
          </div>
          <label>
            接口地址 <small>Base URL</small>
            <input
              autoFocus
              value={draft.baseUrl}
              placeholder="https://api.example.com/v1"
              onChange={(e) => update({ baseUrl: e.target.value })}
              required
            />
          </label>
          <label>
            API Key
            <div className="model-key-field">
              <input
                type={showKey ? "text" : "password"}
                autoComplete="new-password"
                value={key}
                placeholder={
                  existing
                    ? "留空保留已存密钥"
                    : "粘贴密钥，本机免认证接口可留空"
                }
                onChange={(e) => {
                  setKey(e.target.value);
                  setRemoveKey(false);
                }}
              />
              <button
                type="button"
                aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                onClick={() => setShowKey(!showKey)}
              >
                {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          <div className="two-fields">
            <label>
              模型 ID
              <input
                required
                value={draft.modelId}
                placeholder="服务商提供的模型标识"
                onChange={(e) =>
                  update({
                    modelId: e.target.value,
                    capabilities:
                      e.target.value === initial.modelId
                        ? initial.capabilities
                        : infer(e.target.value),
                  })
                }
              />
            </label>
            <label>
              <span>
                昵称 <small>可选</small>
              </span>
              <input
                value={draft.name}
                placeholder="默认使用模型 ID"
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
          </div>
          <label>
            所属分组
            <select
              value={draft.groupId || ""}
              onChange={(e) => update({ groupId: e.target.value })}
            >
              <option value="">未分组</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <p className="model-security">
            <ShieldCheck size={15} />
            {window.workflow
              ? "密钥在本机加密保存。"
              : "网页预览可测试接口；新密钥需在桌面版加密保存。"}
          </p>
          <details className="model-options">
            <summary>
              <SlidersHorizontal size={17} />
              特殊接口路径
            </summary>
            <label>
              接口协议
              <select
                value={
                  draft.connectionMode === "auto" ? "auto" : draft.protocol
                }
                onChange={(e) =>
                  update(
                    e.target.value === "auto"
                      ? { connectionMode: "auto" }
                      : {
                          connectionMode: "manual",
                          protocol: e.target.value as Model["protocol"],
                        },
                  )
                }
              >
                {["auto", "openai", "responses", "anthropic", "gemini"].map(
                  (p) => (
                    <option key={p} value={p}>
                      {p === "auto" ? "自动识别" : p}
                    </option>
                  ),
                )}
              </select>
            </label>
            {(
              [
                ["chatPath", "对话路径"],
                ["modelsPath", "模型列表路径"],
                ["imagePath", "图片生成路径"],
                ["imageEditPath", "图片编辑路径"],
                ["imageAdapter", "图片接口适配"],
              ] as const
            ).map(([name, label]) => (
              <label key={name}>
                {label}
                <input
                  value={draft[name] || ""}
                  onChange={(e) => update({ [name]: e.target.value })}
                />
              </label>
            ))}
            <div className="two-fields">
              <label>
                最大输出 token
                <input
                  type="number"
                  min="1"
                  value={draft.maxOutputTokens || 8192}
                  onChange={(e) =>
                    update({ maxOutputTokens: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                并发数
                <input
                  type="number"
                  min="1"
                  max="8"
                  value={draft.concurrency}
                  onChange={(e) =>
                    update({ concurrency: Number(e.target.value) })
                  }
                />
              </label>
            </div>
          </details>
          <section className="model-connection">
            <div className="actions">
              <button
                type="button"
                disabled={!draft.baseUrl}
                onClick={() => void probe("models")}
              >
                获取可用模型
              </button>
              <button
                type="button"
                disabled={!valid}
                onClick={() => void probe("connection")}
              >
                测试连接
              </button>
            </div>
            <small>
              仅检查连接与模型列表，不生成图片或发送对话。也可手动填写模型 ID。
            </small>
            {available.length > 0 && (
              <label>
                可用模型
                <select
                  aria-label="可用模型"
                  value={draft.modelId}
                  onChange={(e) =>
                    update({
                      modelId: e.target.value,
                      capabilities: infer(e.target.value),
                    })
                  }
                >
                  <option value="">选择模型</option>
                  {available.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>
          <details className="model-options">
            <summary>
              逐项验证能力 <small>手动调用，可能计费</small>
            </summary>
            <p className="muted">
              验证会先保存当前配置，再发起一次测试调用。通过后自动保留该能力。
            </p>
            <div className="actions">
              {Object.entries(labels)
                .filter(([c]) => c !== "mask")
                .map(([cap, label]) => (
                  <button
                    key={cap}
                    type="button"
                    disabled={!valid}
                    onClick={() =>
                      void run(async () => {
                        await save(draft, key, removeKey);
                        setKey("");
                        setRemoveKey(false);
                        const result = (await act("settings.verify", {
                          modelId: draft.id,
                          capability: cap,
                        })) as { passed: boolean };
                        if (result.passed) {
                          const next = {
                            ...draft,
                            capabilities: [
                              ...new Set([...draft.capabilities, cap]),
                            ],
                          };
                          await save(next, "", false);
                          setDraft(next);
                        }
                        setNotice(
                          result.passed
                            ? `${label}验证通过`
                            : `${label}验证未通过，未新增能力`,
                        );
                      })
                    }
                  >
                    验证{label}
                  </button>
                ))}
            </div>
          </details>
          {notice && (
            <p className="note" role="status">
              {notice}
            </p>
          )}
        </fieldset>
        <footer className="settings-dialog-footer">
          <button
            type="button"
            className="clear-key"
            disabled={busy}
            onClick={() => {
              setKey("");
              setRemoveKey(true);
              setNotice("保存配置时清除密钥；取消不会更改已存密钥。");
            }}
          >
            清除密钥
          </button>
          {existing && (
            <button
              type="button"
              aria-label="移除模型配置"
              disabled={busy}
              onClick={() => void run(remove)}
            >
              <Trash2 size={17} />
            </button>
          )}
          <span />
          <button type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !valid}>
            {busy ? "处理中…" : "保存配置"}
          </button>
        </footer>
      </form>
    </SettingsDialog>
  );
}
