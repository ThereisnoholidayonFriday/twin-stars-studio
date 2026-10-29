import { useEffect, useState } from "react";
import type { DesktopUpdateState } from "../desktopUpdates";
import { X } from "lucide-react";

export default function UpdateNotice() {
  const [state, setState] = useState<DesktopUpdateState | null>(null),
    [dismissed, setDismissed] = useState("");
  useEffect(() => window.studioDesktop?.updates.onState(setState), []);
  if (
    !state ||
    !["available", "downloaded"].includes(state.status) ||
    dismissed === `${state.availableVersion}:${state.status}`
  )
    return null;
  return (
    <aside className="desktop-update-notice" role="status">
      <div>
        <strong>
          {state.status === "downloaded"
            ? "更新已下载"
            : `新版本 ${state.availableVersion}`}
        </strong>
        <span>
          {state.status === "downloaded"
            ? "可保存项目后重启安装"
            : "有新的功能和改进可用"}
        </span>
      </div>
      <button
        onClick={() => window.dispatchEvent(new Event("studio:open-updates"))}
      >
        查看更新
      </button>
      <button
        aria-label="稍后处理更新"
        onClick={() =>
          setDismissed(`${state.availableVersion}:${state.status}`)
        }
      >
        <X size={14} />
      </button>
    </aside>
  );
}
