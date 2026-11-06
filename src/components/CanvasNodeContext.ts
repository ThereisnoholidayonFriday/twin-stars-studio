import {
  createContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ContextType,
} from "react";
import type { CanvasNodeData, ModelConfig } from "../types";
export const NodeContext = createContext<{
  edit: (id: string) => void;
  run: (id: string) => void;
  toggleGroup: (id: string) => void;
  angle: (id: string) => void;
  branch: (id: string) => void;
  collectPrompt?: (id: string) => void;
  saveImage?: (id: string) => void;
  regenerate?: (id: string) => void;
  reference?: (id: string) => void;
  focus?: (id: string) => void;
  savingImages?: string[];
  configure?: (id: string) => void;
  patch?: (id: string, data: Partial<CanvasNodeData>) => void;
  importForNode?: (id: string, files: File[], role?: string) => void;
  chooseReferences?: (id: string, role?: string) => void;
  removeReference?: (id: string, referenceId: string) => void;
  translate?: (id: string, language: string) => void;
  detail?: () => void;
  models?: ModelConfig[];
  busy?: boolean;
  runStates?: Record<string, "running" | "success" | "error" | "stopped">;
}>({
  edit: () => {},
  run: () => {},
  toggleGroup: () => {},
  angle: () => {},
  branch: () => {},
});

type NodeActions = ContextType<typeof NodeContext>;
const actionNames = [
  "edit",
  "run",
  "toggleGroup",
  "angle",
  "branch",
  "saveImage",
  "collectPrompt",
  "regenerate",
  "reference",
  "focus",
  "configure",
  "patch",
  "importForNode",
  "chooseReferences",
  "removeReference",
  "translate",
  "detail",
] as const;

/** Stable dispatchers call the latest committed handler without broadcasting
 * every drag or composer keystroke to every card through React context. */
export function useNodeActions(actions: NodeActions): NodeActions {
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const dispatchers = useMemo(
    () =>
      Object.fromEntries(
        actionNames.map((name) => [
          name,
          (...args: unknown[]) => {
            const handler = latest.current[name] as
              ((...values: unknown[]) => unknown) | undefined;
            return handler?.(...args);
          },
        ]),
      ),
    [],
  );
  const { models, busy, runStates, savingImages } = actions;
  return useMemo(
    () =>
      ({
        ...dispatchers,
        models,
        busy,
        runStates,
        savingImages,
      }) as NodeActions,
    [dispatchers, models, busy, runStates, savingImages],
  );
}
