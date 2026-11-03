import { createContext } from "react";
import type { CanvasNodeData, ModelConfig } from "../types";
export const NodeContext = createContext<{
  edit: (id: string) => void;
  run: (id: string) => void;
  toggleGroup: (id: string) => void;
  angle: (id: string) => void;
  branch: (id: string) => void;
  saveImage?: (id: string) => void;
  regenerate?: (id: string) => void;
  savingImages?: string[];
  configure?: (id: string) => void;
  patch?: (id: string, data: Partial<CanvasNodeData>) => void;
  importForNode?: (id: string, files: File[]) => void;
  chooseReferences?: (id: string) => void;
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
