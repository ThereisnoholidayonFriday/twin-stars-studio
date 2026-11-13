import type { Node, Edge } from "@xyflow/react";
import type { AssetFolderReference } from './assetFolderVersions';
import type { BrandRule } from './brandProvenance';
export type View =
  "home" | "workbench" | "canvas" | "settings" | "assets" | "brand" | "skills";
export type Grade = "S" | "A" | "B" | "C";
export type Stage =
  | "intake"
  | "research"
  | "directions"
  | "samples"
  | "production"
  | "review"
  | "complete";
export type Asset = {
  runImage?: { runId: string; attemptId: string; sha256: string };
  materialRole?: MaterialRole;
  folderSource?: FolderImportSource;
  sharedAssetId?: string;
  archivedAt?: string;
  deletedAt?: string;
  generatedByModelId?: string;
  generationSettings?: import("./workbenchImageSettings").WorkbenchImageSettings;
  referenceAssetIds?: string[];
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  version: number;
  status: "source" | "draft" | "pending" | "approved" | "failed";
  origin: "demo" | "import" | "canvas" | "workbench";
  parentId?: string;
  prompt?: string;
  layers?: EditorLayer[];
  createdAt: string;
};
export type SharedAsset = Asset & {
  tags?: string[];
  folderId?: string;
  categoryId?: string;
  sourceProjectId?: string;
  sourceProjectName?: string;
  sourceAssetId?: string;
};
export type EditorLayer = {
  id: string;
  type: "text" | "image" | "mask" | "blank";
  name: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  src?: string;
  fontSize?: number;
  fill?: string;
  rotation?: number;
  visible: boolean;
  points?: number[];
  strokeWidth?: number;
};
export type AngleSettings = {
  mode: "subject" | "camera";
  rotation: number;
  tilt: number;
  zoom: number;
  framing?: 'close' | 'medium' | 'wide' | 'original';
  lockPose?: boolean;
  backReference?: { url: string; name: string };
};
export type Task = {
  inputAssetId?: string;
  directionId?: string;
  designSetId?: string;
  id: string;
  name: string;
  status:
    "queued" | "running" | "paused" | "completed" | "failed" | "cancelled";
  progress: number;
  attempts: number;
  assetId?: string;
  error?: string;
};
export type Message = {
  documentIds?: string[];
  inlineParts?: import('./inlineContent').InlinePart[];
  sourceRecords?: import("./projectResources").ResourceSource[];
  callDetails?: string;
  requestPrompt?: string;
  deletedAt?: string;
  errorDetail?: string;
  action?: "chat" | "image";
  assetIds?: string[];
  delivery?: "pending" | "complete" | "failed";
  latencyMs?: number;
  modelId?: string;
  id: string;
  role: string;
  text: string;
  time: string;
  attachments?: string[];
};
export type Requirement = {
  purpose?: string;
  id: string;
  title: string;
  copy: string;
  description: string;
  size: string;
  confirmed: boolean;
  resolution?: string;
  language?: string;
};
export type DocumentAsset = {
  materialRole?: MaterialRole;
  folderSource?: FolderImportSource;
  storageKey?: string;
  relativePath?: string;
  id: string;
  name: string;
  type: string;
  size: number;
  content?: string;
  status: "attached" | "parsed" | "demo";
};
export type MaterialRole = 'product' | 'requirements' | 'training' | 'reference' | 'custom';
export type FolderImportSource = {
  folderId: string;
  folderName: string;
  path: string;
  version: string;
  imageIndex?: number;
  importedAt: string;
};
export type CanvasPromptRecord = {
  id: string;
  text: string;
  createdAt: string;
  source: "saved" | "executed";
  nodeId: string;
  operation?: string;
};
export type CanvasNodeData = {
  sourceDocumentId?: string;
  promptHistory?: CanvasPromptRecord[];
  sidebarSourceId?: string;
  generationPrompt?: string;
  label: string;
  kind: "image" | "prompt" | "generate" | "result" | "detail" | "group";
  assetId?: string;
  url?: string;
  prompt?: string;
  modelId?: string;
  sizeMode?: "auto" | "manual";
  width?: number;
  height?: number;
  resolution?: string;
  language?: string;
  locked?: boolean;
  status?: string;
  operation?: string;
  angle?: AngleSettings;
  params?: Record<string, unknown>;
  outputSizeMode?: "auto" | "original" | "ratio" | "custom";
  ratio?: string;
  count?: number;
  primaryReferenceId?: string;
  attachmentIds?: string[];
  [key: string]: unknown;
};
export type Project = {
  workflowDemo?: import('./projectFlowDemo').ProjectFlowDemoState;
  projectSchema?: 2;
  kind?: 'chat' | 'decision' | 'canvas';
  canvases?: ProjectCanvas[];
  activeCanvasId?: string;
  conversations?: ProjectConversation[];
  activeConversationId?: string;
  rootConversationState?: ProjectItemState & { name?: string };
  pinnedAt?: string;
  brandProfileId?: string;
  brandProfileVersion?: number;
  brandRuleRevisions?: Partial<Record<'layout' | 'colors', { text: string; updatedAt: string }>>;
  composerSession?: ComposerSession;
  canvasUndo?: { undo: { nodes: Node<CanvasNodeData>[]; edges: Edge[] }[]; redo: { nodes: Node<CanvasNodeData>[]; edges: Edge[] }[] };
  composerDraft?: import('./inlineContent').InlinePart[];
  canvasDraft?: { operation: import('./canvasOperations').OperationId; value: import('./components/CanvasComposer').CanvasComposerValue; referenceIds: string[] | null; attachmentIds: string[] };
  coordinator?: import('./projectCoordinator').CoordinatorConfig;
  skillBinding?: { id: string; version: string };
  skillRunId?: string;
  memory?: import("./projectMemory").ProjectMemory;
  workbenchImageSettings?: import("./workbenchImageSettings").WorkbenchImageSettings;
  autoRunPaused?: boolean;
  archivedAt?: string;
  deletedAt?: string;
  maxWorkflow?: import("./maxWorkflow").MaxWorkflow;
  linkedFolders?: import("./folderAgent").LinkedFolder[];
  linkedFolder?: import("./folderAgent").LinkedFolder;
  folderMemories?: Record<string, import("./folderAgent").FolderMemory>;
  canvasChat?: import("./canvasAssistant").CanvasChatMessage[];
  selectedDirections?: string[];
  designSets?: DesignSet[];
  competitorLinks?: string[];
  referenceLinks?: string[];
  researchDocuments?: DocumentAsset[];
  researchPath?: string;
  researchAssetIds?: string[];
  linkedWorkbenchId?: string;
  participantModelIds?: string[];
  chatCallScope?: "current" | "team";
  activeChatModelId?: string;
  mode?: "workbench" | "canvas";
  sourceProjectId?: string;
  localSourcePath?: string;
  brandDocuments?: DocumentAsset[];
  brandFontDocuments?: DocumentAsset[];
  brandLogoDocuments?: DocumentAsset[];
  brandSummary?: { modelId: string; generatedAt: string; sourceDocumentIds: string[]; warnings: string[]; sourceVersions?: Record<string, string>; rules?: BrandRule[]; sectionSources?: Partial<Record<'layout' | 'colors', { modelId: string; generatedAt: string; sourceDocumentIds: string[]; sourceVersions?: Record<string, string> }>> };
  linkedAssetFolderIds?: string[];
  assetFolderReferences?: AssetFolderReference[];
  brandGuidance?: {
    fonts: string;
    layout: string;
    icons: string;
    colors: string;
  };
  generationModelId?: string;
  id: string;
  name: string;
  subtitle: string;
  category: "quick" | "set" | "fine";
  updatedAt: string;
  cover: string;
  platform: string;
  brand: string;
  language: string;
  grade: Grade;
  sampleMode: "single" | "integrated";
  mobile: boolean;
  sourceExport: boolean;
  optionsConfirmed: boolean;
  outlineConfirmed: boolean;
  selectedDirection: string | null;
  stage: Stage;
  assets: Asset[];
  messages: Message[];
  requirements: Requirement[];
  documents: DocumentAsset[];
  tasks: Task[];
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
  viewport?: { x: number; y: number; zoom: number };
  brandRules: string;
  defaultWidth: number;
  defaultHeight: number;
};
export type ProjectItemState = {
  archivedAt?: string;
  deletedAt?: string;
  pinnedAt?: string;
  purgedAt?: string;
};
export type ProjectCanvas = ProjectItemState & {
  canvasUndo?: Project['canvasUndo'];
  id: string;
  name: string;
  parentId?: string;
  nodes: Project['nodes'];
  edges: Project['edges'];
  viewport?: Project['viewport'];
  canvasChat?: Project['canvasChat'];
  composerDraft?: import('./inlineContent').InlinePart[];
  canvasDraft?: { operation: import('./canvasOperations').OperationId; value: import('./components/CanvasComposer').CanvasComposerValue; referenceIds: string[] | null; attachmentIds: string[] };
};
export type ProjectConversation = ProjectItemState & {
  composerSession?: ComposerSession;
  id: string;
  name: string;
  messages: Message[];
  composerDraft?: import('./inlineContent').InlinePart[];
};
export type ComposerSession = {
  documentIds: string[];
  editingMessageId: string | null;
  beforeEdit: { text: string; images: string[]; documents: string[] } | null;
};
export type BrandProfile = Pick<Project, 'brand' | 'language' | 'brandRules' | 'brandGuidance' | 'brandDocuments' | 'brandFontDocuments' | 'brandLogoDocuments' | 'brandSummary' | 'brandRuleRevisions'> & {
  version?: number;
  id: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
};
export type DesignSet = {
  id: string;
  directionId: string;
  name: string;
  assetIds: string[];
  sampleAssetId?: string;
  styleConfirmed: boolean;
};
export type ModelCapability = "text" | "vision" | "image" | "edit" | "mask";
export type ModelCapabilityVerification = {
  /** Service/model/transport identity at the time of the explicit capability test. */
  identity: string;
  checks: Partial<Record<ModelCapability, {
    status: "verified" | "failed";
    checkedAt: string;
    message?: string;
  }>>;
};
export type ModelConfig = {
  connectionMode?: "auto" | "manual";
  imageAdapter?:
    "standard" | "evolink-gemini" | "evolink-gpt" | "apilio-banana";
  protocol?: "openai" | "responses" | "anthropic" | "gemini";
  /** Legacy saved setting; model calls now wait until completion or explicit stop. */
  timeoutSeconds?: number;
  /** Absent or zero: no application cap (provider default); required-limit protocols need a numeric fallback. */
  maxOutputTokens?: number;
  chatPath?: string;
  modelsPath?: string;
  imagePath?: string;
  imageEditPath?: string;
  category?: "reasoning" | "image";
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  modelId: string;
  capabilities: string[];
  /** Declared capabilities are independent of these explicit test results. */
  capabilityVerification?: ModelCapabilityVerification;
  status: "demo" | "unverified";
  concurrency: number;
};
export type Persona = {
  id: string;
  name: string;
  role: string;
  tone: string;
  avatar: string;
  color: string;
  modelId: string;
  enabled: boolean;
};
export type Connector = {
  id: string;
  name: string;
  type: "MCP" | "API" | "Channel";
  endpoint: string;
  enabled: boolean;
  status: "unconfigured" | "demo" | "unverified";
};
export type StudioState = {
  personalProfile?: {name:string; bio:string; avatar:string};
  brands?: BrandProfile[];
  activeBrandId?: string;
  promptLibrary?: import("./promptLibrary").PromptEntry[];
  promptCategories?: string[];
  sharedAssets?: SharedAsset[];
  assetFolders?: { id: string; name: string; parentId?: string; categoryId?: string }[];
  assetCategories?: { id: string; name: string }[];
  hermes?: HermesConnection;
  activeMode?: "workbench" | "canvas";
  lastProjectByMode?: Partial<Record<"workbench" | "canvas", string>>;
  version: 1;
  view: View;
  activeProjectId: string;
  projects: Project[];
  models: ModelConfig[];
  personas: Persona[];
  connectors: Connector[];
  sidebarCollapsed: boolean;
  teamName: string;
  updateChannel: "stable" | "beta";
  autoUpdate: boolean;
};
export type HermesConnection = {
  apiUrl: string;
  dashboardUrl: string;
  profile: string;
  timeoutSeconds: number;
  accountId: string;
  allowedUsers: string;
  dmPolicy: "allowlist" | "open" | "disabled";
  homeChannel: string;
};
export type WorkbenchProps = {
  onBrand?: () => void;
  onCollect?: (assets: Asset[]) => void;
  onAssetFolders?: () => void;
  assetFolderRequest?: { id: string; assetIds: string[] };
  onAssetFolderRequestHandled?: () => void;
  initialPanelOpen?: boolean;
  project: Project;
  personas: Persona[];
  models: ModelConfig[];
  onChange: (patch: Partial<Project>) => void;
  onCanvas: (asset: Asset) => void;
  onAngle: (asset: Asset, nodeId?: string) => void;
  onEdit: (asset: Asset) => void;
  onNotify: (text: string) => void;
  onSettings: () => void;
};
export type CanvasProps = {
  availableModels?: ModelConfig[];
  onBrand?: () => void;
  onAssetFolders?: () => void;
  requestedRun?: {id:string;nodeId:string};
  onRequestedRunHandled?: () => void;
  promptTemplates?: import("./promptLibrary").PromptEntry[];
  onSavePrompt?: (nodeId: string) => void;
  project: Project;
  models: ModelConfig[];
  onChange: (patch: Partial<Project>) => void;
  onEdit: (asset: Asset) => void;
  onAngle: (asset: Asset, nodeId?: string) => void;
  onNotify: (text: string) => void;
  onSettings: () => void;
  onDetail: () => void;
  onCollect?: (nodeId: string) => void;
};
export type EditorProps = {
  models?: ModelConfig[];
  preferredModelId?: string;
  asset: Asset;
  destination?: "project" | "shared";
  onSave: (asset: Asset) => void;
  onClose: () => void;
  onNotify: (text: string) => void;
};
export type SettingsProps = {
  onClose?: () => void;
  initialSection?: "skills" | "profile";
  onAllProjects?: () => void;
  profileRequest?: number;
  project?: Project;
  onProjectChange: (patch: Partial<Project>) => void;
  onOpenProject: () => void;
  onUseModel?: (modelId: string) => void;
  updatesRequest?: number;
  state: StudioState;
  onChange: (patch: Partial<StudioState>) => void;
  onNotify: (text: string) => void;
};
