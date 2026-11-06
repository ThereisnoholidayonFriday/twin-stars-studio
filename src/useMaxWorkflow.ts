import { projectFolders } from "./projectResources";
import { projectMemberModels } from "./projectMembers";
import { isActiveItem } from "./lifecycle";
import { useProjectActivity } from "./projectActivity";
import { useEffect, useRef } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { StudioState } from "./types";
import {
  maxInputKey,
  maxSourceAssets,
  newMaxWorkflow,
  runMaxWorkflow,
} from "./maxWorkflow";
import { saveWorkspace } from "./storage";
import { recoverMaxWorkflow } from "./maxWorkflowRecovery";

/** Owned by the application, so navigation/minimizing does not stop the queue. */
export function useMaxWorkflow(
  state: StudioState | null,
  setState: Dispatch<SetStateAction<StudioState | null>>,
) {
  const latest = useRef(state);
  latest.current = state;
  const running = useRef<{ projectId: string; abort: AbortController } | null>(
    null,
  );
  const recovered = useRef(false);
  useProjectActivity(running.current?.projectId || "", !!running.current);
  useEffect(() => {
    if (!state || recovered.current) return;
    recovered.current = true;
    setState(
      (current) =>
        current && {
          ...current,
          projects: current.projects.map(recoverMaxWorkflow),
        },
    );
  }, [state, setState]);
  useEffect(() => () => running.current?.abort.abort(), []);
  useEffect(() => {
    const active = running.current;
    if (active && !state?.projects.some(p => p.id === active.projectId && isActiveItem(p))) active.abort.abort();
  }, [state]);
  useEffect(() => {
    if (!state || running.current) return;
    const project = state.projects.find((p) => p.id === state.activeProjectId);
    const flow = project?.maxWorkflow;
    if (
      !project ||
      project.skillBinding || project.category !== 'set' ||
      !isActiveItem(project) ||
      recoverMaxWorkflow(project) !== project ||
      !flow?.enabled ||
      flow.status !== "failed" ||
      flow.inputKey === maxInputKey(project) ||
      flow.jobs.some((j) => j.status === "reserved")
    )
      return;
    // Supplying missing material is enough to restart judgment; no "next step" prompt.
    setState(
      (current) =>
        current && {
          ...current,
          projects: current.projects.map((p) =>
            p.id === project.id && isActiveItem(p)
              ? {
                  ...p,
                  maxWorkflow: {
                    ...newMaxWorkflow(p),
                    spending: flow.spending,
                  },
                }
              : p,
          ),
        },
    );
  }, [state, setState]);
  useEffect(() => {
    if (!state || running.current) return;
    const timer = setTimeout(() => {
      const current = latest.current;
      if (!current || running.current) return;
      const project =
        current.projects.find(
          (p) =>
            isActiveItem(p) &&
            !p.skillBinding && !p.skillRunId && p.category === 'set' &&
            p.maxWorkflow?.enabled &&
            p.maxWorkflow.status === "running",
        ) ??
        current.projects.find(
          (p) =>
            isActiveItem(p) &&
            !p.skillBinding && !p.skillRunId && p.category === 'set' &&
            p.id === current.activeProjectId &&
            current.view === "workbench" &&
            p.mode !== "canvas" &&
            (!p.autoRunPaused || !!p.maxWorkflow) &&
            p.maxWorkflow?.enabled !== false &&
            !["paused", "failed", "complete"].includes(
              p.maxWorkflow?.status || "",
            ) &&
            (projectFolders(p).length ||
              maxSourceAssets(p).length ||
              p.documents.some((d) => d.status === "parsed")),
        );
      if (!project) return;
      const flow = project.maxWorkflow ?? newMaxWorkflow(project);
      if (
        !projectMemberModels(project, current.models).some(
          (m) => m.status !== "demo" && m.baseUrl && m.modelId,
        )
      )
        return;
      const abort = new AbortController();
      running.current = { projectId: project.id, abort };
      const getProject = () => {
        const p = latest.current?.projects.find((p) => p.id === project.id);
        if (!p || !isActiveItem(p)) throw new Error("项目已归档或移除。");
        return p;
      };
      const save = async (patch: Partial<typeof project>) => {
        const current = latest.current;
        if (!current) throw new Error("工作空间不可用。");
        const next = {
          ...current,
          projects: current.projects.map((p) =>
            p.id === project.id
              ? { ...p, ...patch, updatedAt: new Date().toISOString() }
              : p,
          ),
        };
        latest.current = next;
        setState(next);
        await saveWorkspace(next);
      };
      void (async () => {
        try {
          await save({
            maxWorkflow: {
              ...flow,
              inputKey: maxInputKey(project),
              status: "running",
            },
          });
          await runMaxWorkflow(
            {
              getProject,
              getModels: () =>
                projectMemberModels(getProject(), latest.current!.models),
              save,
            },
            abort.signal,
          );
        } catch (error) {
          const p = latest.current?.projects.find((p) => p.id === project.id);
          if (p?.maxWorkflow && isActiveItem(p) && !abort.signal.aborted)
            setState(
              (s) =>
                s && {
                  ...s,
                  projects: s.projects.map((p) =>
                    p.id === project.id && isActiveItem(p)
                      ? {
                          ...p,
                          maxWorkflow: {
                            ...p.maxWorkflow!,
                            status: "failed",
                            error:
                              error instanceof Error
                                ? error.message
                                : "保存进度失败",
                          },
                        }
                      : p,
                  ),
                },
            );
        } finally {
          running.current = null;
          setState((s) => (s ? { ...s } : s));
        }
      })();
    }, 1800);
    return () => clearTimeout(timer);
  }, [state, setState]);
}
