import { useEffect, useRef, useState } from "react";
import { RELEASES_URL, type DesktopUpdateState } from "../desktopUpdates";
import { backupWorkspaceBeforeUpdate } from "../storage";
import "./UpdateNotice.css";

export default function UpdateNotice() {
  const bridge = window.studioDesktop?.updates;
  const [state, setState] = useState<DesktopUpdateState | null>(null);
  const [dismissed, setDismissed] = useState("");
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const consent = useRef(false);
  const running = useRef(false);
  useEffect(() => {
    if (!bridge) return;
    let active = true, received = false;
    const stop = bridge.onState(value => { received = true; if (active) setState(value); });
    void bridge.getState().then(value => {
      if (active && !received) setState(value);
    }).catch(() => {});
    return () => { active = false; consent.current = false; stop(); };
  }, [bridge]);
  const visible = !!state?.availableVersion && dismissed !== state.availableVersion &&
    ["available", "downloading", "downloaded", "error"].includes(state.status);
  useEffect(() => {
    if (visible && !dialog.current?.open) dialog.current?.showModal();
    else if (!visible) dialog.current?.close();
  }, [visible]);
  const postpone = () => {
    if (installing) return;
    consent.current = false;
    setDismissed(state?.availableVersion || "");
    setError("");
  };
  const update = async () => {
    if (!bridge || !state || running.current) return;
    running.current = true;
    consent.current = true;
    setBusy(true);
    setError("");
    try {
      const next = state.status === "downloaded" ? state : await bridge.download();
      if (!consent.current) return;
      if (next.status !== "downloaded") {
        setError(next.error || "下载尚未完成，请稍后重试。");
        return;
      }
      setInstalling(true);
      await backupWorkspaceBeforeUpdate();
      if (consent.current && !await bridge.install())
        throw new Error("install-not-ready");
    } catch {
      setError("更新未完成，应用尚未重启。请检查网络或项目保存状态后重试。");
    } finally {
      running.current = false;
      consent.current = false;
      setBusy(false);
      setInstalling(false);
    }
  };
  return (
    <dialog ref={dialog} className="desktop-update-dialog" aria-labelledby="desktop-update-title"
      onCancel={event => { event.preventDefault(); postpone(); }}>
      <span className="desktop-update-eyebrow">TWIN STARS STUDIO · 版本更新</span>
      <h2 id="desktop-update-title">新版本 {state?.availableVersion}</h2>
      <p className="desktop-update-version">当前版本 {state?.version}</p>
      <h3>本次更新内容</h3>
      <div className="desktop-update-notes" tabIndex={0}>
        {state?.releaseNotes || "请前往版本页面查看本次更新说明。"}
      </div>
      <a href={RELEASES_URL} target="_blank" rel="noreferrer">查看完整版本说明</a>
      <p className="desktop-update-hint">
        {installing ? "正在保存并备份项目，完成后重启安装…"
          : "立即更新将下载新版本，保存并备份当前项目后重启安装。可先完成正在进行的任务。"}
      </p>
      {state?.status === "downloading" && <div className="desktop-update-progress" aria-live="polite">
        <progress max={100} value={state.progress} aria-label="更新下载进度" />
        <span>正在下载 {state.progress}%</span>
      </div>}
      {(error || state?.status === "error") && <p className="desktop-update-error" role="alert">{error || state?.error}</p>}
      <div className="desktop-update-actions">
        <button className="secondary" disabled={installing} onClick={postpone}>暂不更新</button>
        <button className="primary" disabled={busy || state?.status === "downloading"} onClick={() => void update()}>
          {installing ? "正在备份…" : busy || state?.status === "downloading" ? "正在下载…" : "立即更新"}
        </button>
      </div>
    </dialog>
  );
}
