import { useEffect, useState } from "react";
import { api, uploads } from "./api";
import type {
  Workspace,
  Project,
  LibraryType,
  LibraryItem,
  Model,
  Settings,
  UpdateState,
} from "./types";
import type { Dispatch } from "./Workspace";
const titles = {
  assets: "资产库",
  brands: "品牌库",
  prompts: "提示词库",
  skills: "文档型 Skill",
};
export function Libraries({
  type,
  workspace,
  project,
  act,
}: {
  type: LibraryType;
  workspace?: Workspace;
  project?: Project;
  act: Dispatch;
}) {
  const [editing, setEditing] = useState<Partial<LibraryItem>>({});
  const [search, setSearch] = useState("");
  const [files, setFiles] = useState<{ name: string; data: string }[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [saved, setSaved] = useState("");
  useEffect(() => {
    setEditing({});
    setFiles([]);
    setSelected([]);
    setSaved("");
  }, [type]);
  const versions = (workspace?.libraries || []).filter(
    (i) => i.type === type && !i.archived,
  );
  const latest = versions.filter(
    (i) => !versions.some((v) => v.id === i.id && v.version > i.version),
  );
  return (
    <div className="management">
      <header>
        <span className="eyebrow">可复用资料</span>
        <h1>{titles[type]}</h1>
        <p>
          {type === "skills"
            ? "选用的技能正文和配套文件会参与分析与策划。附带脚本不会执行。"
            : "资料按版本引用到项目，库中的后续修改不会覆盖项目当前依据。"}
        </p>
      </header>
      <div className="library-layout">
        <section>
          <input
            placeholder="搜索名称、分类或标签"
            aria-label="搜索库资料"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            onClick={() => {
              setEditing({});
              setFiles([]);
              setSelected([]);
            }}
          >
            新建资料
          </button>
          {latest
            .filter((i) => (i.name + i.tags + i.category).includes(search))
            .map((i) => (
              <button
                className="library-card"
                key={i.id}
                onClick={() => {
                  setEditing(i);
                  setFiles([]);
                }}
              >
                <strong>{i.name}</strong>
                <small>
                  {i.category || "未分类"} · v{i.version} · {i.files.length}{" "}
                  个文件
                </small>
                <p>{i.tags || i.text.slice(0, 100)}</p>
              </button>
            ))}
        </section>
        <section className="editor-panel">
          <h2>{editing.id ? "编辑资料" : "新建资料"}</h2>
          {editing.id && (
            <label>
              历史版本
              <select
                value={editing.version}
                onChange={(e) =>
                  setEditing(
                    versions.find(
                      (i) =>
                        i.id === editing.id &&
                        i.version === Number(e.target.value),
                    ) || {},
                  )
                }
              >
                {versions
                  .filter((i) => i.id === editing.id)
                  .map((i) => (
                    <option key={i.version} value={i.version}>
                      v{i.version}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            名称
            <input
              value={editing.name || ""}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <div className="two-fields">
            <label>
              分类
              <input
                value={editing.category || ""}
                onChange={(e) =>
                  setEditing({ ...editing, category: e.target.value })
                }
              />
            </label>
            <label>
              标签
              <input
                value={editing.tags || ""}
                onChange={(e) =>
                  setEditing({ ...editing, tags: e.target.value })
                }
              />
            </label>
          </div>
          <label>
            正文 / 规则
            <textarea
              rows={12}
              value={editing.text || ""}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
            />
          </label>
          <label>
            配套文件
            <input
              type="file"
              multiple
              onChange={async (e) => {
                if (e.target.files) setFiles(await uploads(e.target.files));
              }}
            />
          </label>
          <p className="muted">
            {[
              ...(editing.files || []).map((f) => f.label || f.name),
              ...files.map((f) => f.name),
            ].join("、")}
          </p>
          {project && (
            <details>
              <summary>从当前项目保存资料</summary>
              {project.files
                .filter((f) =>
                  ["working", "original", "output"].includes(f.kind),
                )
                .map((f) => (
                  <label className="check-row" key={f.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(f.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, f.id]
                            : selected.filter((id) => id !== f.id),
                        )
                      }
                    />
                    {f.label || f.name}
                  </label>
                ))}
            </details>
          )}
          <div className="actions">
            <button
              className="primary"
              disabled={!editing.name}
              onClick={async () => {
                try {
                  const result = await act("library.save", {
                    ...editing,
                    type,
                    uploads: files,
                    projectId: selected.length ? project?.id : undefined,
                    fileIds: selected.length ? selected : undefined,
                  });
                  setEditing(result as LibraryItem);
                  setFiles([]);
                  setSaved("已保存新版本");
                } catch {}
              }}
            >
              保存版本
            </button>
            {editing.id && (
              <>
                <button
                  disabled={!project || project.busy}
                  onClick={() =>
                    void act("library.apply", {
                      id: editing.id,
                      version: editing.version,
                    })
                      .then(() => setSaved("已引用到 " + project?.name))
                      .catch(() => {})
                  }
                >
                  引用到当前项目
                </button>
                <button
                  onClick={() =>
                    void act("library.remove", { id: editing.id })
                      .then(() => setEditing({}))
                      .catch(() => {})
                  }
                >
                  归档
                </button>
              </>
            )}
          </div>
          {saved && <p role="status">{saved}</p>}
        </section>
      </div>
    </div>
  );
}
export function Preferences({
  workspace,
  act,
  refresh,
}: {
  workspace?: Workspace;
  act: Dispatch;
  refresh: () => Promise<void>;
}) {
  const [config, setConfig] = useState<Settings>({
    models: [],
    defaults: { analysis: "", vision: "", image: "" },
  });
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [calls, setCalls] = useState<unknown[]>([]);
  const [backups, setBackups] = useState<
    { id: string; createdAt: string; projects: number }[]
  >([]);
  const [backupNotice, setBackupNotice] = useState("");
  const settingsVersion = JSON.stringify(workspace?.settings);
  useEffect(() => {
    if (workspace) setConfig(structuredClone(workspace.settings));
  }, [settingsVersion]);
  const update = (id: string, values: Partial<Model>) =>
    setConfig({
      ...config,
      models: config.models.map((m) => (m.id === id ? { ...m, ...values } : m)),
    });
  const save = async () => {
    try {
      const saved = (await act("settings.save", config)) as unknown as Settings;
      setConfig(saved);
      for (const model of saved.models)
        if (keys[model.id])
          await api.credentials("save", {
            id: model.id,
            baseUrl: model.baseUrl,
            key: keys[model.id],
          });
      setKeys({});
      setNotice("模型配置与密钥已保存。现有任务可在资料面板明确采用新配置。");
      await refresh();
      return true;
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    }
  };
  return (
    <div className="management">
      <header>
        <span className="eyebrow">本机设置</span>
        <h1>模型、记录与恢复</h1>
        <p>
          分析、识图 / OCR
          和生图可以分别使用不同模型。密钥加密保存在本机，不进入项目包。
        </p>
      </header>
      <section className="settings-section">
        <h2>默认模型分工</h2>
        <div className="three-fields">
          {(["analysis", "vision", "image"] as const).map((role) => (
            <label key={role}>
              {
                {
                  analysis: "资料分析与方案",
                  vision: "视觉读取 / OCR / 复核",
                  image: "图片生成与修改",
                }[role]
              }
              <select
                value={config.defaults[role]}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    defaults: { ...config.defaults, [role]: e.target.value },
                  })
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
          onClick={() =>
            setConfig({
              ...config,
              models: [
                ...config.models,
                {
                  id: crypto.randomUUID(),
                  name: "新模型",
                  baseUrl: "",
                  modelId: "",
                  protocol: "openai",
                  capabilities: ["text"],
                  concurrency: 1,
                },
              ],
            })
          }
        >
          添加模型
        </button>
        {config.models.map((m) => (
          <div className="model-card" key={m.id}>
            <div className="two-fields">
              <label>
                名称
                <input
                  value={m.name}
                  onChange={(e) => update(m.id, { name: e.target.value })}
                />
              </label>
              <label>
                模型 ID
                <input
                  value={m.modelId}
                  onChange={(e) => update(m.id, { modelId: e.target.value })}
                />
              </label>
            </div>
            <label>
              API Base URL
              <input
                placeholder="https://api.example.com/v1"
                value={m.baseUrl}
                onChange={(e) => update(m.id, { baseUrl: e.target.value })}
              />
            </label>
            <div className="two-fields">
              <label>
                协议
                <select
                  value={m.protocol}
                  onChange={(e) =>
                    update(m.id, {
                      protocol: e.target.value as Model["protocol"],
                    })
                  }
                >
                  {["openai", "responses", "anthropic", "gemini"].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                API Key
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="留空保留已存密钥"
                  value={keys[m.id] || ""}
                  onChange={(e) => setKeys({ ...keys, [m.id]: e.target.value })}
                />
              </label>
            </div>
            <div className="actions">
              {[
                ["text", "文本"],
                ["vision", "识图"],
                ["image", "生图"],
                ["edit", "参考图修改"],
              ].map(([v, l]) => (
                <label className="check-row" key={v}>
                  <input
                    type="checkbox"
                    checked={m.capabilities.includes(v)}
                    onChange={(e) =>
                      update(m.id, {
                        capabilities: e.target.checked
                          ? [...m.capabilities, v]
                          : m.capabilities.filter((c) => c !== v),
                      })
                    }
                  />
                  {l}
                </label>
              ))}
            </div>
            <details>
              <summary>兼容接口配置</summary>
              {(
                [
                  "chatPath",
                  "modelsPath",
                  "imagePath",
                  "imageEditPath",
                  "imageAdapter",
                ] as const
              ).map((key) => (
                <label key={key}>
                  {key}
                  <input
                    value={m[key] || ""}
                    onChange={(e) => update(m.id, { [key]: e.target.value })}
                  />
                </label>
              ))}
              <label>
                最大输出 token
                <input
                  type="number"
                  value={m.maxOutputTokens || 8192}
                  onChange={(e) =>
                    update(m.id, { maxOutputTokens: Number(e.target.value) })
                  }
                />
              </label>
            </details>
            <div className="actions">
              {m.capabilities
                .filter((c) => ["text", "vision", "image", "edit"].includes(c))
                .map((capability) => (
                  <button
                    key={capability}
                    onClick={async () => {
                      if (!(await save())) return;
                      try {
                        const result = await act("settings.verify", {
                          modelId: m.id,
                          capability,
                        });
                        setNotice(
                          "实际能力测试（调用一次 API）：" +
                            JSON.stringify(result),
                        );
                      } catch {}
                    }}
                  >
                    验证
                    {
                      {
                        text: "文本",
                        vision: "识图",
                        image: "生图",
                        edit: "参考修改",
                      }[capability]
                    }
                    能力
                  </button>
                ))}
              <button
                onClick={async () => {
                  if (!(await save())) return;
                  try {
                    const r = await act("settings.test", { modelId: m.id });
                    setNotice("连接检查：" + JSON.stringify(r));
                  } catch {}
                }}
              >
                保存并检查连接
              </button>
              <button
                onClick={() =>
                  setConfig({
                    ...config,
                    models: config.models.filter((v) => v.id !== m.id),
                    defaults: Object.fromEntries(
                      Object.entries(config.defaults).map(([k, v]) => [
                        k,
                        v === m.id ? "" : v,
                      ]),
                    ) as Settings["defaults"],
                  })
                }
              >
                移除配置
              </button>
            </div>
          </div>
        ))}
        <button className="primary" onClick={() => void save()}>
          保存设置
        </button>
        {notice && (
          <p className="note" role="status">
            {notice}
          </p>
        )}
      </section>
      <section className="settings-section">
        <h2>备份与恢复</h2>
        <p>备份包含项目文件及版本，恢复时导入为新项目。现有项目不被覆盖。</p>
        <div className="actions">
          <button onClick={() => void act("workspace.backup").catch(() => {})}>
            备份工作空间
          </button>
          <button
            onClick={() =>
              void api
                .call<typeof backups>("workspace.backups")
                .then(setBackups)
                .catch((e) => setBackupNotice(e.message))
            }
          >
            查看本机备份
          </button>
          <label className="button">
            导入项目包
            <input
              type="file"
              accept=".zip"
              hidden
              onChange={async (e) => {
                if (e.target.files?.length) {
                  const [f] = await uploads(e.target.files);
                  void act("workspace.import", f).catch(() => {});
                }
              }}
            />
          </label>
        </div>
        {backups.map((backup) => (
          <div className="note" key={backup.id}>
            <p>
              {new Date(backup.createdAt).toLocaleString()} · {backup.projects}{" "}
              个项目
            </p>
            <button
              onClick={async () => {
                try {
                  const report = (await act("workspace.restore", {
                    backupId: backup.id,
                  })) as { projects: unknown[]; libraries: number };
                  setBackupNotice(
                    `已恢复 ${(report.projects as unknown[]).length} 个独立项目及 ${report.libraries} 项库资料。当前内容未覆盖；历史请求需先核对。`,
                  );
                } catch {}
              }}
            >
              恢复为独立项目及资料库
            </button>
          </div>
        ))}
        {backupNotice && <p role="status">{backupNotice}</p>}
        <LegacyImport act={act} />
      </section>
      <section className="settings-section">
        <h2>调用记录</h2>
        <button
          onClick={() =>
            void api
              .call<unknown[]>("calls.list")
              .then(setCalls)
              .catch((e) => setNotice(e.message))
          }
        >
          读取本机调用记录
        </button>
        <pre className="records">
          {calls.map((c) => JSON.stringify(c)).join("\n")}
        </pre>
      </section>
      <section className="settings-section">
        <h2>已归档项目</h2>
        {workspace?.projects
          .filter((p) => p.archived)
          .map((p) => (
            <button
              key={p.id}
              onClick={() =>
                void act("project.archive", { projectId: p.id }).catch(() => {})
              }
            >
              恢复 {p.name}
            </button>
          ))}
      </section>
    </div>
  );
}
function LegacyImport({ act }: { act: Dispatch }) {
  const [data, setData] = useState<unknown>();
  const [rows, setRows] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  return (
    <details>
      <summary>选择性导入旧工作空间</summary>
      <p>
        原工作空间保留。资料、图片、图需和对话复制到新项目；旧画布、Max
        和群聊仅保存为历史文件。
      </p>
      <button
        onClick={async () => {
          try {
            const { readLegacy } = await import("./legacy");
            const state = await readLegacy();
            setData(state);
            setRows(state.projects || []);
            setMessage(
              state.projects?.length
                ? "请选择需要导入的项目"
                : "本机未找到旧项目，可选择旧备份 JSON",
            );
          } catch (e) {
            setMessage((e as Error).message);
          }
        }}
      >
        读取本机旧工作空间
      </button>
      <input
        type="file"
        accept=".json"
        aria-label="旧工作空间备份"
        onChange={async (e) => {
          try {
            if (e.target.files?.[0]) {
              const state = JSON.parse(await e.target.files[0].text());
              setData(state);
              setRows(state.projects || state.state?.projects || []);
            }
          } catch (e) {
            setMessage((e as Error).message);
          }
        }}
      />
      {rows.map((p) => (
        <label className="check-row" key={p.id}>
          <input
            type="checkbox"
            checked={selected.includes(p.id)}
            onChange={(e) =>
              setSelected(
                e.target.checked
                  ? [...selected, p.id]
                  : selected.filter((id) => id !== p.id),
              )
            }
          />
          {p.name}
        </label>
      ))}
      <button
        disabled={!selected.length}
        onClick={() =>
          void act("workspace.legacy", { state: data, projectIds: selected })
            .then((r) => setMessage(JSON.stringify(r)))
            .catch(() => {})
        }
      >
        备份后导入选中项目及资料库
      </button>
      <p>{message}</p>
    </details>
  );
}
export function Updates() {
  const [state, setState] = useState<UpdateState>();
  const [dismiss, setDismiss] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .updates("state")
      .then(setState)
      .catch(() => {});
    return api.onUpdate(setState);
  }, []);
  const run = (action: string) =>
    api
      .updates(action)
      .then(setState)
      .catch((e) => setError(e.message));
  if (!state) return null;
  return (
    <>
      <button
        className="update-status"
        onClick={() => {
          setDismiss(false);
          void run("check");
        }}
      >
        版本 {state.version} · 检查更新
      </button>
      {!dismiss &&
        ["available", "downloading", "downloaded", "error"].includes(
          state.status,
        ) && (
          <div className="update-panel">
            <h3>版本更新 {state.availableVersion}</h3>
            <p className="prewrap">{state.releaseNotes || state.error}</p>
            {error && <p className="error">{error}</p>}
            <div className="actions">
              <button onClick={() => setDismiss(true)}>暂不更新</button>
              <button
                disabled={state.status === "downloading"}
                onClick={() =>
                  void run(
                    state.status === "downloaded" ? "install" : "download",
                  )
                }
              >
                {state.status === "downloaded"
                  ? "立即更新"
                  : state.status === "downloading"
                    ? `下载中 ${state.progress}%`
                    : "下载更新"}
              </button>
            </div>
            <small>安装前自动保存并备份，备份失败则停止安装。</small>
          </div>
        )}
    </>
  );
}
