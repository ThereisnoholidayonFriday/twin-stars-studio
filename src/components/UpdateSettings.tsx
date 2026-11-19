import { useEffect, useState } from "react";
import { Download, RefreshCw, ExternalLink } from "lucide-react";
import { version } from "../../package.json";
import {
  updateMessage,
  RELEASES_URL,
  type DesktopUpdateState,
} from "../desktopUpdates";
import { backupWorkspaceBeforeUpdate } from "../storage";

export default function UpdateSettings({
  onNotify,
}: {
  onNotify: (message: string) => void;
}) {
  const bridge = window.studioDesktop?.updates;
  const [state, setState] = useState<DesktopUpdateState>({
    status: "unsupported",
    version,
    autoCheck: true,
    progress: 0,
    availableVersion: "",
    releaseNotes: "",
    lastChecked: "",
    error: "",
  });
  const [installing, setInstalling] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let active = true, received = false;
    const stop = bridge.onState(value => { received = true; if (active) setState(value); });
    void bridge.getState().then((value) => {
      if (active && !received) setState(value);
    }).catch(() => {
      if (active && !received) onNotify("暂时无法读取更新状态，请稍后重试。");
    });
    return () => {
      active = false;
      stop();
    };
  }, [bridge, onNotify]);
  const install = async () => {
    if (!bridge || installing) return;
    setInstalling(true);
    try {
      await backupWorkspaceBeforeUpdate();
      if (!await bridge.install()) throw new Error("install-not-ready");
    } catch {
      onNotify("更新前备份未完成，请稍后重试。应用尚未重启。");
      setInstalling(false);
    }
  };
  return (
    <>
      <div className="settings-version-card">
        <span className="settings-version-mark">✦</span>
        <div>
          <span className="settings-eyebrow">TWIN STARS STUDIO</span>
          <h2>版本与更新</h2>
          <p>
            当前版本 <strong>{state.version}</strong>
          </p>
        </div>
        <button
          className="secondary settings-action"
          disabled={
            !bridge ||
            ["checking", "downloading", "downloaded"].includes(state.status)
          }
          onClick={() => void bridge?.check()}
        >
          <RefreshCw size={15} />
          检查更新
        </button>
      </div>
      <div className="settings-panel settings-update-settings">
        <div className="settings-setting-row">
          <div>
            <h3>自动检查更新</h3>
            <p>启动时和使用期间检查新版，安装前由你确认。</p>
          </div>
          <button
            className={`settings-toggle ${state.autoCheck ? "is-on" : ""}`}
            role="switch"
            aria-checked={state.autoCheck}
            aria-label="自动检查更新"
            disabled={!bridge}
            onClick={() =>
              void bridge?.preferences({ autoCheck: !state.autoCheck })
            }
          >
            <span />
          </button>
        </div>
        <div className="settings-setting-row">
          <div>
            <h3>{updateMessage(state)}</h3>
            {state.lastChecked && (
              <p>上次检查 {new Date(state.lastChecked).toLocaleString()}</p>
            )}
          </div>
          <a
            className="secondary settings-action"
            href={RELEASES_URL}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={14} />
            版本页面
          </a>
        </div>
        {state.status === "downloading" && (
          <div
            className="settings-progress"
            role="progressbar"
            aria-label="更新下载进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={state.progress}
          >
            <span style={{ width: `${state.progress}%` }} />
          </div>
        )}
        {(state.status === "available" || (state.status === "error" && state.availableVersion)) && (
          <div className="settings-update-actions">
            <button
              className="primary settings-action"
              onClick={() => void bridge?.download()}
            >
              <Download size={15} />
              下载 {state.availableVersion}
            </button>
          </div>
        )}
        {state.status === "downloaded" && (
          <div className="settings-update-actions">
            <p>重启前会保存并备份当前项目。</p>
            <button
              className="primary settings-action"
              disabled={installing}
              onClick={() => void install()}
            >
              {installing ? "正在备份…" : "重启并安装更新"}
            </button>
          </div>
        )}
        {!!state.releaseNotes && (
          <details className="settings-release-notes">
            <summary>更新内容 · {state.availableVersion}</summary>
            <p>{state.releaseNotes}</p>
          </details>
        )}
      </div>
    </>
  );
}

