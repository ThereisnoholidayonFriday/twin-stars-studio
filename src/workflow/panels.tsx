import { ModelSettings } from "./ModelSettings";
import { SkillSettings } from "./SkillSettings";
import { RichLibraries } from "./libraries";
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
export function Libraries(props: {
  type: LibraryType;
  workspace?: Workspace;
  project?: Project;
  act: Dispatch;
}) {
  return props.type === "skills" ? (
    <SkillSettings {...props} />
  ) : (
    <RichLibraries {...props} />
  );
}
export function Preferences({
  workspace,
  act,
  refresh,
  page = "models",
}: {
  workspace?: Workspace;
  act: Dispatch;
  refresh: () => Promise<void>;
  page?: "models" | "project";
}) {
  const [notice, setNotice] = useState("");
  const [calls, setCalls] = useState<unknown[]>([]);
  const [backups, setBackups] = useState<
    { id: string; createdAt: string; projects: number }[]
  >([]);
  const [backupNotice, setBackupNotice] = useState("");
  return (
    <div className="settings-panels">
      <div hidden={page !== "models"}>
        <ModelSettings workspace={workspace} act={act} refresh={refresh} />
      </div>
      <section className="settings-section" hidden={page !== "project"}>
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
      <section className="settings-section" hidden={page !== "models"}>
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
export function Updates({ settings = false }: { settings?: boolean }) {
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
  const run = (action: string, input?: unknown) =>
    api
      .updates(action, input)
      .then(setState)
      .catch((e) => setError(e.message));
  if (!state) return null;
  return (
    <>
      {settings && (
        <section className="settings-section update-settings">
          <img
            src="/images/twin-stars-icon.png"
            alt="Twin Stars"
            width="56"
            height="56"
          />
          <h2>Twin Stars Studio</h2>
          <p>当前版本 {state.version}</p>
          <label className="check-row">
            <input
              type="checkbox"
              checked={state.autoCheck}
              disabled={state.status === "unsupported"}
              onChange={(e) =>
                void run("preferences", { autoCheck: e.target.checked })
              }
            />
            自动检查更新
          </label>
          <p className="muted">检查到新版本后，由你选择暂不更新或立即更新。</p>
          {state.status === "unsupported" && (
            <p>网页预览不安装更新，请在桌面软件中检查版本。</p>
          )}
          {state.status === "up-to-date" && (
            <p role="status">当前已是最新版本。</p>
          )}
          {state.status === "checking" && <p role="status">正在检查更新…</p>}
        </section>
      )}
      <button
        className={settings ? "primary" : "update-status"}
        disabled={
          state.status === "checking" ||
          (settings && state.status === "unsupported")
        }
        onClick={() => {
          setDismiss(false);
          void run("check");
        }}
      >
        {settings ? "检查更新" : `版本 ${state.version} · 检查更新`}
      </button>
      {!dismiss &&
        ["available", "downloading", "downloaded", "error"].includes(
          state.status,
        ) && (
          <div className={settings ? "settings-section" : "update-panel"}>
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
