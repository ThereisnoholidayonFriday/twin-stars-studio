import { Suspense, useMemo, type ReactNode } from "react";
import { ProjectSessionContext, useSessionBusy } from "../projectActivity";

/** Keep only active work alive during navigation; idle hidden views are released. */
export default function ProjectSession({
  sessionKey,
  visible,
  children,
}: {
  sessionKey: string;
  visible: boolean;
  children: ReactNode;
}) {
  const busy = useSessionBusy(sessionKey);
  const context = useMemo(
    () => ({ key: sessionKey, visible }),
    [sessionKey, visible],
  );
  if (!visible && !busy) return null;
  return (
    <ProjectSessionContext.Provider value={context}>
      <div
        data-project-session={sessionKey}
        hidden={!visible}
        inert={!visible}
        style={visible ? { display: "contents" } : { display: "none" }}
      >
        <Suspense fallback={<div role="status">正在打开项目…</div>}>
          {children}
        </Suspense>
      </div>
    </ProjectSessionContext.Provider>
  );
}
