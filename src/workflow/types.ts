export type Role =
  "product" | "requirements" | "reference" | "training" | "custom";
export type FileVersion = {
  id: string;
  hash: string;
  size: number;
  createdAt: string;
  reason?: string;
};
export type ProjectFile = {
  id: string;
  name: string;
  label?: string;
  kind: "original" | "extracted" | "working" | "output";
  role: Role;
  mime: string;
  sourceIds: string[];
  versions: FileVersion[];
  binding?: { id: string; version: number };
};
export type Slot = {
  id: string;
  title: string;
  purpose: string;
  sellingPoint: string;
  scene: string;
  subject: string;
  camera: string;
  composition: string;
  lighting: string;
  style: string;
  width: number;
  height: number;
  color: string;
  language: string;
  copy: string;
  protection: string;
  referenceIds: string[];
  sourceIds: string[];
  prompt: string;
  checks: string[];
};
export type Plan = {
  style: string;
  sampleSlotId: string;
  sampleReason: string;
  slots: Slot[];
};
export type Model = {
  id: string;
  name: string;
  baseUrl: string;
  modelId: string;
  protocol: "openai" | "responses" | "anthropic" | "gemini";
  capabilities: string[];
  concurrency: number;
  imageAdapter?: string;
  chatPath?: string;
  modelsPath?: string;
  imagePath?: string;
  imageEditPath?: string;
  maxOutputTokens?: number;
  connectionMode?: string;
};
export type Settings = {
  models: Model[];
  defaults: Record<"analysis" | "vision" | "image", string>;
};
export type Job = {
  id: string;
  slotId: string;
  fileId?: string;
  signature: string;
  status: string;
  error?: string;
  createdAt: string;
  providerTaskId?: string;
  callId: string;
  snapshot: {
    slot: Slot;
    files: { id: string; version: string }[];
    planSignature: string;
  };
  basic?: { ok: boolean; width: number; height: number; issues: string[] };
  review?: { status: string; summary: string; issues: string[] };
};
export type Message = {
  id: string;
  role: string;
  text: string;
  kind?: string;
  at: string;
};
export type Project = {
  id: string;
  name: string;
  revision: number;
  files: ProjectFile[];
  sources: {
    fileId: string;
    status: string;
    extractedId?: string;
    imageIds: string[];
    warnings?: string[];
    error?: string;
  }[];
  sessions: { id: string; name: string; messages: Message[] }[];
  activeSessionId: string;
  bindings: { id: string; version: number; name: string; type: string }[];
  busy: boolean;
  plan: Plan | null;
  planIssues: string[];
  planSignature: string;
  signatures: Record<string, string>;
  adopted: Record<string, string>;
  run: {
    state: string;
    label: string;
    goal: string;
    mode: string;
    gaps: string[];
    error?: string;
    total: number;
    affected?: string[];
    modelIds: Settings["defaults"];
    approvals: {
      id: string;
      kind: string;
      signature?: string;
      planSignature?: string;
      jobId?: string;
      at: string;
    }[];
    jobs: Job[];
    events: { at: string; label: string; state: string }[];
    deliveries?: { at: string; items: unknown[] }[];
    calls?: string[];
  };
};
export type ProjectRow = {
  id: string;
  name: string;
  updatedAt: string;
  state: string;
  slots: number;
  archived: boolean;
};
export type LibraryType = "assets" | "brands" | "prompts" | "skills";
export type LibraryItem = {
  id: string;
  type: LibraryType;
  name: string;
  tags: string;
  category: string;
  text: string;
  version: number;
  files: ProjectFile[];
  archived?: boolean;
};
export type Workspace = {
  projects: ProjectRow[];
  settings: Settings;
  libraries: LibraryItem[];
};
export type FileResult = {
  file: ProjectFile;
  content?: string;
  source?: string;
  readonly?: boolean;
  data?: string;
};
export type Action =
  | "workspace.list"
  | "workspace.backup"
  | "workspace.backups"
  | "workspace.restore"
  | "workspace.import"
  | "workspace.legacy"
  | "project.create"
  | "project.get"
  | "project.rename"
  | "project.archive"
  | "project.models"
  | "project.reuse"
  | "project.open"
  | "project.export"
  | "session.create"
  | "session.select"
  | "files.import"
  | "file.create"
  | "file.read"
  | "file.edit"
  | "file.restore"
  | "file.role"
  | "file.retry"
  | "task.submit"
  | "task.chat"
  | "task.document"
  | "task.revise"
  | "task.confirmPlan"
  | "task.confirmSample"
  | "task.pause"
  | "task.resume"
  | "task.cancel"
  | "task.retry"
  | "task.check"
  | "task.reconcile"
  | "task.resolve"
  | "image.decide"
  | "delivery.export"
  | "settings.save"
  | "settings.test"
  | "settings.verify"
  | "library.list"
  | "library.save"
  | "library.remove"
  | "library.apply"
  | "calls.list";
export type UpdateState = {
  status: string;
  version: string;
  availableVersion: string;
  releaseNotes: string;
  autoCheck: boolean;
  progress: number;
  error: string;
};
export type DesktopAPI = {
  call: <T = unknown>(
    action: Action,
    input?: Record<string, unknown>,
  ) => Promise<T>;
  credentials: (action: string, input?: unknown) => Promise<unknown>;
  updates: (action: string, input?: unknown) => Promise<UpdateState>;
  subscribe: (
    fn: (event: { projectId?: string; label?: string }) => void,
  ) => () => void;
  onUpdate: (fn: (state: UpdateState) => void) => () => void;
};
declare global {
  interface Window {
    workflow?: DesktopAPI;
  }
}
