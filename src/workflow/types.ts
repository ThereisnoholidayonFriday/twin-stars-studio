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
  width?: number;
  height?: number;
  group?: string;
  archived?: boolean;
  deleted?: boolean;
  superseded?: boolean;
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
  styleReason?: string;
  activeDirectionId?: string;
  directions?: {
    id: string;
    title: string;
    style: string;
    reason: string;
    slots: Slot[];
    sampleSlotId: string;
    sampleReason: string;
  }[];
  sampleSlotId: string;
  sampleReason: string;
  slots: Slot[];
};
export type Model = {
  id: string;
  groupId?: string;
  name: string;
  baseUrl: string;
  modelId: string;
  protocol: "openai" | "responses" | "anthropic" | "gemini";
  capabilities: string[];
  capabilityMetadata?: {
    modelId: string;
    baseUrl: string;
    input: string[];
    output: string[];
  };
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
  modelGroups?: { id: string; name: string }[];
  defaults: Record<"analysis" | "image", string> & {
    reading?: string;
    vision?: string;
    ocr?: string;
  };
};
export type PersonalProfile = { name: string; bio: string; avatar: string };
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
  baseJobId?: string;
  sessionId?: string;
  executionId?: string;
  snapshot: {
    slot: Slot;
    files: { id: string; version: string }[];
    planSignature: string;
    models?: { image?: Model };
  };
  basic?: { ok: boolean; width: number; height: number; issues: string[] };
  review?: { status: string; summary: string; issues: string[] };
};
export type Message = {
  referenceIds?: string[];
  imageIds?: string[];
  originalImageId?: string;
  imageOptions?: { ratio: string; resolution: string; width: number; height: number };
  prompt?: string;
  id: string;
  role: string;
  text: string;
  kind?: string;
  at: string;
};
export type SessionRow = {
  id: string;
  name: string;
  kind?: "canvas" | "chat";
  archived?: boolean;
  deleted?: boolean;
  pinnedAt?: string;
};
export type Project = {
  projectMode?: 'visual' | 'chat';
  chatPreferences?: { mode: 'text' | 'image'; ratio: string; resolution: string };
  id: string;
  name: string;
  kind?: "production" | "canvas" | "chat";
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
  sessions: (SessionRow & { messages: Message[] })[];
  activeSessionId: string;
  bindings: { id: string; version: number; name: string; type: string }[];
  busy: boolean;
  plan: Plan | null;
  planIssues: string[];
  planSignature: string;
  signatures: Record<string, string>;
  adopted: Record<string, string>;
  run: {
    execution?: { at: string; finishedAt?: string; sessionId?: string };
    request?: {
      stage: string;
      startedAt: string;
      finishedAt?: string;
      modelName: string;
      outputCharacters?: number;
      retryAt?: number;
    };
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
  projectMode?: 'visual' | 'chat';
  id: string;
  name: string;
  kind?: "production" | "canvas" | "chat";
  updatedAt: string;
  state: string;
  slots: number;
  archived: boolean;
  deleted?: boolean;
  pinnedAt?: string;
  activeSessionId?: string;
  sessions?: SessionRow[];
};
export type LibraryType = "assets" | "brands" | "prompts" | "skills";
export type LibraryItem = {
  metadata?: LibraryMetadata;
  deleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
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
export type BrandSummary = {
  baseVersion: number;
  layout: string;
  colors: string;
  warnings: string[];
  sources: { fileId: string; version: string; name: string }[];
  generatedAt: string;
};
export type LibraryMetadata = {
  folder?: string;
  favorite?: boolean;
  kind?: string;
  negativePrompt?: string;
  sourceTool?: string;
  sourceUrl?: string;
  sourceProjectName?: string;
  notes?: string;
  layout?: string;
  colors?: string;
  summary?: BrandSummary;
};
export type LibraryImpact = {
  beforeText?: string;
  projectId: string;
  revision: number;
  id: string;
  version: number;
  before: string[];
  after: string[];
  text: string;
  projectName: string;
};
export type Workspace = {
  projects: ProjectRow[];
  settings: Settings;
  libraries: LibraryItem[];
};
export type FileResult = {
  width?: number;
  height?: number;
  file: ProjectFile;
  content?: string;
  source?: string;
  readonly?: boolean;
  data?: string;
};
export type Action =
  | "canvas.invoke"
  | "profile.get"
  | "profile.save"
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
  | "project.status"
  | "project.pin"
  | "project.models"
  | "project.reuse"
  | "project.open"
  | "project.export"
  | "session.create"
  | "session.select"
  | "session.rename"
  | "session.pin"
  | "session.status"
  | "files.import"
  | "file.create"
  | "file.read"
  | "file.edit"
  | "file.restore"
  | "file.role"
  | "file.retry"
  | "task.submit"
  | "task.message"
  | "plan.selectDirection"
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
  | "settings.groups"
  | "settings.test"
  | "settings.probe"
  | "settings.verify"
  | "library.list"
  | "library.installSkill"
  | "library.save"
  | "library.remove"
  | "library.apply"
  | "library.read"
  | "library.duplicate"
  | "library.batchEdit"
  | "library.status"
  | "library.options"
  | "library.references"
  | "library.captureBrand"
  | "library.organize"
  | "library.import"
  | "library.export"
  | "library.previewApply"
  | "library.summarize"
  | "library.cancelSummary"
  | "file.metadata"
  | "files.export"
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
  copyText?: (text: string) => Promise<boolean>;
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
