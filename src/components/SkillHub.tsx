import { useEffect, useState } from "react";
import type { ModelConfig, Project } from "../types";
import { studioCall } from "../studioServices";
import { resolveProjectMode } from "../projectMode";
import "./Skills.css";
export default function SkillHub({
  models,
  project,
  onProjectChange,
  onOpenProject,
}: {
  models: ModelConfig[];
  project?: Project;
  onProjectChange: (patch: Partial<Project>) => void;
  onOpenProject: () => void;
}) {
  const [skills, setSkills] = useState<any[]>([]),
    [settings, setSettings] = useState<any>({ webMode: "auto" });
  const [detail, setDetail] = useState<any>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<any>({
    endpoint: "",
    toolName: "",
    token: "",
    fields: {},
    defaults: {},
  });
  const [defaults, setDefaults] = useState("{}");
  const [resultPaths, setResultPaths] = useState("{}");
  const [pendingBinding, setPendingBinding] = useState<any>();
  const [versionInfo, setVersionInfo] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const desktopAvailable = !!window.studioDesktop?.services;
  const canUseProject =
    !!project && resolveProjectMode(project) === "workbench";
  const visibleSkills = skills.filter((skill) =>
    `${skill.name} ${skill.description}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  useEffect(() => {
    setPendingBinding(undefined);
  }, [project?.id]);
  async function install(format: "folder" | "zip" | "md") {
    await action(async () => {
      const installed = await studioCall("skills.import", { format });
      if (!installed) return;
      await refresh();
      setSearch("");
      setVersionInfo(
        `已安装「${installed.name}」。${installed.status === "missing" ? "引用文件不完整，请安装包含依赖文件的完整文件夹或 ZIP。" : "选择“用于当前项目”即可使用。"}`,
      );
    });
  }
  async function refresh() {
    setSkills(await studioCall("skills.list"));
    setPendingBinding(undefined);
  }
  useEffect(() => {
    if (!desktopAvailable) {
      setLoading(false);
      return;
    }
    void refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    void studioCall("settings.get")
      .then(setSettings)
      .catch((e) => setError(e.message));
    void studioCall("lovart.status")
      .then((lovart) => {
        if (lovart) {
          setConnection({ ...lovart, token: "" });
          setDefaults(JSON.stringify(lovart.defaults || {}, null, 2));
          setResultPaths(JSON.stringify(lovart.resultPaths || {}, null, 2));
        }
      })
      .catch((e) => setError(e.message));
  }, [desktopAvailable]);
  async function action(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const textModels = models.filter(
    (m) => m.category !== "image" && !m.capabilities.includes("image"),
  );
  return (
    <div className="skill-hub skill-hub-settings">
      <section className="skill-card skill-install">
        <h2>安装 Skill</h2>
        <p>导入你自己的技能，将写作规范、分析方法或设计流程用于项目。</p>
        <div className="skill-install-actions">
          <button
            className="button primary"
            disabled={busy || !desktopAvailable}
            onClick={() => install("folder")}
          >
            安装文件夹
          </button>
          <button
            className="button secondary"
            disabled={busy || !desktopAvailable}
            onClick={() => install("zip")}
          >
            安装 ZIP
          </button>
          <button
            className="button secondary"
            disabled={busy || !desktopAvailable}
            onClick={() => install("md")}
          >
            安装 SKILL.md
          </button>
        </div>
        <p className="skill-install-hint">
          文件夹或 ZIP 需包含
          SKILL.md。单文件适合纯文本技能；带参考文件的技能请安装完整文件夹。同名技能可再次安装新版本，项目保留已选择的版本。
        </p>
      </section>
      {!desktopAvailable && (
        <p className="skill-notice" role="status">
          请在 Windows 桌面版中安装和管理本机 Skill。
        </p>
      )}
      {versionInfo && (
        <p className="skill-notice" role="status">
          {versionInfo}
        </p>
      )}
      {error && (
        <p role="alert" className="skill-error">
          {error}
        </p>
      )}
      <section className="skill-card">
        <div className="skill-heading">
          <h2>
            已安装 <span className="skill-count">{skills.length}</span>
          </h2>
          <button
            className="button secondary"
            disabled={busy || loading || !desktopAvailable}
            onClick={() => action(refresh)}
          >
            刷新列表
          </button>
        </div>
        <label className="field skill-search">
          查找 Skill
          <input
            aria-label="搜索 Skill"
            placeholder="搜索名称或描述"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <p className="skill-project-context">
          {canUseProject
            ? `当前项目：${project.name}。选择技能后，在设计工作台发送任务即可使用。`
            : "先在设计工作台打开或新建项目，再回来选择要使用的 Skill。"}
          {
            <button className="settings-text-button" onClick={onOpenProject}>
              打开设计工作台
            </button>
          }
        </p>
        {loading && <p role="status">正在读取已安装的 Skill…</p>}
        {!loading && desktopAvailable && visibleSkills.length === 0 && (
          <p>
            {search
              ? "没有找到匹配的 Skill。"
              : "还没有安装 Skill，从上方选择文件进行安装。"}
          </p>
        )}
        {visibleSkills.map((skill) => (
          <article className="skill-entry" key={skill.id + skill.version}>
            <div>
              <b>{skill.name}</b>
              <span className="skill-badge">
                {skill.builtin ? "内置 · 程序流程" : "我的技能"}
              </span>
              <p>{skill.description}</p>
              <small>
                <span title={skill.version}>
                  {skill.builtin ? skill.version : skill.version.slice(0, 12)}
                </span>{" "}
                ·{" "}
                {skill.status === "ready"
                  ? "可运行"
                  : skill.status === "partial"
                    ? "部分支持"
                    : "缺少能力"}
                {!skill.enabled && " · 已停用"}
              </small>
              {skill.missing?.length > 0 && (
                <p>缺失引用：{skill.missing.join("、")}</p>
              )}
              {skill.scripts?.length > 0 && (
                <p>附带脚本不会自动执行：{skill.scripts.join("、")}</p>
              )}
            </div>
            <div className="skill-actions">
              <button
                className="button secondary"
                disabled={busy || !desktopAvailable}
                onClick={() =>
                  action(async () =>
                    setDetail(await studioCall("skills.content", skill)),
                  )
                }
              >
                查看
              </button>
              <button
                className="button secondary"
                disabled={busy || !desktopAvailable}
                onClick={() =>
                  action(async () => {
                    const info = await studioCall("skills.check", skill);
                    setVersionInfo(
                      info.updateAvailable
                        ? `已安装更新版本 ${info.latest}；进行中的项目继续使用 ${info.current}。`
                        : `当前是已安装的最新版本 ${info.current}。本地检查不会自动下载或迁移项目。`,
                    );
                  })
                }
              >
                检查本地版本
              </button>
              <button
                className="button primary"
                disabled={
                  busy ||
                  !canUseProject ||
                  !project ||
                  !skill.enabled ||
                  skill.status === "missing" ||
                  !!project.skillRunId ||
                  (project.skillBinding?.id === skill.id &&
                    project.skillBinding?.version === skill.version) ||
                  (skill.builtin && project.category !== "set")
                }
                onClick={() => setPendingBinding(skill)}
              >
                {project?.skillBinding?.id === skill.id &&
                project?.skillBinding?.version === skill.version
                  ? "当前项目已选用"
                  : "用于当前项目"}
              </button>
              {!skill.builtin && (
                <button
                  className="button secondary"
                  disabled={busy || !desktopAvailable}
                  onClick={() =>
                    action(async () => {
                      await studioCall("skills.enable", {
                        ...skill,
                        enabled: !skill.enabled,
                      });
                      await refresh();
                    })
                  }
                >
                  {skill.enabled ? "停用" : "启用"}
                </button>
              )}
            </div>
          </article>
        ))}
        {project?.skillRunId && (
          <p>
            当前项目已有固定版本的运行记录；新技能请用于新项目，避免覆盖正在执行的流程。
          </p>
        )}
        {!project?.skillRunId && project && project.category !== "set" && (
          <p>内置 Max 适用于套图项目；自定义 Skill 可用于当前项目。</p>
        )}
        {pendingBinding && (
          <div className="skill-confirm">
            <p>
              将「{pendingBinding.name}」设为「{project?.name}
              」的主技能，替换原技能绑定。已保存资料和图片保留。
            </p>
            <button
              className="button primary"
              disabled={busy || !canUseProject || !!project?.skillRunId}
              onClick={() => {
                onProjectChange({
                  skillBinding: {
                    id: pendingBinding.id,
                    version: pendingBinding.version,
                  },
                  maxWorkflow: undefined,
                });
                setVersionInfo(
                  `已为「${project?.name}」选择「${pendingBinding.name}」，前往设计工作台发送任务即可使用。`,
                );
                setPendingBinding(undefined);
              }}
            >
              确认选择
            </button>
            <button
              className="button secondary"
              onClick={() => setPendingBinding(undefined)}
            >
              取消
            </button>
          </div>
        )}
        {detail && (
          <details open>
            <summary>{detail.name} · 技能内容</summary>
            {detail.documents?.map((doc: any) => (
              <div key={doc.path}>
                <h3>{doc.path}</h3>
                <pre>{doc.content}</pre>
              </div>
            ))}
          </details>
        )}
      </section>
      <details className="skill-advanced">
        <summary>高级配置 · 资料、模型与 Lovart</summary>
        <section className="skill-card">
          <h2>资料与模型</h2>
          <div className="skill-grid">
            {(
              [
                ["analysisModelId", "主分析模型", textModels],
                [
                  "visionModelId",
                  "辅助视觉模型",
                  textModels.filter((m) => m.capabilities.includes("vision")),
                ],
                [
                  "imageModelId",
                  "生成模型 API",
                  models.filter(
                    (m) =>
                      m.category === "image" ||
                      m.capabilities.includes("image"),
                  ),
                ],
              ] as const
            ).map(([key, label, list]) => (
              <label className="field" key={key}>
                {label}
                <select
                  value={settings[key] || ""}
                  onChange={(e) =>
                    setSettings({ ...settings, [key]: e.target.value })
                  }
                >
                  <option value="">请选择</option>
                  {list.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name} · {m.modelId}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label className="field">
              普通对话联网
              <select
                value={settings.webMode}
                onChange={(e) =>
                  setSettings({ ...settings, webMode: e.target.value })
                }
              >
                <option value="auto">自动</option>
                <option value="on">开启</option>
                <option value="off">关闭</option>
              </select>
            </label>
          </div>
          <p>
            选文件夹时只在本机解析；发送问题后分批读取全部支持内容。辅助视觉结果会交给主模型，资料发送给这里选择的提供商。
          </p>
          <button
            className="button primary"
            disabled={busy || !desktopAvailable}
            onClick={() =>
              action(async () => {
                await studioCall("settings.save", settings);
              })
            }
          >
            保存统一配置
          </button>
        </section>
        <section className="skill-card">
          <h2>Lovart MCP 连接</h2>
          <p>
            连接你有权使用的 MCP 服务，读取真实工具定义。不会继承 Codex
            或其他应用的登录。
          </p>
          <div className="skill-grid">
            <label className="field">
              HTTPS MCP 地址
              <input
                value={connection.endpoint}
                onChange={(e) =>
                  setConnection({ ...connection, endpoint: e.target.value })
                }
                placeholder="https://…/mcp"
              />
            </label>
            <label className="field">
              访问令牌（加密保存）
              <input
                type="password"
                autoComplete="off"
                value={connection.token || ""}
                onChange={(e) =>
                  setConnection({ ...connection, token: e.target.value })
                }
              />
            </label>
          </div>
          <button
            className="button secondary"
            disabled={busy || !desktopAvailable}
            onClick={() =>
              action(async () => {
                const value = await studioCall("lovart.configure", {
                  ...connection,
                  defaults: JSON.parse(defaults),
                  resultPaths: JSON.parse(resultPaths),
                });
                setConnection({ ...value, token: "" });
              })
            }
          >
            连接并读取工具
          </button>
          {connection.tools && (
            <>
              <label className="field">
                生成工具
                <select
                  value={connection.toolName}
                  onChange={(e) =>
                    setConnection({ ...connection, toolName: e.target.value })
                  }
                >
                  <option value="">请选择真实工具</option>
                  {connection.tools.map((tool: any) => (
                    <option key={tool.name}>{tool.name}</option>
                  ))}
                </select>
              </label>
              <details>
                <summary>当前工具输入定义</summary>
                <pre>
                  {JSON.stringify(
                    connection.tools.find(
                      (t: any) => t.name === connection.toolName,
                    )?.inputSchema,
                    null,
                    2,
                  )}
                </pre>
              </details>
              <div className="skill-grid">
                {[
                  ["prompt", "提示词字段"],
                  ["image", "参考图字段"],
                  ["model", "模型字段"],
                  ["resolution", "分辨率字段"],
                  ["width", "宽度字段"],
                  ["height", "高度字段"],
                  ["project", "已有项目 ID 字段"],
                ].map(([key, label]) => (
                  <label className="field" key={key}>
                    {label}
                    <input
                      value={connection.fields?.[key] || ""}
                      onChange={(e) =>
                        setConnection({
                          ...connection,
                          fields: {
                            ...connection.fields,
                            [key]: e.target.value,
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <label className="field">
                其他工具参数 JSON
                <textarea
                  value={defaults}
                  onChange={(e) => setDefaults(e.target.value)}
                />
              </label>
              <div className="skill-grid">
                <label className="field">
                  任务查询工具
                  <select
                    value={connection.queryTool || ""}
                    onChange={(e) =>
                      setConnection({
                        ...connection,
                        queryTool: e.target.value,
                      })
                    }
                  >
                    <option value="">无查询工具</option>
                    {connection.tools
                      .filter(
                        (t: any) =>
                          t.annotations?.readOnlyHint ||
                          /get|query|status|查询/i.test(t.name),
                      )
                      .map((tool: any) => (
                        <option key={tool.name}>{tool.name}</option>
                      ))}
                  </select>
                </label>
                <label className="field">
                  查询任务 ID 字段
                  <input
                    value={connection.queryField || "task_id"}
                    onChange={(e) =>
                      setConnection({
                        ...connection,
                        queryField: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <label className="field">
                返回字段映射 JSON（同名字段可留空）
                <textarea
                  value={resultPaths}
                  onChange={(e) => setResultPaths(e.target.value)}
                  placeholder={
                    '{"image_url":"data.image.url","task_id":"data.task_id"}'
                  }
                />
              </label>
              <p>
                记录实际
                task_id、status、project_id、url、model、resolution；image_url
                指向可下载成图。嵌套字段用点分隔。返回未完成任务时只查询原任务。
              </p>
              <p>
                Max 的 Lovart 路径明确使用 Nano Banana 2.1 /
                2K。字段按真实工具定义配置。
              </p>
              <button
                className="button primary"
                disabled={busy || !desktopAvailable}
                onClick={() =>
                  action(async () => {
                    const value = await studioCall("lovart.configure", {
                      ...connection,
                      defaults: JSON.parse(defaults),
                      resultPaths: JSON.parse(resultPaths),
                    });
                    setConnection({ ...value, token: "" });
                  })
                }
              >
                验证并保存生成配置
              </button>
            </>
          )}
        </section>
      </details>
    </div>
  );
}
