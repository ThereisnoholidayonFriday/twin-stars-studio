import { useScopedUploads, PendingUploadNotice } from './useScopedUploads';
import { retainedCanvasUndo } from '../canvasUndo';
import { browserRedesignEnabled } from '../browserAppearance';
import BrowserProjectRail from './BrowserProjectRail';
import ProjectMaterials from './ProjectMaterials';
import { ResourceLibrary } from './ProjectResources';
import { newCanvasMaterials } from '../projectMaterials';
import { isActiveItem } from '../lifecycle';
import { angleBackReference } from "../multiAngle";
import { visibleCanvasEdges } from '../canvasEdges';
import { isCanvasTextFile, readCanvasTextFile } from '../canvasTextImport';
import { canvasNodeOutputSettings, canvasReferenceTaskData, generationProgressEdges, plannedCanvasImageCount, replayCanvasResult, snapshotCanvasVisualInputs, type CanvasGenerationReplay, type CanvasGenerationSettings } from '../canvasGeneration';
import { insertInline } from './InlineInput';
import { compileInline, displayInline } from '../inlineContent';
import {
  useProjectActivity,
  useProjectSessionVisibility,
} from "../projectActivity";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useMemo,
  useState,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  ConnectionLineType,
  useReactFlow,
  type Node,
  type Edge,
  type NodeProps,
  type Connection,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  FolderOpen,
  Users,
  Focus,
  Group,
  ImagePlus,
  Layers2,
  LockKeyhole,
  Maximize,
  MousePointer2,
  Hand,
  MessageSquare,
  Orbit,
  Plus,
  ScanLine,
  Settings2,
  Sparkles,
  TextCursorInput,
  Trash2,
  Undo2,
  Redo2,
  WandSparkles,
  X,
  Search,
  Map as MapIcon,
  AlignLeft,
  AlignStartVertical,
  ClipboardPaste,
  Workflow,
  Keyboard,
  Play,
  Square,
  ListChecks,
} from "lucide-react";
import { resolveNodePorts, validateNodePorts, connectedNodePrompt, connectionPortIssue, inputHandle, outputHandle, outputKind } from '../canvasPorts';
import { isImageOperation } from '../canvasOperationTasks';
import { composeGrid } from '../canvasPixels';
import { requestCanvasModel, selectCanvasModel } from "../canvasModel";
import {
  checkImageOutputs,
  imageTargetLabel,
  type ImageOutputTarget,
} from "../imageOutputCheck";
import { formatLatency, usesApilioBanana } from "../modelApi";
import { supportsModelTask } from '../modelCapabilities';
import { saveOriginalImage, cacheProjectImage } from "../imageDownloads";
import { isLegacyCanvasPreview } from "../canvasLegacy";
import type { Asset, DocumentAsset, CanvasNodeData, CanvasProps } from "../types";
import { exportProject, resolveSize } from "../utils";
import "@xyflow/react/dist/style.css";
import "./Canvas.css";
import "./CanvasDark.css";
import StudioCard from "./CanvasNodeCard";
import { NodeContext, useNodeActions } from "./CanvasNodeContext";
import { createCanvasRenderer, canvasSnapshot, applyCanvasDragPositions, type CanvasDragPositions } from "../canvasRendering";
import { primeImageThumbnail } from "./useImageThumbnail";
import CanvasThumbnail from "./CanvasThumbnail";
import {
  captureSelection,
  pasteFragment,
  layoutGraph,
  alignNodes,
  resolveOperationSources,
  outputPosition,
  placeOutputNodes,
  type GraphFragment,
} from "../canvasGraph";
import { CANVAS_PRESETS, createPreset } from "../canvasPresets";
import {
  isUtilityOperation,
  joinCanvasText,
  selectCanvasImages,
  planCanvasWorkflow,
  executeCanvasWorkflow,
} from "../canvasWorkflow";
import CanvasComposer, { type CanvasComposerValue } from "./CanvasComposer";
import CanvasAssistantPanel from "./CanvasAssistantPanel";
import RequestElapsed from "./RequestElapsed";
import ImageGenerationProgress from "./ImageGenerationProgress";
import { generationKey, setGenerationProgress } from "../generationProgress";
import CanvasNodeSidebar, { type SidebarTask } from "./CanvasNodeSidebar";
import { hasNodeSidebar, nodePrompt, recordNodePrompt } from "../canvasSidebar";
import {
  canvasChatMessages,
  planCanvasAssistantChanges,
} from "../canvasAssistant";
import { linkNewNode, type PendingCanvasLink } from "../canvasNodeUI";
import {
  CANVAS_NODE_OPERATIONS,
  isAvailableOperation,
  CATEGORY_LABELS,
  getOperation,
  inferOperation,
  createOperationParams,
  normalizeOperationParams,
  resolveOperationSize,
  supportsOperationModel,
  type OperationId,
} from "../canvasOperations";
import {
  isLocalImageOperation,
  runLocalImageOperation,
  type LocalImageOutput,
} from "../localImageOperations";

type StudioNode = Node<CanvasNodeData>;
type Snapshot = { nodes: StudioNode[]; edges: Edge[] };
type CanvasRun = {
  startedAt: number;
  cancelled: boolean;
  projectId: string;
  workflow?: boolean;
  replay?: CanvasGenerationReplay;
  controller: AbortController;
};
type ConnectionDrag = {
  nodeId: string;
  handleId: string | null;
  handleType: "source" | "target";
  reconnectId?: string;
};
const uid = () => crypto.randomUUID();
const kindNames = {
  image: "导入图片",
  prompt: "文本",
  generate: "生成图片",
  result: "生成结果",
  detail: "详情项目",
  group: "创建组",
};

export function reachableNodes(
  edges: Edge[],
  roots: string[],
  nodes: StudioNode[] = [],
) {
  const found = new Set(roots);
  const queue = [...roots];
  while (queue.length) {
    const source = queue.shift()!;
    const parentId = nodes.find((n) => n.id === source)?.parentId;
    if (parentId && !found.has(parentId)) {
      found.add(parentId);
      queue.push(parentId);
    }
    for (const edge of edges)
      if (edge.source === source && !found.has(edge.target)) {
        found.add(edge.target);
        queue.push(edge.target);
      }
  }
  return found;
}
export function invalidateResults(
  nodes: StudioNode[],
  edges: Edge[],
  roots: string[],
  includeRoots = true,
) {
  const affected = reachableNodes(edges, roots, nodes);
  if (!includeRoots) roots.forEach((id) => affected.delete(id));
  return nodes.map((node) =>
    affected.has(node.id) &&
    (node.data.kind === "result" ||
      (node.data.kind === "prompt" && !!node.data.outputBatchId))
      ? {
          ...node,
          data: { ...node.data, stale: true, status: "输入已变化 · 历史结果" },
        }
      : node,
  );
}
export function disconnectGraphEdge(
  nodes: StudioNode[],
  edges: Edge[],
  edgeId: string,
) {
  const removed = edges.find((edge) => edge.id === edgeId);
  if (!removed) return { nodes, edges };
  const remaining = edges.filter((edge) => edge.id !== edgeId);
  return {
    nodes: invalidateResults(nodes, remaining, [removed.target]),
    edges: remaining,
  };
}
export function expandImageSources(nodes: StudioNode[], sources: StudioNode[]) {
  const images: StudioNode[] = [];
  const visited = new Set<string>();
  const visit = (node: StudioNode) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    if (node.data.kind === "group")
      nodes.filter((n) => n.parentId === node.id).forEach(visit);
    else if (
      (node.data.kind === "image" || node.data.kind === "result") &&
      node.data.url
    )
      images.push(node);
  };
  sources.forEach(visit);
  return images;
}
export function nodeWorldPosition(node: StudioNode, nodes: StudioNode[]) {
  const position = { ...node.position };
  const visited = new Set([node.id]);
  let parentId = node.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = nodes.find((n) => n.id === parentId);
    if (!parent) break;
    position.x += parent.position.x;
    position.y += parent.position.y;
    parentId = parent.parentId;
  }
  return position;
}

/** Detach one input; flatten a shared group/batch only on this target's edge. */
export function removeInputReference(
  nodes: StudioNode[],
  edges: Edge[],
  targetId: string,
  referenceId: string,
) {
  let remaining = edges.filter((edge) => edge.target !== targetId);
  for (const edge of edges.filter((item) => item.target === targetId)) {
    const sources = resolveOperationSources(
      nodes,
      [...edges.filter((item) => item.target !== targetId), edge],
      targetId,
    );
    const images = expandImageSources(nodes, sources);
    if (!images.some((image) => image.id === referenceId)) {
      remaining.push(edge);
      continue;
    }
    const replacements = [
      ...sources.filter(
        (source) => source.data.kind !== "group" && !source.data.url,
      ),
      ...images,
    ].filter((source) => source.id !== referenceId);
    for (const source of replacements)
      if (
        !remaining.some(
          (item) => item.source === source.id && item.target === targetId,
        )
      )
        remaining.push({
          ...edge,
          id: `${edge.id}-reference-${source.id}`,
          source: source.id,
          sourceHandle: null,
        });
  }
  const next = nodes.map((node) =>
    node.id !== targetId
      ? node
      : {
          ...node,
          data: {
            ...node.data,
            ...(node.data.primaryReferenceId === referenceId
              ? { primaryReferenceId: undefined }
              : {}),
            ...(referenceId === targetId
              ? { url: undefined, assetId: undefined }
              : {}),
          },
        },
  );
  return {
    nodes: invalidateResults(next, remaining, [targetId]),
    edges: remaining,
  };
}
export function groupDescendants(nodes: StudioNode[], roots: Iterable<string>) {
  const found = new Set(roots);
  let changed = true;
  while (changed) {
    changed = false;
    nodes.forEach((n) => {
      if (n.parentId && found.has(n.parentId) && !found.has(n.id)) {
        found.add(n.id);
        changed = true;
      }
    });
  }
  return found;
}
export function applyClickSelection(
  nodes: StudioNode[],
  clickedId: string,
  additive: boolean,
  previousIds: Iterable<string> = nodes
    .filter((n) => n.selected)
    .map((n) => n.id),
) {
  if (!nodes.some((node) => node.id === clickedId)) return nodes;
  const ids = additive ? new Set(previousIds) : new Set<string>();
  if (additive && ids.has(clickedId)) ids.delete(clickedId);
  else ids.add(clickedId);
  return nodes.map((node) => ({ ...node, selected: ids.has(node.id) }));
}
export function applyBoxSelection(
  nodes: StudioNode[],
  previousIds: Iterable<string>,
  additive: boolean,
  hits?: Iterable<string>,
) {
  const hitSet = new Set(
    hits ?? nodes.filter((node) => node.selected).map((node) => node.id),
  );
  const previous = new Set(previousIds);
  return nodes.map((node) => ({
    ...node,
    selected: additive
      ? previous.has(node.id) !== hitSet.has(node.id)
      : hitSet.has(node.id),
  }));
}
export function boxHitNodeIds(
  nodes: StudioNode[],
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  const left = Math.min(start.x, end.x),
    right = Math.max(start.x, end.x),
    top = Math.min(start.y, end.y),
    bottom = Math.max(start.y, end.y);
  return nodes
    .filter((node) => {
      if (node.hidden) return false;
      const position = nodeWorldPosition(node, nodes);
      const width = node.measured?.width || Number(node.width) || 280;
      const height = node.measured?.height || Number(node.height) || 240;
      if (node.data.kind === "group" && !node.data.collapsed)
        return (
          position.x >= left &&
          position.x + width <= right &&
          position.y >= top &&
          position.y + height <= bottom
        );
      return (
        position.x < right &&
        position.x + width > left &&
        position.y < bottom &&
        position.y + height > top
      );
    })
    .map((node) => node.id);
}
export function acceptsCanvasSource(
  source: CanvasNodeData,
  target: CanvasNodeData,
) {
  const output =
    source.kind === "prompt"
      ? "text"
      : ["image", "result", "group"].includes(source.kind)
        ? "image"
        : getOperation(inferOperation(source)).output;
  const input =
    output === "images" || output === "layers"
      ? "image"
      : output === "plan"
        ? "text"
        : output;
  if (target.kind === "group") return false;
  if (target.kind === "prompt") return input === "text";
  if (target.kind === "image" || target.kind === "result")
    return input === "image";
  return getOperation(inferOperation(target)).inputs.some(
    (role) => role.kind === input || (input === 'image' && role.kind === 'mask') || (input === 'text' && ['document', 'brand'].includes(role.kind)),
  );
}
export function canConnectCards(
  nodes: StudioNode[],
  edges: Edge[],
  source: string,
  target: string,
  ignoredEdgeId?: string,
  targetHandle?: string | null,
) {
  const from = nodes.find((n) => n.id === source);
  const to = nodes.find((n) => n.id === target);
  const remaining = edges.filter((e) => e.id !== ignoredEdgeId);
  return (
    !!from &&
    !!to &&
    source !== target &&
    acceptsCanvasSource(from.data, to.data) &&
    !connectionPortIssue(nodes, remaining, source, target, targetHandle) &&
    to.data.kind !== "group" &&
    !remaining.some((e) => e.source === source && e.target === target && (!targetHandle || e.targetHandle === targetHandle)) &&
    !reachableNodes(remaining, [target], nodes).has(source)
  );
}
function GenerationPlaceholder({ data }: NodeProps<StudioNode>) {
  return (
    <div className="canvas-generation-placeholder">
      <Handle id="progress-input" type="target" position={Position.Left} isConnectable={false} />
      <ImageGenerationProgress
        progressKey={String(data.progressKey)}
        label={data.label}
        aspectRatio={(data.width || 1024) / (data.height || 1024)}
      />
    </div>
  );
}
const nodeTypes = {
  generationProgress: GenerationPlaceholder,
  studio: StudioCard,
  image: StudioCard,
  prompt: StudioCard,
  generate: StudioCard,
  result: StudioCard,
  detail: StudioCard,
  group: StudioCard,
};

function CanvasWorkspace({
  project: savedProject,
  models,
  availableModels = models,
  onBrand,
  onChange,
  onEdit,
  onNotify,
  onSettings,
  onDetail,
  onAngle,
  onCollect,
  onSavePrompt,
  promptTemplates,
  requestedRun,
  onRequestedRunHandled,
  onAssetFolders,
}: CanvasProps) {
  const [dragPositions, setDragPositions] = useState<CanvasDragPositions>({});
  const nodeDragging = useRef(false);
  const viewportMoving = useRef(false);
  const project = useMemo(() => Object.keys(dragPositions).length
    ? { ...savedProject, nodes: applyCanvasDragPositions(savedProject.nodes, dragPositions) }
    : savedProject, [savedProject, dragPositions]);
  const visible = useProjectSessionVisibility();
  const flow = useReactFlow<StudioNode>();
  const workspaceElement = useRef<HTMLDivElement>(null);
  const setInteracting = (active: boolean) => workspaceElement.current?.classList.toggle("is-interacting", active);
  const projectRef = useRef(project);
  projectRef.current = project;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const attachmentUploads = useScopedUploads({scope:'project:'+project.id+':documents',documents:project.documents,change:documents=>{const next={...projectRef.current,documents};projectRef.current=next;onChangeRef.current({documents});}});
  useEffect(() => {
    const flushEdits = () => {
      if (!nodeDragging.current && !viewportMoving.current) return;
      const patch = {
        ...(nodeDragging.current ? { nodes: projectRef.current.nodes } : {}),
        ...(viewportMoving.current ? { viewport: flow.getViewport() } : {}),
      };
      projectRef.current = { ...projectRef.current, ...patch };
      onChangeRef.current(patch);
    };
    window.addEventListener("studio:flush-canvas-edits", flushEdits);
    return () => window.removeEventListener("studio:flush-canvas-edits", flushEdits);
  }, [flow]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [projectRailOpen, setProjectRailOpen] = useState(false);
  const [materialFoldersOpen, setMaterialFoldersOpen] = useState(false);
  const selectionBeforeClickRef = useRef<{
    nodeId: string;
    ids: string[];
  } | null>(null);
  const boxSelectionRef = useRef<{
    ids: string[];
    edgeIds: string[];
    additive: boolean;
    start: { x: number; y: number };
  } | null>(null);
  const connectionDragRef = useRef<ConnectionDrag | null>(null);
  const connectionCommittedRef = useRef(false);
  const [connectionDrag, setConnectionDrag] = useState<ConnectionDrag | null>(
    null,
  );
  const [connectionTargetId, setConnectionTargetId] = useState<string | null>(
    null,
  );
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    flowX: number;
    flowY: number;
    sourceId?: string;
    sourceHandle?: string | null;
    targetId?: string;
    targetHandle?: string | null;
  } | null>(null);
  const [undoStack, setUndoStack] = useState<Snapshot[]>(() => retainedCanvasUndo(project.canvasUndo).undo);
  const [redoStack, setRedoStack] = useState<Snapshot[]>(() => retainedCanvasUndo(project.canvasUndo).redo);
  useEffect(() => { onChange({ canvasUndo: retainedCanvasUndo({ undo: undoStack, redo: redoStack }) }); }, [undoStack, redoStack]);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(true);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [nodeSidebarOpen, setNodeSidebarOpen] = useState(false);
  useEffect(() => { if (nodeSidebarOpen || inspectorOpen || assistantOpen) setProjectRailOpen(false); }, [nodeSidebarOpen, inspectorOpen, assistantOpen]);
  const [zoom, setZoom] = useState(() =>
    Math.round((project.viewport?.zoom || 1) * 100),
  );
  const [runBusy, setRunBusy] = useState(false);
  const [pendingImports, setPendingImports] = useState(0);
  const importLifetime = useRef({ active: true });
  useEffect(() => {
    const lifetime = { active: true };
    importLifetime.current = lifetime;
    return () => { lifetime.active = false; };
  }, []);
  async function trackImport<T>(task: (isCurrent: () => boolean) => Promise<T>) {
    const lifetime = importLifetime.current;
    setPendingImports(count => count + 1);
    try { return await task(() => lifetime.active); }
    finally { if (lifetime.active) setPendingImports(count => count - 1); }
  }
  const [generationCards, setGenerationCards] = useState<StudioNode[]>([]);
  useProjectActivity(project.id, runBusy || pendingImports > 0);
  const [savingImages, setSavingImages] = useState<string[]>([]);
  const activeRun = useRef<CanvasRun | null>(null);
  const [runStates, setRunStates] = useState<
    Record<string, "running" | "success" | "error" | "stopped">
  >({});
  const [workflowProgress, setWorkflowProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [runLog, setRunLog] = useState<
    { id: string; label: string; state: string }[]
  >([]);
  const [logOpen, setLogOpen] = useState(false);
  const [handTool, setHandTool] = useState(false);
  const [spacePanning, setSpacePanning] = useState(false);
  const panning = handTool || spacePanning;
  useEffect(() => {
    if (!visible) { setSpacePanning(false); return; }
    const release = () => setSpacePanning(false);
    const press = (event: KeyboardEvent) => {
      if ((event.code !== 'Space' && event.key !== ' ') || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,[contenteditable]') ||
          document.querySelector('.editor-overlay,.modal-backdrop,.ma-backdrop') ||
          (target?.closest('button,a,[role="button"]') && !target.closest('.canvas-tools,.canvas-node-drag-surface'))) return;
      event.preventDefault();
      setSpacePanning(true);
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === 'Space' || event.key === ' ') release(); };
    const visibilityChange = () => { if (document.hidden) release(); };
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', visibilityChange);
    return () => {
      window.removeEventListener('keydown', press);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', visibilityChange);
      release();
    };
  }, [visible]);
  const [toolMenu, setToolMenu] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteTab, setPaletteTab] = useState<"nodes" | "workflows">("nodes");
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [nodeQuery, setNodeQuery] = useState("");
  const [showMinimap, setShowMinimap] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [nodeMenu, setNodeMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [clipboard, setClipboard] = useState<GraphFragment | null>(null);
  const pasteCount = useRef(0);
  useEffect(() => {
    setPaletteQuery("");
  }, [!!menu, toolMenu]);
  useEffect(() => {
    if (menu) setPaletteTab("nodes");
  }, [menu]);
  const [draftOperation, setDraftOperation] = useState<OperationId>(project.canvasDraft?.operation || "generate");
  const [draft, setDraft] = useState<CanvasComposerValue>(project.canvasDraft?.value || {
    prompt: "",
    modelId: models.find((m) => m.capabilities.includes("image"))?.id || "",
    sizeMode: "auto",
    ratio: "1:1",
    width: 1024,
    height: 1024,
    resolution: "2K",
    language: project.language,
    count: 1,
    params: createOperationParams("generate"),
  });
  const [draftAttachments, setDraftAttachments] = useState<string[]>(project.canvasDraft?.attachmentIds || []);
  const [draftReferenceIds, setDraftReferenceIds] = useState<string[] | null>(
    project.canvasDraft?.referenceIds ?? null,
  );
  useEffect(() => { onChange({ canvasDraft: { operation: draftOperation, value: draft, referenceIds: draftReferenceIds, attachmentIds: draftAttachments } }); }, [draftOperation, draft, draftReferenceIds, draftAttachments]);
  const referenceRole = useRef<string | undefined>(undefined);
  const [referenceTarget, setReferenceTarget] = useState<string | null>(null);
  const [referenceSelection, setReferenceSelection] = useState<string[]>([]);
  const selected =
    project.nodes.find((n) => n.id === selectedId) ||
    project.nodes.find((n) => n.selected);
  const selectedData = selected?.data;
  const selectedCards = project.nodes.filter((n) => n.selected);
  const sidebarNode = selectedCards.length === 1 ? selectedCards[0] : undefined;
  const sidebarSelectionKey = selectedCards
    .map((n) => n.id)
    .sort()
    .join("|");
  useEffect(() => {
    const cards = projectRef.current.nodes.filter((n) => n.selected);
    const open =
      cards.length > 1 || (cards.length === 1 && hasNodeSidebar(cards[0].data));
    if (!open) setNodeSidebarOpen(false);
    if (open) {
      setInspectorOpen(false);
    }
  }, [sidebarSelectionKey]);
  const history = useCallback(() => {
    const p = projectRef.current;
    setUndoStack((s) => [...s.slice(-29), canvasSnapshot(p.nodes, p.edges)]);
    setRedoStack([]);
  }, []);
  const patchById = (id: string, data: Partial<CanvasNodeData>) => {
    const p = projectRef.current;
    const affected = new Set([id, ...reachableNodes(p.edges, [id], p.nodes)]);
    setRunStates((states) =>
      Object.fromEntries(
        Object.entries(states).filter(([key]) => !affected.has(key)),
      ),
    );
    const existing = p.nodes.find((n) => n.id === id);
    if (existing && inferOperation(existing.data) === "angle" && data.params) {
      const values = normalizeOperationParams("angle", data.params);
      data = {
        ...data,
        angle: {
          ...existing.data.angle,
          framing: values.framing as import("../types").AngleSettings["framing"],
          lockPose: values.lockPose !== false,
          mode: values.mode === "camera" ? "camera" : "subject",
          rotation: Number(values.rotation),
          tilt: Number(values.tilt),
          zoom: Number(values.zoom),
        },
      };
    }
    const nodes = invalidateResults(
      p.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              data: {
                ...n.data,
                executionMessage: undefined,
                executionFailed: undefined,
                ...data,
              },
            }
          : n,
      ),
      p.edges,
      [id],
      false,
    );
    projectRef.current = { ...p, nodes };
    onChange({ nodes });
  };
  const patchNode = (data: Partial<CanvasNodeData>, record = false) => {
    if (!selected) return;
    if (data.sizeMode)
      data = {
        ...data,
        outputSizeMode: data.sizeMode === "manual" ? "custom" : "auto",
      };
    if (record) history();
    const p = projectRef.current;
    const changedInputs = Object.keys(data).some(
      (key) => key !== "label" && data[key] !== selected.data[key],
    );
    if (changedInputs) {
      data = {
        ...data,
        executionMessage: undefined,
        executionFailed: undefined,
      };
      const affected = new Set([
        selected.id,
        ...reachableNodes(p.edges, [selected.id], p.nodes),
      ]);
      setRunStates((states) =>
        Object.fromEntries(
          Object.entries(states).filter(([key]) => !affected.has(key)),
        ),
      );
    }
    const nodes = p.nodes.map((n) =>
      n.id === selected.id ? { ...n, data: { ...n.data, ...data } } : n,
    );
    onChange({
      nodes: changedInputs
        ? invalidateResults(nodes, p.edges, [selected.id], false)
        : nodes,
    });
  };
  const undo = useCallback(() => {
    const snapshot = undoStack.at(-1);
    if (!snapshot) return;
    const p = projectRef.current;
    setRedoStack((s) => [...s, { nodes: p.nodes, edges: p.edges }]);
    setUndoStack((s) => s.slice(0, -1));
    onChange(snapshot);
  }, [undoStack, onChange]);
  const redo = useCallback(() => {
    const snapshot = redoStack.at(-1);
    if (!snapshot) return;
    const p = projectRef.current;
    setUndoStack((s) => [...s, { nodes: p.nodes, edges: p.edges }]);
    setRedoStack((s) => s.slice(0, -1));
    onChange(snapshot);
  }, [redoStack, onChange]);
  useEffect(() => {
    setSelectedId(null);
    setUndoStack(retainedCanvasUndo(project.canvasUndo).undo);
    setRedoStack(retainedCanvasUndo(project.canvasUndo).redo);

    setClipboard(null);
    setNodeMenu(null);
    setNavigatorOpen(false);
    if (activeRun.current) {
      activeRun.current.cancelled = true;
      activeRun.current.controller.abort();
    }
    setRunStates({});
    setRunLog([]);
    setWorkflowProgress(null);
  }, [project.id]);

  useEffect(
    () => () => {
      if (activeRun.current) {
        activeRun.current.cancelled = true;
        activeRun.current.controller.abort();
      }
    },
    [],
  );

  const createNode = (
    kind: CanvasNodeData["kind"],
    label?: string,
    prompt?: string,
    extra?: Partial<CanvasNodeData>,
    sourceIds?: string[],
  ) => {
    if (extra?.operation && !isAvailableOperation(extra.operation)) return;
    const p = projectRef.current;
    if (
      menu?.sourceId &&
      (!p.nodes.some((n) => n.id === menu.sourceId) || kind === "group")
    ) {
      onNotify("请从兼容功能中选择节点；原来源已删除时请重新拖线。");
      return;
    }
    if (menu?.targetId && !p.nodes.some((n) => n.id === menu.targetId)) {
      setMenu(null);
      onNotify("目标节点已移除，请重新拖线。");
      return;
    }
    const center = flow.screenToFlowPosition({
      x: window.innerWidth * 0.49,
      y: window.innerHeight * 0.45,
    });
    const node: StudioNode = {
      id: uid(),
      type: "studio",
      position: menu
        ? { x: menu.flowX, y: menu.flowY }
        : sourceIds?.length
          ? (() => {
              const source = p.nodes.find((n) => n.id === sourceIds[0]);
              const point = source
                ? nodeWorldPosition(source, p.nodes)
                : center;
              return { x: point.x + 340, y: point.y };
            })()
          : center,
      data: {
        kind,
        label: label || kindNames[kind],
        prompt: prompt || "",
        sizeMode: "auto",
        width: 1024,
        height: 1024,
        modelId: selectCanvasModel(models, inferOperation({ label, kind }))?.id,
        language: project.language,
        resolution: "2K",
        locked: true,
        operation: inferOperation({ label, kind }),
        params: createOperationParams(inferOperation({ label, kind })),
        outputSizeMode: "auto",
        ...extra,
      },
      selected: true,
      ...(kind === "group" ? { style: { width: 650, height: 420 } } : {}),
    };
    history();
    const pendingLink = menu ? linkNewNode(menu, node.id) : null;
    const patch: { nodes: StudioNode[]; edges?: Edge[] } = {
      nodes: [...p.nodes.map((n) => ({ ...n, selected: false })), node],
      ...(pendingLink
        ? {
            edges: [
              ...p.edges,
              {
                id: uid(),
                ...pendingLink,
                type: "default",
              },
            ],
          }
        : {}),
    };
    if (sourceIds?.length && !menu?.sourceId && !menu?.targetId)
      patch.edges = [
        ...p.edges,
        ...sourceIds.map((source) => ({
          id: uid(),
          source,
          sourceHandle:
            p.nodes.find((n) => n.id === source)?.data.kind === "group"
              ? "group-output"
              : null,
          target: node.id,
          type: "default",
        })),
      ];
    projectRef.current = { ...p, ...patch };
    onChange(patch);
    setSelectedId(node.id);
    setMenu(null);
    setToolMenu(false);
    return node.id;
  };
  const addProjectMaterials = (images: Asset[], documents: DocumentAsset[]) => {
    const current = projectRef.current;
    const { items, skipped } = newCanvasMaterials(current, images, documents);
    if (!items.length) { onNotify(skipped ? `已跳过 ${skipped} 项重复素材，它们已在当前画布中。` : '选中的素材已不可用，请重新选择。'); return; }
    const rect = workspaceElement.current?.getBoundingClientRect();
    const position = flow.screenToFlowPosition({ x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2, y: rect ? rect.top + rect.height / 2 : window.innerHeight / 2 });
    const added = placeOutputNodes(items.map((data, index): StudioNode => ({ id: uid(), type: 'studio', selected: true, position: { x: position.x + index % 3 * 452, y: position.y + Math.floor(index / 3) * 360 }, data })), current.nodes);
    history();
    const patch = { nodes: [...current.nodes.map(node => ({ ...node, selected: false })), ...added] };
    projectRef.current = { ...current, ...patch }; onChange(patch);
    setSelectedId(added[0].id);
    requestAnimationFrame(() => {
      if (projectRef.current.id === current.id && projectRef.current.activeCanvasId === current.activeCanvasId) void flow.fitView({ nodes: added, padding: 0.2, maxZoom: 1, duration: 200 });
    });
    onNotify(`已添加 ${added.length} 项素材到当前画布${skipped ? `，跳过 ${skipped} 项重复素材` : ''}，可撤销。`);
  };
  const patchMaterials = (patch: Partial<import('../types').Project>) => {
    projectRef.current = { ...projectRef.current, ...patch }; onChange(patch);
  };
  const importImages = (files: FileList | File[], targetId?: string, role?: string, dropPoint?: { x: number; y: number }) => trackImport(async isCurrent => {
    const imageFiles = Array.from(files).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (!imageFiles.length) {
      onNotify("请导入 JPG、PNG、WebP 或其他浏览器支持的图片。");
      return 0;
    }
    const importProjectId = projectRef.current.id;
    let position = dropPoint || flow.screenToFlowPosition({
      x: window.innerWidth * 0.35,
      y: window.innerHeight * 0.36,
    });
    const imported: Asset[] = [];
    for (const file of imageFiles) {
      if (!isCurrent()) return 0;
      if (file.size > 25 * 1024 * 1024) {
        onNotify(`${file.name} 超过 25 MB，请压缩后导入。`);
        continue;
      }
      try {
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const size = await new Promise<{ width: number; height: number }>(
          (resolve, reject) => {
            const image = new window.Image();
            const source = URL.createObjectURL(file);
            const release = () => {
              image.onload = image.onerror = null;
              image.removeAttribute('src');
              URL.revokeObjectURL(source);
            };
            image.decoding = 'async';
            image.onload = () => {
              const size = {
                width: image.naturalWidth,
                height: image.naturalHeight,
              };
              release();
              resolve(size);
            };
            image.onerror = () => { release(); reject(new Error('无法读取图片尺寸')); };
            image.src = source;
          },
        );
        if (!isCurrent()) return 0;
        // Reuse the uploaded bytes for the display preview, rather than decoding
        // the persisted base64 string a second time on the UI thread.
        void primeImageThumbnail(url, size, file);
        imported.push({
          id: uid(),
          name: file.name,
          url,
          ...size,
          version: 1,
          status: "source",
          origin: "import",
          createdAt: new Date().toISOString(),
        });
      } catch {
        onNotify(`无法读取 ${file.name}，请尝试 PNG 或 JPG。`);
      }
    }
    if (!isCurrent()) return 0;
    const p = projectRef.current;
    if (p.id !== importProjectId) {
      onNotify("项目已切换，本次导入未加入其他项目。");
      return 0;
    }
    if (!imported.length) return 0;
    const target = targetId
      ? p.nodes.find((n) => n.id === targetId)
      : undefined;
    if (targetId && !target) {
      onNotify("目标节点已移除，请重新导入。");
      return 0;
    }
    if (target) {
      const point = nodeWorldPosition(target, p.nodes);
      position = { x: point.x - 480, y: point.y };
    }
    history();
    let nodes: StudioNode[] = imported.map((asset, i) => ({
      id: uid(),
      type: "studio",
      selected: i === 0,
      position: { x: position.x + i * 452, y: position.y },
      data: {
        kind: "image",
        label: asset.name,
        assetId: asset.id,
        url: asset.url,
        width: asset.width,
        height: asset.height,
        locked: true,
      },
    }));
    const fillImage =
      target &&
      ["image", "result"].includes(target.data.kind) &&
      !target.data.url;
    if (fillImage && nodes[0])
      nodes[0] = {
        ...target,
        data: { ...target.data, ...nodes[0].data },
        selected: true,
      };
    nodes = fillImage
      ? [nodes[0], ...placeOutputNodes(nodes.slice(1), [...p.nodes.filter(node => node.id !== target!.id), nodes[0]])]
      : placeOutputNodes(nodes, p.nodes);
    const edges =
      target && !fillImage
        ? [
            ...p.edges,
            ...nodes.map((node) => ({
              id: uid(),
              source: node.id,
              target: target.id,
              targetHandle: role ? inputHandle(role) : undefined,
              type: "default",
            })),
          ]
        : p.edges;
    const patch = {
      assets: [...p.assets, ...imported],
      nodes: invalidateResults(
        [
          ...p.nodes
            .filter((node) => !fillImage || node.id !== target!.id)
            .map((node) => ({
              ...node,
              selected: node.id === (fillImage ? undefined : target?.id),
            })),
          ...nodes.map((node) => ({
            ...node,
            selected: !target || fillImage ? node.selected : false,
          })),
        ],
        edges,
        target ? [target.id] : [],
        false,
      ),
      edges,
    };
    projectRef.current = { ...p, ...patch };
    onChange(patch);
    if (nodes[0]) setSelectedId(target?.id || nodes[0].id);
    if (!target && draftReferenceIds !== null)
      setDraftReferenceIds((current) => [
        ...(current || []),
        ...nodes.map((node) => node.id),
      ]);
    if (imported.length)
      onNotify(`已导入 ${imported.length} 张图片，原图保存在当前项目。`);
    return imported.length;
  });
  const editNode = useCallback(
    (id: string) => {
      const p = projectRef.current;
      const node = p.nodes.find((n) => n.id === id);
      const asset = p.assets.find((a) => a.id === node?.data.assetId);
      if (asset) onEdit(asset);
      else if (node?.data.url)
        onEdit({
          id: node.data.assetId || uid(),
          name: node.data.label,
          url: node.data.url,
          width: node.data.width || 1024,
          height: node.data.height || 1024,
          version: 1,
          status: "draft",
          origin: "canvas",
          createdAt: new Date().toISOString(),
        });
    },
    [onEdit],
  );
  const importCanvasFiles = (files: FileList | File[], point?: { x: number; y: number }, targetId?: string) => trackImport(async isCurrent => {
    const list = Array.from(files);
    const images = list.filter(file => file.type.startsWith('image/'));
    const texts = list.filter(isCanvasTextFile);
    const projectId = projectRef.current.id;
    const imported: CanvasNodeData[] = [];
    for (const file of texts) {
      if (!isCurrent()) return;
      try { imported.push(await readCanvasTextFile(file)); }
      catch (error) { onNotify(error instanceof Error ? error.message : `无法读取 ${file.name}。`); }
    }
    if (!isCurrent() || projectRef.current.id !== projectId) return;
    const importedImages = images.length ? await importImages(images, targetId, undefined, point) : 0;
    if (!isCurrent()) return;
    const p = projectRef.current;
    if (p.id !== projectId) { onNotify('项目已切换，本次文本未加入其他项目。'); return; }
    if (!imported.length) {
      if (!images.length && !texts.length) onNotify('请导入图片或 TXT 文本文件。');
      return;
    }
    const target = p.nodes.find(node => node.id === targetId);
    if (targetId && !target) { onNotify('目标节点已移除，请重新导入。'); return; }
    const targetPoint = target ? nodeWorldPosition(target, p.nodes) : undefined;
    const position = point || (targetPoint ? { x: targetPoint.x - 380, y: targetPoint.y } : flow.screenToFlowPosition({ x: window.innerWidth * 0.45, y: window.innerHeight * 0.35 }));
    const nodes: StudioNode[] = placeOutputNodes(imported.map((data, index) => ({ id: uid(), type: 'studio', data, selected: !target, position: { x: position.x + index * 380, y: position.y } })), p.nodes);
    const connected = target && acceptsCanvasSource(nodes[0].data, target.data);
    const edges = connected ? [...p.edges, ...nodes.map(node => ({ id: uid(), source: node.id, sourceHandle: outputHandle('text'), target: target.id, type: 'default' }))] : p.edges;
    // One mixed image/text drop is one undoable user action.
    if (!importedImages) history();
    const patch = { nodes: invalidateResults([...p.nodes.map(node => ({ ...node, selected: node.id === target?.id })), ...nodes], edges, target ? [target.id] : [], false), edges };
    projectRef.current = { ...p, ...patch };
    onChange(patch);
    setSelectedId(target?.id || nodes[0].id);
    onNotify(`已导入 ${nodes.length} 份文本${connected ? '并连接到当前节点' : '，可连接到生成图片节点'}。`);
  });
  const getInputs = (node: StudioNode) => {
    const p = projectRef.current;
    const directSources = resolveOperationSources(p.nodes, p.edges, node.id);
    const pendingSources = p.edges
      .filter((edge) => edge.target === node.id)
      .map((edge) => p.nodes.find((source) => source.id === edge.source))
      .filter(
        (source): source is StudioNode =>
          !!source &&
          ["generate", "detail"].includes(source.data.kind) &&
          !resolveOperationSources(
            p.nodes,
            p.edges.filter((edge) => edge.source === source.id),
            node.id,
          ).length,
      );
    const groups = directSources.filter((n) => n.data.kind === "group");
    const resolved = resolveNodePorts(p.nodes, p.edges, node);
    const operationInputs = getOperation(inferOperation(node.data)).inputs;
    const upstreamText = connectedNodePrompt(node, resolved);
    const inline = compileInline([node.data.prompt || '', upstreamText].filter(Boolean).join('\n'));
    const missingInline: string[] = [];
    for (const imageId of inline.images) {
      let source = p.nodes.find(n => (n.id === imageId || n.data.assetId === imageId) && n.data.url);
      const asset = p.assets.find(a => a.id === imageId);
      if (!source && asset && !asset.deletedAt && !asset.archivedAt) source = { id: asset.id, type: 'studio', position: { x: 0, y: 0 }, data: { kind: 'image', label: asset.name, url: asset.url, assetId: asset.id, width: asset.width, height: asset.height } };
      if (!source || (asset && (asset.deletedAt || asset.archivedAt))) { missingInline.push(imageId); continue; }
      if (!Object.values(resolved.ports).flat().some(n => n.id === source!.id)) {
        const role = operationInputs.find(r => r.kind === 'image');
        if (role) resolved.ports[role.key].push(source);
      }
    }
    const roleImages = operationInputs.filter(r => ['image', 'mask'].includes(r.kind)).flatMap(r => resolved.ports[r.key].filter(n => !!n.data.url).map(n => ({ node: n, role: r.key })));
    if (inline.images.length) roleImages.sort((a, b) => {
      const rank = (n: StudioNode) => { const i = inline.images.findIndex(id => id === n.id || id === n.data.assetId); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
      return rank(a.node) - rank(b.node);
    });
    const imageNodes = ['generate', 'detail'].includes(node.data.kind) ? roleImages.map(r => r.node) : expandImageSources(p.nodes, directSources);
    if (!imageNodes.length && node.data.url) imageNodes.push(node);
    const sources = [
      ...directSources.filter((n) => n.data.kind !== "group" && !n.data.url),
      ...imageNodes,
    ];
    const refNode =
      imageNodes.find(
        (n) => n.id === node.data.primaryReferenceId && n.data.url,
      ) || imageNodes[0];
    const ref = p.assets.find((a) => a.id === refNode?.data.assetId);
    const prompt = [
      inline.text,
      node.data.operation === "angle" && node.data.angle
        ? `${node.data.angle.mode === "subject" ? "主体" : "摄像头"}旋转 ${node.data.angle.rotation}°，倾斜 ${node.data.angle.tilt}°，缩放 ${node.data.angle.zoom}%。`
        : "",

    ]
      .filter(Boolean)
      .join("\n");
    return {
      sources,
      resolved,
      roleImages,
      directSources,
      groups,
      imageNodes,
      ref,
      refNode,
      prompt,
      pendingSources,
      missingInline,
    };
  };
  const firstSizeReference = (input: ReturnType<typeof getInputs>) => {
    const first = input.roleImages.find(reference => reference.role !== 'mask')?.node || input.imageNodes[0];
    if (!first) return undefined;
    const asset = projectRef.current.assets.find(asset => asset.id === first.data.assetId);
    return { width: first.data.width ?? asset?.width ?? 0, height: first.data.height ?? asset?.height ?? 0 };
  };
  const angleNode = (id: string) => {
    const p = projectRef.current;
    const node = p.nodes.find((n) => n.id === id);
    const asset =
      p.assets.find((a) => a.id === node?.data.assetId) ||
      (node ? getInputs(node).ref : undefined);
    if (asset) onAngle(asset, id);
    else if (node?.data.url)
      onAngle(
        {
          id: node.data.assetId || uid(),
          name: node.data.label,
          url: node.data.url,
          width: node.data.width || 1024,
          height: node.data.height || 1024,
          version: 1,
          status: "draft",
          origin: "canvas",
          createdAt: new Date().toISOString(),
        },
        id,
      );
  };
  const executeNode = async (id: string, run: CanvasRun): Promise<boolean> => {
    let p = projectRef.current;
    let node = p.nodes.find((n) => n.id === id);
    if (!node || run.cancelled || run.projectId !== p.id) return false;
    const replay = run.replay?.nodeId === id ? run.replay : undefined;
    const visualInputs = replay?.visualInputs || snapshotCanvasVisualInputs(node.data);
    const operationId = replay?.operation || inferOperation(node.data);
    const definition = getOperation(operationId);
    const params = normalizeOperationParams(operationId, replay?.params || node.data.params);
    const input = getInputs(node);
    const originalInputPrompt = input.prompt;
    const originalInputImages = input.imageNodes.map(n => [n.id, n.data.url]);
    if (replay?.prompt !== undefined) input.prompt = replay.prompt;
    if (replay?.references) {
      input.resolved = { ports: Object.fromEntries(definition.inputs.map(role => [role.key, []])), errors: [] };
      input.roleImages = replay.references.map(reference => {
        const source = p.nodes.find(n => n.id === reference.nodeId);
        const asset = p.assets.find(a => a.id === reference.assetId);
        if (asset?.deletedAt || asset?.archivedAt) throw new Error('原生成参考图已归档或删除，请恢复后再试。');
        const refNode: StudioNode | undefined = asset ? { id: reference.nodeId, position: { x: 0, y: 0 }, data: { kind: 'image', label: asset.name, url: asset.url, assetId: asset.id, width: asset.width, height: asset.height } } : source;
        if (!refNode?.data.url) throw new Error('原生成参考图已不可用，请恢复参考图后再试。');
        input.resolved.ports[reference.role]?.push(refNode);
        return { node: refNode, role: reference.role };
      });
      input.imageNodes = input.roleImages.map(reference => reference.node);
      input.refNode = input.imageNodes[0];
      input.ref = p.assets.find(asset => asset.id === input.refNode?.data.assetId);
      input.pendingSources = [];
      input.groups = [];
      input.missingInline = [];
    }
    if (input.missingInline.length) throw new Error("行内引用的图片已不可用，请重新选择。");
    if (input.pendingSources.length) {
      onNotify(
        `请先运行上游节点：${input.pendingSources.map((source) => source.data.label).join("、")}。`,
      );
      return false;
    }
    if (input.imageNodes.some(n => n.data.assetId && p.assets.some(a => a.id === n.data.assetId && (a.deletedAt || a.archivedAt)))) throw new Error('参考图片已归档或移至回收站，请恢复后再运行。');
    const portErrors = validateNodePorts(replay ? { ...node, data: { ...node.data, operation: operationId, prompt: input.prompt } } : node, input.resolved);
    if (visualInputs.selectionMask) {
      if (input.resolved.ports.mask?.length) portErrors.push('请在接入蒙版和手绘选区中保留一种，避免选区冲突。');
      const sourceRole = operationId === 'migrate' ? 'target' : 'source';
      if (visualInputs.selectionMaskSourceId && !input.resolved.ports[sourceRole]?.some(n => n.id === visualInputs.selectionMaskSourceId))
        portErrors.push('选区对应的原图已更换，请重新绘制选区。');
      if (operationId === 'migrate' && input.resolved.ports.target.length > 1) portErrors.push('使用手绘选区时每次只能迁移到一张对应场景。');
    }
    if (portErrors.length) throw new Error(portErrors.join(' '));
    if (isUtilityOperation(operationId)) {
      try {
        const point = outputPosition(node, p.nodes, p.edges);
        const batchId = uid();
        let outputs: StudioNode[];
        if (operationId === "text-join") {
          const text = joinCanvasText(
            input.directSources
              .filter((source) => source.data.kind === "prompt")
              .map((source) => source.data.prompt),
            node.data.prompt || "",
            params,
          );
          if (!text) throw new Error("请连接文本节点，或填写需要拼接的内容。");
          outputs = [
            {
              id: uid(),
              type: "studio",
              position: point,
              data: {
                kind: "prompt",
                label: "拼接结果",
                prompt: text,
                outputBatchId: batchId,
              },
            },
          ];
        } else {
          const images = selectCanvasImages(
            operationId,
            input.imageNodes.filter((image) => !!image.data.url),
            node.data.primaryReferenceId,
          );
          if (!images.length) throw new Error("请先连接需要收集或筛选的图片。");
          const rowHeight =
            Math.max(
              ...images.map(
                (image) =>
                  (268 * (image.data.height || 1024)) /
                  (image.data.width || 1024),
              ),
            ) + 64;
          const columns = p.edges.some(
            (edge) =>
              edge.source === id &&
              ["generate", "detail"].includes(
                p.nodes.find((node) => node.id === edge.target)?.data.kind ||
                  "",
              ),
          )
            ? 1
            : 3;
          outputs = images.map((image, index) => ({
            id: uid(),
            type: "studio",
            position: {
              x: point.x + (index % columns) * 300,
              y: point.y + Math.floor(index / columns) * rowHeight,
            },
            data: {
              ...image.data,
              kind: "result",
              label: image.data.label,
              stale: false,
              outputBatchId: batchId,
              sourceOperation: operationId,
            },
          }));
        }
        history();
        outputs = placeOutputNodes(outputs, p.nodes);
        const patch = {
          nodes: [
            ...invalidateResults(p.nodes, p.edges, [id], false),
            ...outputs,
          ],
          edges: [
            ...p.edges,
            ...outputs.map((output) => ({
              id: uid(),
              source: id,
              target: output.id,
              type: "default",
            })),
          ],
        };
        projectRef.current = { ...p, ...patch };
        onChange(patch);
        onNotify(
          `${definition.label}完成，已输出 ${outputs.length} ${operationId === "text-join" ? "段文本" : "张图片"}。`,
        );
        return true;
      } catch (error) {
        onNotify(error instanceof Error ? error.message : "节点处理失败。");
        return false;
      }
    }
    let actualSize = resolveOperationSize({
      ...canvasNodeOutputSettings(node.data),
      ratio: node.data.ratio,
      width: node.data.width,
      height: node.data.height,
      prompt: input.prompt,
      reference: firstSizeReference(input),
      defaults: { width: p.defaultWidth, height: p.defaultHeight },
    });
    if (input.refNode && ['repair', 'retouch', 'compose', 'migrate', 'relight', 'cutout', 'layer-separate', 'upscale', 'outpaint'].includes(operationId)) {
      const base = (operationId === 'compose' ? input.resolved.ports.background?.[0] : operationId === 'migrate' ? input.resolved.ports.target?.[0] : input.refNode) || input.refNode;
      const width = base.data.width || actualSize.width, height = base.data.height || actualSize.height;
      const factor = operationId === 'upscale' ? Number(params.factor || 2) : operationId === 'outpaint' ? 1 + Number(params.expandPercent || 0) / 100 : 1;
      if (operationId !== 'outpaint' || !['ratio', 'custom'].includes(String(node.data.outputSizeMode)))
        actualSize = { width: Math.round(width * factor), height: Math.round(height * factor), source: 'original', sourceLabel: '输入图像素', conflict: false, warnings: [] };
    }
    if (replay?.size) actualSize = replay.size;
    if (isLocalImageOperation(operationId, params) || operationId === 'grid') {
      if (!input.refNode?.data.url) {
        onNotify("先连接一张图片，或在画布上选择图片再使用该工具。");
        return false;
      }
      if (definition.showSize && actualSize.conflict) {
        onNotify(actualSize.warnings.join("；") || "请检查输出尺寸。");
        return false;
      }
      try {
        const outputs: (LocalImageOutput & { parentId?: string })[] = [];
        const sources =
          node.data.batchMode === "first" ? [input.refNode] : input.imageNodes;
        if (operationId === 'grid') {
          const url = await composeGrid(sources.map(n => n.data.url!), params, actualSize.width, actualSize.height);
          outputs.push({ url, ...actualSize, label: '宫格排版', notice: '已完成本地宫格排版。', operation: 'resize', mimeType: 'image/png', aiGenerated: false, sourceRect: { x: 0, y: 0, width: actualSize.width, height: actualSize.height } });
        }
        for (const source of operationId === 'grid' ? [] : sources) {
          if (run.cancelled || projectRef.current.id !== run.projectId)
            return false;
          const targetSize =
            operationId === "resize"
              ? resolveOperationSize({
                  ...canvasNodeOutputSettings(node.data),
                  ratio: node.data.ratio,
                  width: node.data.width,
                  height: node.data.height,
                  prompt: input.prompt,
                  reference: {
                    width: source.data.width || 1024,
                    height: source.data.height || 1024,
                  },
                })
              : undefined;
          const processed = await runLocalImageOperation({
            operation: operationId,
            source: { url: source.data.url! },
            params,
            targetSize,
          });
          outputs.push(
            ...processed.map((output) => ({
              ...output,
              parentId: source.data.assetId,
            })),
          );
        }
        if (run.cancelled) return false;
        const current = projectRef.current;
        const target = current.nodes.find((n) => n.id === id);
        if (current.id !== p.id || !target) {
          onNotify("项目或节点已切换，本次处理结果未加入其他项目。");
          return false;
        }
        const changed =
          JSON.stringify(target.data) !== JSON.stringify(node.data) ||
          JSON.stringify(
            getInputs(target).imageNodes.map((n) => [n.id, n.data.url]),
          ) !== JSON.stringify(input.imageNodes.map((n) => [n.id, n.data.url]));
        history();
        const point = outputPosition(target, current.nodes, current.edges);
        const assets: Asset[] = outputs.map((output) => ({
          id: uid(),
          name: output.label,
          url: output.url,
          width: output.width,
          height: output.height,
          version: 1,
          status: "draft",
          origin: "canvas",
          parentId: output.parentId,
          createdAt: new Date().toISOString(),
        }));
        const outputBatchId = uid();
        const columns = current.edges.some(
          (edge) =>
            edge.source === id &&
            ["generate", "detail"].includes(
              current.nodes.find((node) => node.id === edge.target)?.data
                .kind || "",
            ),
        )
          ? 1
          : 3;
        const outputRowHeight =
          Math.max(
            ...assets.map((asset) => (268 * asset.height) / asset.width),
          ) + 64;
        const nodes: StudioNode[] = placeOutputNodes(
          assets.map((asset, index) => ({
            id: uid(),
            type: "studio",
            position: {
              x: point.x + (index % columns) * 300,
              y: point.y + Math.floor(index / columns) * outputRowHeight,
            },
            data: {
              kind: "result",
              label: asset.name,
              assetId: asset.id,
              url: asset.url,
              width: asset.width,
              height: asset.height,
              status: changed ? "输入已变化 · 历史结果" : "本地处理",
              stale: changed,
              sourceOperation: operationId,
              outputBatchId,
              params,
              inputImageIds: input.imageNodes.map((n) => n.id),
              inputAssetIds: input.imageNodes.map((n) => n.data.assetId),
            },
            selected: false,
          })),
          current.nodes,
        );
        const patch = {
          assets: [...current.assets, ...assets],
          nodes: [
            ...invalidateResults(current.nodes, current.edges, [id], false),
            ...nodes,
          ],
          edges: [
            ...current.edges,
            ...nodes.map((n) => ({
              id: uid(),
              source: id,
              target: n.id,
              type: "default",
            })),
          ],
        };
        projectRef.current = { ...current, ...patch };
        onChange(patch);
        if (!run.workflow && !node.data.sidebarSourceId) setSelectedId(id);
        onNotify(
          `${outputs[0].notice} 已保存 ${outputs.length} 张新图片，原图保留。`,
        );
        return !changed;
      } catch (error) {
        onNotify(error instanceof Error ? error.message : "本地图片处理失败。");
        return false;
      }
    }
    const imageOutput = isImageOperation(operationId);
    // An explicitly selected model must never silently fall back to another provider.
    const requestedModelId = replay?.modelId || node.data.modelId;
    const model = requestedModelId
      ? models.find((m) => m.id === requestedModelId)
      : selectCanvasModel(models, operationId, params);
    if (!model)
      throw new Error(
        "请选择已配置的真实模型；图片反推需要支持看图的文本模型。",
      );
    const { prompt, imageNodes, groups } = input;
    if (input.missingInline.length) throw new Error("行内引用的图片已不可用，请重新选择。");
    if (
      groups.some((group) => expandImageSources(p.nodes, [group]).length === 0)
    )
      throw new Error("连接的图片组还没有图片，请先添加图片。");
    if (imageOutput && actualSize.conflict)
      throw new Error("输出尺寸冲突或无效，请保留一个明确尺寸后运行。");
    if (
      imageNodes.some((source) =>
        isLegacyCanvasPreview(
          source.data,
          p.assets.find((a) => a.id === source.data.assetId),
        ),
      )
    )
      throw new Error(
        "连接的图片含旧版演示预览（带白边和演示文字）。请连接原图，或在旧结果下点击“从原图重新生成”。",
      );
    const resolution = replay?.resolution || node.data.resolution;
    const count = replay?.count || node.data.count || Number(params.count || 1);
    const language = replay?.language || node.data.language;
    const outputTarget: ImageOutputTarget = {
      size: actualSize,
      nativeBudget:
        model.imageAdapter === "evolink-gpt" && resolution === "4K"
          ? 8294400
          : undefined,
      count: plannedCanvasImageCount(operationId, count, input.roleImages),
      resolution:
        resolution === "1K" || resolution === "4K"
          ? resolution
          : "2K",
      nativeTier:
        (model.protocol === "gemini" ||
          usesApilioBanana(model) ||
          model.imageAdapter === "evolink-gemini" ||
          model.imageAdapter === "evolink-gpt") &&
        !["custom", "original"].includes(actualSize.source),
    };
    // Capture the actual combined prompt, not the mutable upstream draft.
    if (prompt.trim()) {
      const record = {
        id: uid(),
        text: prompt,
        createdAt: new Date().toISOString(),
        source: "executed" as const,
        nodeId: id,
        operation: operationId,
      };
      let nodes = recordNodePrompt(p.nodes, id, record);
      if (node.data.sidebarSourceId)
        nodes = recordNodePrompt(nodes, node.data.sidebarSourceId, record);
      p = { ...p, nodes };
      node = nodes.find((n) => n.id === id)!;
      projectRef.current = p;
      onChange({ nodes });
    }
    const reply = await requestCanvasModel(
      {
        project: p,
        operation: operationId,
        model,
        prompt,
        params,
        language,
        references: [ ...input.roleImages.map(({ node: n, role }) => ({ url: n.data.url!, name: n.data.label, role })),
          ...(operationId === 'angle' ? angleBackReference(visualInputs.angle) : []),
          ...(visualInputs.selectionMask ? [{ url: visualInputs.selectionMask, name: '手绘选区', role: 'mask' }] : []) ],
        plannerModel: selectCanvasModel(models, 'prompt-reverse'),
        count,
        resolution: !["custom", "original"].includes(actualSize.source)
          ? outputTarget.resolution
          : undefined,
        size: imageOutput ? actualSize : undefined,
        ...(actualSize.aspectRatio ? { aspectRatio: actualSize.aspectRatio } : {}),
      },
      run.controller.signal,
      (index, progress) => {
        if (!run.cancelled && projectRef.current.id === run.projectId)
          setGenerationProgress(
            generationKey("canvas", run.projectId, id, String(index)),
            progress,
          );
      },
    );
    const latest = projectRef.current;
    const currentNode = latest.nodes.find((n) => n.id === id);
    if (latest.id !== p.id || !currentNode) return false;
    const changed =
      JSON.stringify(currentNode.data) !== JSON.stringify(node.data) ||
      JSON.stringify(latest.edges.filter((e) => e.target === id)) !==
        JSON.stringify(p.edges.filter((e) => e.target === id)) ||
      getInputs(currentNode).prompt !== originalInputPrompt ||
      JSON.stringify(
        getInputs(currentNode).imageNodes.map((n) => [n.id, n.data.url]),
      ) !== JSON.stringify(originalInputImages);
    const outputAssets: Asset[] = reply.images.map((url, index) => ({
      id: uid(),
      name: `${node.data.label} · ${model.name} ${index + 1}`,
      ...(reply.layers ? { layers: reply.layers } : {}),
      url,
      width: 0,
      height: 0,
      version: 1,
      origin: "canvas",
      status: "pending",
      generatedByModelId: model.id,
      referenceAssetIds: imageNodes
        .map((n) => n.data.assetId)
        .filter((id): id is string => !!id),
      prompt,
      createdAt: new Date().toISOString(),
    }));
    const cacheErrors: string[] = [];
    await Promise.all(
      outputAssets.map(async (asset) => {
        try {
          asset.url = await cacheProjectImage(asset.url);
        } catch {
          cacheErrors.push(
            "原图未能保存到项目，已保留远程链接；请尽快保存原图。",
          );
        }
      }),
    );
    // Record decoded provider dimensions, never the requested dimensions as if they were verified.
    await Promise.all(
      outputAssets.map(
        (asset) =>
          new Promise<void>((resolve) => {
            const image = new window.Image();
            const timer = window.setTimeout(() => finish(), 10000);
            function finish() {
              window.clearTimeout(timer);
              image.onload = image.onerror = null;
              resolve();
            }
            image.onload = () => {
              asset.width = image.naturalWidth;
              asset.height = image.naturalHeight;
              finish();
            };
            image.onerror = finish;
            image.src = asset.url;
          }),
      ),
    );
    const fresh = projectRef.current;
    const liveNode = fresh.nodes.find((n) => n.id === id);
    if (fresh.id !== p.id || !liveNode) return false;
    if (outputAssets.some((asset) => !asset.width || !asset.height)) {
      reply.ok = false;
      reply.error =
        "接口返回了图片地址，但图片未能加载；已保留地址，请检查链接有效性。";
    }
    const outputIssues = imageOutput
      ? [
          ...new Set([
            ...cacheErrors,
            ...checkImageOutputs(outputAssets, outputTarget),
          ]),
        ]
      : [];
    if (outputIssues.length) {
      reply.ok = false;
      reply.error = [
        reply.error,
        ...outputIssues,
        "已保留原始返回图；未自动放大，也未自动重试。请检查模型支持的尺寸与接口设置。",
      ]
        .filter(Boolean)
        .join("；");
    }
    const incomplete = !reply.ok || run.cancelled;
    const stale =
      changed ||
      JSON.stringify(liveNode.data) !== JSON.stringify(currentNode.data) ||
      getInputs(liveNode).prompt !== originalInputPrompt ||
      JSON.stringify(
        getInputs(liveNode).imageNodes.map((n) => [n.id, n.data.url]),
      ) !== JSON.stringify(originalInputImages);
    const status = stale
      ? "输入已变化 · 历史结果"
      : incomplete
        ? "部分结果 · 流程未完成"
        : `模型返回 · ${formatLatency(reply.elapsedMs)}`;
    const batchId = uid();
    const position = outputPosition(liveNode, fresh.nodes, fresh.edges);
    const metadata = {
      promptHistory: node.data.promptHistory,
      outputBatchId: batchId,
      status,
      stale: stale || incomplete,
      generatedByModelId: model.id,
      latencyMs: reply.elapsedMs,
      inputImageIds: imageNodes.map((n) => n.id),
      inputImageCount: imageNodes.length,
      ...(imageOutput
        ? {
            requestedOutput: imageTargetLabel(outputTarget),
            requestedCount: outputTarget.count,
            returnedCount: outputAssets.length,
            outputWarning:
              outputIssues.join("；") || (reply.ok ? "" : reply.error),
            generatedAt: new Date().toISOString(),
          }
        : {}),
    };
    const outputs: StudioNode[] = imageOutput
      ? outputAssets.map((asset, index) => ({
          id: uid(),
          type: "studio",
          position: { x: position.x, y: position.y + index * 340 },
          data: {
            ...metadata,
            outputIndex: index + 1,
            kind: "result",
            prompt,
            generationPrompt: prompt,
            generationSettings: { operation: operationId, modelId: model.id, params: { ...params }, resolution, language, count, visualInputs, references: input.roleImages.map(({ node: source, role }) => ({ nodeId: source.id, role, assetId: source.data.assetId })) } satisfies CanvasGenerationSettings,
            label: asset.name,
            assetId: asset.id,
            url: asset.url,
            width: asset.width,
            height: asset.height,
          },
        }))
      : reply.text
        ? [
            {
              id: uid(),
              type: "studio",
              position,
              data: {
                ...metadata,
                kind: "prompt",
                label:
                  operationId === "angle-reference"
                    ? "角度提示词"
                    : operationId === "prompt-reverse"
                      ? "反推提示词"
                      : operationId === 'detail' ? '详情策划 · 待审核' : "修改后的提示词",
                prompt: reply.text,
                language: node.data.language,
              },
            },
          ]
        : [];
    if (reply.ok && reply.pages && !changed) {
      const imageModel = selectCanvasModel(models, 'generate');
      for (const [index, page] of reply.pages.entries()) outputs.push({
        id: uid(), type: 'studio', position: { x: position.x + 560, y: position.y + index * 650 },
        data: { kind: 'generate', operation: 'generate', label: `${index + 1}. ${page.title}`, prompt: page.prompt,
          modelId: imageModel?.id, params: createOperationParams('generate'), outputSizeMode: node.data.outputSizeMode,
          ratio: node.data.ratio, resolution: node.data.resolution, width: node.data.width, height: node.data.height,
          status: '策划完成 · 待确认生成' },
      });
    }
    const message = incomplete
      ? `${reply.error || "已停止请求"} · ${formatLatency(reply.elapsedMs)}`
      : stale
        ? "运行期间输入已变化，请重新运行；本次返回已保留。"
        : `${definition.label}完成 · ${model.name} · ${formatLatency(reply.elapsedMs)}${imageOutput ? ` · 实际返回 ${outputAssets.length} 张 ${outputAssets.map((a) => `${a.width} × ${a.height}`).join("、")} px` : ""}`;
    if (outputs.length) history();
    let baseNodes = outputs.length
      ? invalidateResults(fresh.nodes, fresh.edges, [id], false)
      : fresh.nodes;
    if (node.data.sidebarSourceId && reply.text && !stale && !incomplete) {
      baseNodes = recordNodePrompt(baseNodes, node.data.sidebarSourceId, {
        id: uid(),
        text: reply.text,
        createdAt: new Date().toISOString(),
        source: "saved",
        nodeId: outputs[0]?.id || id,
        operation: operationId,
      });
    }
    const patch = {
      assets: [...fresh.assets, ...outputAssets],
      nodes: [
        ...baseNodes.map((n) =>
          n.id === id
            ? {
                ...n,
                data: {
                  ...n.data,
                  executionMessage: message,
                  callDetails: reply.callDetails,
                  requestPrompt: reply.requestPrompt,
                  executionFailed: incomplete || stale,
                  latencyMs: reply.elapsedMs,
                },
              }
            : n,
        ),
        ...placeOutputNodes(outputs, fresh.nodes),
      ],
      edges: [
        ...fresh.edges,
        ...outputs.filter(n => n.data.kind !== 'generate').map((n) => ({ id: uid(), source: id, sourceHandle: outputHandle(outputKind(node.data)), target: n.id, type: 'default' })),
        ...outputs.filter(n => n.data.kind === 'generate').flatMap(n => imageNodes.filter(image => input.roleImages.some(r => r.node.id === image.id && r.role !== 'mask')).map(image => ({ id: uid(), source: image.id, target: n.id, targetHandle: inputHandle('reference'), type: 'default' }))),
      ],
    };
    projectRef.current = { ...fresh, ...patch };
    onChange(patch);
    if (!run.workflow && !node.data.sidebarSourceId) {
      setSelectedId(id);
      if (visible) requestAnimationFrame(() => requestAnimationFrame(() => { void flow.fitView({ nodes: [{id}, ...outputs.map(n => ({id:n.id}))], padding:0.22, maxZoom:0.95, duration:250 }); }));
    }
    onNotify(incomplete || stale ? message : '已生成');
    return !incomplete && !stale;
  };
  const executeTracked = async (id: string, run: CanvasRun) => {
    const node = projectRef.current.nodes.find((node) => node.id === id);
    if (!node || run.cancelled || projectRef.current.id !== run.projectId)
      return false;
    setRunStates((states) => ({ ...states, [id]: "running" }));
    const operation = run.replay?.operation || inferOperation(node.data);
    const imageRun = isImageOperation(operation);
    const input = getInputs(node);
    const count = plannedCanvasImageCount(operation,
      Number(run.replay?.count || node.data.count || node.data.params?.count || 1),
      run.replay?.references ?? input.roleImages,
    );
    const keys = Array.from({ length: imageRun ? count : 0 }, (_, index) =>
      generationKey("canvas", run.projectId, id, String(index)),
    );
    if (imageRun) {
      const p = projectRef.current;
      const size = run.replay?.size || resolveOperationSize({
        ...canvasNodeOutputSettings(node.data),
        ratio: node.data.ratio,
        width: node.data.width,
        height: node.data.height,
        prompt: input.prompt,
        reference: firstSizeReference(input),
      });
      const point = outputPosition(node, p.nodes, p.edges);
      keys.forEach((key) => setGenerationProgress(key, { stage: "queued" }));
      const cards: StudioNode[] = keys.map((key, index) => ({
        id: `progress-${key}`,
        type: "generationProgress",
        position: { x: point.x + index * 300, y: point.y },
        draggable: false,
        selectable: false,
        connectable: false,
        deletable: false,
        data: {
          kind: "result",
          label:
            count > 1
              ? `${node.data.label} · ${index + 1} / ${count}`
              : node.data.label,
          progressKey: key,
          generationSourceId: id,
          width: size.width,
          height: size.height,
        },
      }));
      setGenerationCards(placeOutputNodes(cards, p.nodes));
    }
    let ok = false;
    try {
      ok = await executeNode(id, run);
    } catch (error) {
      const message = error instanceof Error ? error.message : "节点运行失败。";
      const p = projectRef.current;
      if (p.id === run.projectId) {
        const nodes = p.nodes.map((n) =>
          n.id === id
            ? {
                ...n,
                data: {
                  ...n.data,
                  executionMessage: message,
                  executionFailed: true,
                },
              }
            : n,
        );
        projectRef.current = { ...p, nodes };
        onChange({ nodes });
      }
      onNotify(message);
    }
    if (projectRef.current.id === run.projectId) {
      const state = run.cancelled ? "stopped" : ok ? "success" : "error";
      setRunStates((states) => ({ ...states, [id]: state }));
      setRunLog((log) => [
        ...log.slice(-99),
        { id, label: node.data.label, state },
      ]);
    }
    keys.forEach((key) => setGenerationProgress(key));
    setGenerationCards([]);
    return ok;
  };
  const handledAngleRun = useRef<string | null>(null);
  useEffect(() => {
    if (!requestedRun || !visible || handledAngleRun.current === requestedRun.id || !project.nodes.some(n=>n.id===requestedRun.nodeId)) return;
    handledAngleRun.current = requestedRun.id;
    onRequestedRunHandled?.();
    void runNode(requestedRun.nodeId);
  }, [requestedRun?.id, visible, project.nodes]);
  const runNode = async (id: string, replay?: CanvasGenerationReplay) => {
    if (activeRun.current) return;
    const run: CanvasRun = {
      startedAt: Date.now(),
      cancelled: false,
      projectId: projectRef.current.id,
      replay,
      controller: new AbortController(),
    };
    activeRun.current = run;
    setRunBusy(true);
    try {
      await executeTracked(id, run);
    } finally {
      if (activeRun.current === run) {
        activeRun.current = null;
        setRunBusy(false);
      }
    }
  };
  const runWorkflow = async () => {
    if (activeRun.current) return;
    const p = projectRef.current;
    let order: string[];
    try {
      order = planCanvasWorkflow(
        p.nodes,
        p.edges,
        p.nodes.filter((node) => node.selected).map((node) => node.id),
      );
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "无法运行流程。");
      return;
    }
    if (!order.length) {
      onNotify("请选择功能节点或分组，或取消选择后运行整个画布。");
      return;
    }
    const run: CanvasRun = {
      startedAt: Date.now(),
      cancelled: false,
      projectId: p.id,
      workflow: true,
      controller: new AbortController(),
    };
    activeRun.current = run;
    setRunBusy(true);
    setRunLog([]);
    setWorkflowProgress({ done: 0, total: order.length });
    try {
      const result = await executeCanvasWorkflow(
        order,
        (id) => executeTracked(id, run),
        () => run.cancelled || projectRef.current.id !== run.projectId,
        (done) => setWorkflowProgress({ done, total: order.length }),
      );
      if (result.status === "blocked") {
        setLogOpen(true);
        onNotify("流程已暂停，请检查未完成的节点；已有结果保留。");
      }
    } finally {
      if (activeRun.current === run) {
        activeRun.current = null;
        setRunBusy(false);
      }
    }
  };
  useEffect(() => {
    if (runBusy || !visible) return;
    const timer = setTimeout(() => {
      if (activeRun.current) return;
      for (const node of projectRef.current.nodes) {
        if (
          inferOperation(node.data) !== "angle-reference" ||
          node.data.kind !== "generate"
        )
          continue;
        const input = getInputs(node);
        if (!input.imageNodes.length || input.pendingSources.length) continue;
        const model = node.data.modelId
          ? models.find((m) => m.id === node.data.modelId)
          : selectCanvasModel(models, "angle-reference");
        if (
          !model ||
          model.status === "demo" ||
          !model.baseUrl ||
          !model.modelId ||
          !supportsModelTask(model, 'vision')
        )
          continue;
        const sourceKey = JSON.stringify([
          model.id,
          node.data.prompt,
          node.data.params,
          node.data.language,
          input.imageNodes.map((n) => [n.id, n.data.assetId, n.data.url]),
        ]);
        let hash = 2166136261;
        for (let i = 0; i < sourceKey.length; i++)
          hash = Math.imul(hash ^ sourceKey.charCodeAt(i), 16777619);
        const key = (hash >>> 0).toString(16);
        if (node.data.angleReadKey === key) continue;
        // Record the input before dispatch so failures/restarts do not repeatedly charge.
        patchById(node.id, { angleReadKey: key });
        void runNode(node.id);
        break;
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [project.nodes, project.edges, project.id, models, runBusy, visible]);
  const saveNodeImage = async (id: string) => {
    const p = projectRef.current;
    const node = p.nodes.find((n) => n.id === id);
    if (!node?.data.url || savingImages.includes(id)) return;
    setSavingImages((ids) => [...ids, id]);
    try {
      const legacy = isLegacyCanvasPreview(
        node.data,
        p.assets.find((a) => a.id === node.data.assetId),
      );
      const result = await saveOriginalImage(
        node.data.url,
        `${legacy ? "旧版演示预览-" : ""}${node.data.label}`,
      );
      if (result.status === "saved")
        onNotify(`图片已保存到：${result.filePath}`);
      else if (result.status === "downloaded")
        onNotify("已发起原图下载，请查看浏览器下载记录。");
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : "保存图片失败，请重试。",
      );
    } finally {
      setSavingImages((ids) => ids.filter((value) => value !== id));
    }
  };
  const regenerateResult = (id: string) => {
    const p = projectRef.current;
    const producers = p.edges
      .filter((e) => e.target === id)
      .map((e) => p.nodes.find((n) => n.id === e.source))
      .filter(
        (n): n is StudioNode =>
          !!n &&
          n.data.kind === "generate" &&
          isImageOperation(inferOperation(n.data)),
      );
    if (producers.length !== 1) {
      onNotify("未找到唯一的原生成节点，请把原图连接到生成图片节点后运行。");
      return;
    }
    const result = p.nodes.find(node => node.id === id);
    if (result) void runNode(producers[0].id, replayCanvasResult(producers[0], result.data));
  };
  const removeSelected = useCallback(() => {
    const p = projectRef.current;
    const ids = groupDescendants(
      p.nodes,
      p.nodes.filter((n) => n.selected || n.id === selectedId).map((n) => n.id),
    );
    if (!ids.size && !p.edges.some((e) => e.selected)) return;
    const affectedRoots = [
      ...reachableNodes(p.edges, [...ids], p.nodes),
      ...p.edges
        .filter((e) => (ids.has(e.source) || e.selected) && !ids.has(e.target))
        .map((e) => e.target),
    ].filter((id) => !ids.has(id));
    const edges = p.edges.filter(
      (e) => !ids.has(e.source) && !ids.has(e.target) && !e.selected,
    );
    history();
    onChange({
      nodes: invalidateResults(
        p.nodes.filter((n) => !ids.has(n.id)),
        edges,
        affectedRoots,
      ),
      edges,
    });
    setSelectedId(null);
  }, [onChange, history, selectedId]);
  const selectionIds = () => {
    const ids = projectRef.current.nodes
      .filter((node) => node.selected)
      .map((node) => node.id);
    return ids.length ? ids : selected ? [selected.id] : [];
  };
  const insertFragment = (fragment: GraphFragment) => {
    if (!fragment.nodes.length) return;
    history();
    const p = projectRef.current;
    const patch = {
      nodes: [
        ...p.nodes.map((node) => ({ ...node, selected: false })),
        ...fragment.nodes,
      ],
      edges: [...p.edges, ...fragment.edges],
    };
    projectRef.current = { ...p, ...patch };
    onChange(patch);
    setSelectedId(
      fragment.nodes.find((node) => node.selected)?.id || fragment.nodes[0].id,
    );
    setNodeMenu(null);
  };
  const copySelection = () => {
    const p = projectRef.current;
    const fragment = captureSelection(p.nodes, p.edges, selectionIds());
    if (!fragment.nodes.length) return;
    setClipboard(fragment);
    pasteCount.current = 0;
    setNodeMenu(null);
    onNotify(
      `已复制 ${fragment.nodes.length} 个节点和内部连线，可在当前画布粘贴。`,
    );
  };
  const pasteSelection = () => {
    if (!clipboard) return;
    const offset = 64 * ++pasteCount.current;
    insertFragment(pasteFragment(clipboard, { x: offset, y: offset }));
  };
  const copySelectionFromMenu = async () => {
    if (!selectionIds().length) return;
    copySelection();
    try {
      const marker = "Twin Stars · 画布节点";
      if (window.studioDesktop?.clipboard)
        await window.studioDesktop.clipboard.writeText(marker);
      else await navigator.clipboard.writeText(marker);
    } catch {
      onNotify("节点已复制，可通过画布菜单粘贴。");
    }
  };
  const duplicate = () => {
    const p = projectRef.current;
    insertFragment(
      pasteFragment(captureSelection(p.nodes, p.edges, selectionIds())),
    );
  };
  const alignSelection = (axis: "left" | "top") => {
    history();
    onChange({
      nodes: alignNodes(projectRef.current.nodes, selectionIds(), axis),
    });
    setNodeMenu(null);
  };
  const focusNodes = (ids: string[]) => {
    const nodes = projectRef.current.nodes;
    const visible = ids.map((id) => {
      const node = nodes.find((item) => item.id === id);
      return node?.hidden && node.parentId ? node.parentId : id;
    });
    void flow.fitView({
      nodes: visible.map((id) => ({ id })),
      padding: 0.4,
      maxZoom: 1.1,
      duration: 300,
    });
  };
  const insertPreset = (id: string) => {
    const p = projectRef.current;
    const source = p.nodes.find(
      (node) => node.selected && (node.data.url || node.data.kind === "group"),
    );
    const point = source
      ? nodeWorldPosition(source, p.nodes)
      : menu
        ? { x: menu.flowX, y: menu.flowY }
        : flow.screenToFlowPosition({
            x: window.innerWidth / 2,
            y: window.innerHeight / 3,
          });
    const fragment = createPreset(id, point, models, source?.id);
    insertFragment(fragment);
    setMenu(null);
    setToolMenu(false);
    requestAnimationFrame(() =>
      focusNodes(fragment.nodes.map((node) => node.id)),
    );
  };
  const branchNode = (nodeId: string) => {
    const selected = projectRef.current.nodes.find((n) => n.id === nodeId);
    if (!selected) return;
    history();
    const id = uid();
    const position = nodeWorldPosition(selected, projectRef.current.nodes);
    onChange({
      nodes: [
        ...projectRef.current.nodes,
        {
          id,
          type: "studio",
          position: { x: position.x + 345, y: position.y },
          data: {
            kind: "generate",
            label: "细节修复",
            operation: "repair",
            params: createOperationParams("repair"),
            prompt: "保持产品结构、颜色和材质，修复画面细节。",
            modelId: models.find((m) => m.capabilities.includes("image"))?.id,
            sizeMode: "auto",
            resolution: "2K",
            language: project.language,
            locked: true,
          },
        },
      ],
      edges: [
        ...projectRef.current.edges,
        { id: uid(), source: selected.id, target: id, type: "default" },
      ],
    });
    setSelectedId(id);
  };
  const branch = () => {
    if (selected) branchNode(selected.id);
  };
  const groupSelected = () => {
    const p = projectRef.current;
    const nodes = p.nodes.filter((n) => n.selected && n.data.kind !== "group");
    if (!nodes.length) {
      createNode("group", "图片组");
      onNotify("已创建空图片组，将图片拖入组内；也可 Shift 多选图片后创建组。");
      return;
    }
    history();
    const worldNodes = nodes.map((n) => ({
      ...n,
      position: nodeWorldPosition(n, p.nodes),
    }));
    const x = Math.min(...worldNodes.map((n) => n.position.x)) - 26;
    const y = Math.min(...worldNodes.map((n) => n.position.y)) - 50;
    const width =
      Math.max(
        ...worldNodes.map((n) => n.position.x + (n.measured?.width || 268)),
      ) -
      x +
      26;
    const height =
      Math.max(
        ...worldNodes.map((n) => n.position.y + (n.measured?.height || 320)),
      ) -
      y +
      26;
    const id = uid();
    const ids = new Set(nodes.map((n) => n.id));
    const group: StudioNode = {
      id,
      type: "studio",
      selected: true,
      position: { x, y },
      style: { width, height },
      data: { kind: "group", label: "图片组" },
    };
    onChange({
      nodes: invalidateResults(
        [
          group,
          ...p.nodes.map((n) =>
            ids.has(n.id)
              ? {
                  ...n,
                  parentId: id,
                  extent: undefined,
                  hidden: false,
                  position: {
                    x: nodeWorldPosition(n, p.nodes).x - x,
                    y: nodeWorldPosition(n, p.nodes).y - y,
                  },
                  selected: false,
                }
              : n,
          ),
        ],
        p.edges,
        nodes.map((n) => n.parentId).filter(Boolean) as string[],
      ),
    });
    setSelectedId(id);
  };
  const attachToGroup = (node: StudioNode) => {
    if (node.data.kind !== "image" && node.data.kind !== "result") return;
    const p = projectRef.current;
    const world = nodeWorldPosition(node, p.nodes);
    const center = {
      x: world.x + (node.measured?.width || 268) / 2,
      y: world.y + (node.measured?.height || 300) / 2,
    };
    const target = p.nodes
      .filter((n) => n.data.kind === "group" && !n.data.collapsed)
      .find((group) => {
        const pos = nodeWorldPosition(group, p.nodes);
        return (
          center.x > pos.x &&
          center.x <
            pos.x +
              Number(group.style?.width || group.measured?.width || 650) &&
          center.y > pos.y + 40 &&
          center.y <
            pos.y + Number(group.style?.height || group.measured?.height || 420)
        );
      });
    if (target?.id === node.parentId || (!target && !node.parentId)) return;
    if (target && reachableNodes(p.edges, [target.id], p.nodes).has(node.id)) {
      onNotify("这张图片是该组的下游结果，加入会形成循环，已保留原归属。");
      return;
    }
    const targetPos = target
      ? nodeWorldPosition(target, p.nodes)
      : { x: 0, y: 0 };
    const nodes = p.nodes.map((n) =>
      n.id === node.id
        ? {
            ...n,
            parentId: target?.id,
            extent: undefined,
            position: { x: world.x - targetPos.x, y: world.y - targetPos.y },
            hidden: false,
          }
        : n,
    );
    onChange({
      nodes: invalidateResults(
        nodes,
        p.edges,
        [node.parentId, target?.id].filter(Boolean) as string[],
      ),
    });
    if (target)
      onNotify(`已加入「${target.data.label}」，组输出将包含这张图片。`);
  };
  const ungroupSelected = () => {
    if (!selected || selected.data.kind !== "group") return;
    history();
    const p = projectRef.current;
    const images = expandImageSources(p.nodes, [selected]);
    const outgoing = p.edges.filter((e) => e.source === selected.id);
    let edges = p.edges.filter(
      (e) => e.source !== selected.id && e.target !== selected.id,
    );
    for (const edge of outgoing)
      for (const image of images)
        if (
          !edges.some((e) => e.source === image.id && e.target === edge.target)
        )
          edges.push({
            ...edge,
            id: uid(),
            source: image.id,
            sourceHandle: undefined,
            type: "default",
          });
    const nodes = p.nodes
      .filter((n) => n.id !== selected.id)
      .map((n) =>
        n.parentId === selected.id
          ? {
              ...n,
              parentId: undefined,
              extent: undefined,
              hidden: false,
              position: nodeWorldPosition(n, p.nodes),
            }
          : n,
      );
    onChange({
      nodes: invalidateResults(
        nodes,
        edges,
        outgoing.map((e) => e.target),
      ),
      edges,
    });
    setSelectedId(null);
    onNotify("已解除分组，原组输出已展开为所有图片的连接。");
  };
  const toggleGroup = (id: string) => {
    const p = projectRef.current;
    const group = p.nodes.find((n) => n.id === id);
    if (!group) return;
    history();
    const collapsed = !group.data.collapsed;
    onChange({
      nodes: p.nodes.map((n) =>
        n.id === id
          ? {
              ...n,
              style: {
                ...n.style,
                width: collapsed ? 280 : Number(n.data.expandedWidth) || 650,
                height: collapsed ? 78 : Number(n.data.expandedHeight) || 480,
              },
              data: {
                ...n.data,
                collapsed,
                expandedWidth: collapsed
                  ? Number(n.style?.width) || n.measured?.width || 650
                  : n.data.expandedWidth,
                expandedHeight: collapsed
                  ? Number(n.style?.height) || n.measured?.height || 480
                  : n.data.expandedHeight,
              },
            }
          : n.parentId === id
            ? { ...n, hidden: collapsed }
            : n,
      ),
    });
  };
  const arrange = () => {
    history();
    onChange({
      nodes: layoutGraph(
        projectRef.current.nodes,
        projectRef.current.edges,
        selectionCount > 1 ? selectionIds() : [],
      ),
    });
    requestAnimationFrame(() => flow.fitView({ padding: 0.18, duration: 350 }));
  };
  useEffect(() => {
    if (!visible) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.key === "Escape" &&
        nodeSidebarOpen &&
        !document.querySelector(
          ".editor-overlay,.modal-backdrop,.ma-backdrop,.cf-output-panel,.cf-model-menu",
        )
      ) {
        e.preventDefault();
        setNodeSidebarOpen(false);
        return;
      }
      if (
        document.querySelector(
          ".editor-overlay,.modal-backdrop,.ma-backdrop",
        ) ||
        target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
      const key = e.key.toLowerCase(),
        command = e.ctrlKey || e.metaKey;
      if (!command && key === 'v') { setHandTool(false); e.preventDefault(); }
      // Copy/paste must reach the native clipboard events, including image bytes.
      if (command && ["a", "d", "g", "y", "f", "k"].includes(key)) {
        e.preventDefault();
        if (key === "d") duplicate();
        if (key === "g") e.shiftKey ? ungroupSelected() : groupSelected();
        if (key === "y") redo();
        if (key === "f") setNavigatorOpen((value) => !value);
        if (key === "k") {
          setMenu(null);
          setPaletteTab("nodes");
          setToolMenu((value) => !value);
        }
        if (key === "a") {
          const p = projectRef.current;
          const nodes = p.nodes.map((node) => ({
            ...node,
            selected: !node.hidden,
          }));
          projectRef.current = { ...p, nodes };
          onChange({ nodes });
          setSelectedId(nodes.find((node) => node.selected)?.id || null);
        }
      }
      if (!command && key === "f")
        focusNodes(
          selectionIds().length
            ? selectionIds()
            : projectRef.current.nodes.map((node) => node.id),
        );
      if (!command && key === "m") setShowMinimap((value) => !value);
      if (key === "?") setShowShortcuts((value) => !value);
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
      }
      if (e.key === "Escape") {
        setMenu(null);
        setToolMenu(false);
        setNodeMenu(null);
        setNavigatorOpen(false);
        setShowShortcuts(false);
        const p = projectRef.current;
        const nodes = p.nodes.map((node) => ({ ...node, selected: false })),
          edges = p.edges.map((edge) => ({ ...edge, selected: false }));
        projectRef.current = { ...p, nodes, edges };
        onChange({ nodes, edges });
        setSelectedId(null);
      }
    };
    const clipboardEditable = (event: Event) =>
      (event.target as HTMLElement)?.closest?.(
        "input,textarea,select,[contenteditable]",
      ) ||
      document.querySelector(".editor-overlay,.modal-backdrop,.ma-backdrop");
    const onCopy = (event: ClipboardEvent) => {
      if (clipboardEditable(event) || !selectionIds().length) return;
      event.preventDefault();
      copySelection();
      event.clipboardData?.setData("text/plain", "Twin Stars · 画布节点");
    };
    const onPaste = (event: ClipboardEvent) => {
      if (clipboardEditable(event) || !event.clipboardData) return;
      const data = event.clipboardData;
      const files = Array.from(data.files).filter((file) =>
        file.type.startsWith("image/"),
      );
      // Some applications expose copied screenshots through items, not files.
      const images = files.length
        ? files
        : Array.from(data.items)
            .filter(
              (item) => item.kind === "file" && item.type.startsWith("image/"),
            )
            .map((item) => item.getAsFile())
            .filter((file): file is File => !!file);
      if (images.length) {
        event.preventDefault();
        void importImages(images);
      } else if (
        clipboard &&
        data.getData("text/plain") === "Twin Stars · 画布节点"
      ) {
        event.preventDefault();
        pasteSelection();
      }
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("copy", onCopy);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("paste", onPaste);
    };
  });
  const onConnect = (connection: Connection) => {
    connectionCommittedRef.current = true;
    const p = projectRef.current;
    if (
      connection.source === connection.target ||
      reachableNodes(p.edges, [connection.target], p.nodes).has(
        connection.source,
      )
    ) {
      onNotify("节点不能连接自身或形成循环，请保持从输入到结果的单向流程。");
      return;
    }
    if (
      !p.nodes.some((n) => n.id === connection.source) ||
      !p.nodes.some((n) => n.id === connection.target)
    )
      return;
    if (
      p.edges.some(
        (e) =>
          e.source === connection.source &&
          e.target === connection.target &&
          e.sourceHandle === connection.sourceHandle &&
          e.targetHandle === connection.targetHandle,
      )
    )
      return;
    const issue = connectionPortIssue(p.nodes, p.edges, connection.source, connection.target, connection.targetHandle);
    if (issue) { onNotify(issue); return; }
    history();
    const edges = addEdge(
      { ...connection, id: uid(), type: "default" },
      p.edges,
    );
    onChange({
      edges,
      nodes: invalidateResults(p.nodes, edges, [connection.target]),
    });
  };
  const onReconnect = (edge: Edge, connection: Connection) => {
    connectionCommittedRef.current = true;
    const p = projectRef.current;
    const remaining = p.edges.filter((e) => e.id !== edge.id);
    const issue = connectionPortIssue(p.nodes, remaining, connection.source, connection.target, connection.targetHandle);
    if (issue) { onNotify(issue); return; }
    if (
      connection.source === connection.target ||
      reachableNodes(remaining, [connection.target], p.nodes).has(
        connection.source,
      )
    ) {
      onNotify("这次换线会形成循环，已保留原连接。");
      return;
    }
    if (
      remaining.some(
        (e) => e.source === connection.source && e.target === connection.target,
      )
    ) {
      onNotify("这两个节点已经连接，已保留原连接。");
      return;
    }
    history();
    const edges = p.edges.map((e) =>
      e.id === edge.id ? { ...e, ...connection } : e,
    );
    onChange({
      edges,
      nodes: invalidateResults(p.nodes, edges, [
        edge.target,
        connection.target,
      ]),
    });
  };
  const connectionForCard = (
    drag: ConnectionDrag,
    cardId: string,
  ): Connection => {
    const p = projectRef.current;
    const source = drag.handleType === "source" ? drag.nodeId : cardId;
    return {
      source,
      target: drag.handleType === "source" ? cardId : drag.nodeId,
      sourceHandle:
        drag.handleType === "source"
          ? drag.handleId
          : p.nodes.find((n) => n.id === cardId)?.data.kind === "group"
            ? "group-output"
            : null,
      targetHandle: drag.handleType === "target" ? drag.handleId : null,
    };
  };
  const endConnectionDrag = (event: MouseEvent | TouchEvent) => {
    const drag = connectionDragRef.current;
    connectionDragRef.current = null;
    setConnectionDrag(null);
    setConnectionTargetId(null);
    if (!drag || connectionCommittedRef.current) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point) return;
    const element = document.elementFromPoint(
      point.clientX,
      point.clientY,
    ) as HTMLElement | null;
    const cardId = element
      ?.closest(".react-flow__node")
      ?.getAttribute("data-id");
    const p = projectRef.current;
    if (cardId) {
      const connection = connectionForCard(drag, cardId);
      if (
        !canConnectCards(
          p.nodes,
          p.edges,
          connection.source,
          connection.target,
          drag.reconnectId,
        )
      ) {
        onNotify(
          "此卡片不能连接：请避开自身、重复连接、图片组输入与循环依赖。",
        );
        return;
      }
      if (drag.reconnectId) {
        const edge = p.edges.find((e) => e.id === drag.reconnectId);
        if (edge) onReconnect(edge, connection);
      } else onConnect(connection);
      return;
    }
    if (drag.reconnectId || !element?.classList.contains("react-flow__pane"))
      return;
    const pos = flow.screenToFlowPosition({
      x: point.clientX,
      y: point.clientY,
    });
    setToolMenu(false);
    setMenu({
      x: point.clientX,
      y: point.clientY,
      flowX: pos.x,
      flowY: pos.y,
      ...(drag.handleType === "source"
        ? { sourceId: drag.nodeId, sourceHandle: drag.handleId }
        : { targetId: drag.nodeId, targetHandle: drag.handleId }),
    });
  };
  useEffect(() => {
    if (!visible || !connectionDrag) return;
    const highlight = (event: MouseEvent) => {
      const element = document.elementFromPoint(
        event.clientX,
        event.clientY,
      ) as HTMLElement | null;
      const cardId = element
        ?.closest(".react-flow__node")
        ?.getAttribute("data-id");
      const p = projectRef.current;
      if (!cardId) {
        setConnectionTargetId(null);
        return;
      }
      const connection = connectionForCard(connectionDrag, cardId);
      setConnectionTargetId(
        canConnectCards(
          p.nodes,
          p.edges,
          connection.source,
          connection.target,
          connectionDrag.reconnectId,
        )
          ? cardId
          : null,
      );
    };
    window.addEventListener("mousemove", highlight, true);
    return () => window.removeEventListener("mousemove", highlight, true);
  }, [connectionDrag, visible]);
  const onNodesChange = (changes: NodeChange<StudioNode>[]) => {
    const p = projectRef.current;
    // Progress cards are transient UI, never saved or added to undo history.
    const idsInProject = new Set(p.nodes.map((n) => n.id));
    changes = changes.filter(
      (change) => change.type !== "add" && idsInProject.has(change.id),
    );
    if (!changes.length) return;
    const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
    if (!removed.length) {
      const nodes = applyNodeChanges(changes, p.nodes);
      // React Flow can emit selection and measurement batches before React renders.
      // Keep subsequent batches based on the latest controlled graph.
      projectRef.current = { ...p, nodes };
      if (nodeDragging.current) {
        const positions = changes.filter(change => change.type === "position");
        if (positions.length) setDragPositions(previous => {
          const next = { ...previous };
          for (const change of positions) {
            const node = nodes.find(node => node.id === change.id);
            if (node) next[node.id] = { position: node.position, dragging: node.dragging };
          }
          return next;
        });
        // Measurements and selection changes still belong to the canonical graph.
        if (changes.some(change => change.type !== "position")) onChange({ nodes });
      } else onChange({ nodes });
      return;
    }
    history();
    const ids = groupDescendants(p.nodes, removed);
    const roots = [...reachableNodes(p.edges, [...ids], p.nodes)].filter(
      (id) => !ids.has(id),
    );
    const edges = p.edges.filter(
      (e) => !ids.has(e.source) && !ids.has(e.target),
    );
    onChange({
      nodes: invalidateResults(
        applyNodeChanges(changes, p.nodes).filter((n) => !ids.has(n.id)),
        edges,
        roots,
      ),
      edges,
    });
  };
  const onEdgesChange = (changes: EdgeChange[]) => {
    const p = projectRef.current;
    const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
    const roots = p.edges
      .filter((e) => removed.includes(e.id))
      .map((e) => e.target);
    const edges = applyEdgeChanges(changes, p.edges);
    if (removed.length) history();
    const patch = {
      edges,
      ...(removed.length
        ? { nodes: invalidateResults(p.nodes, edges, roots) }
        : {}),
    };
    projectRef.current = { ...p, ...patch };
    onChange(patch);
  };
  const inputs = selected ? getInputs(selected) : null;
  const editingOperation =
    selected && ["generate", "detail"].includes(selected.data.kind)
      ? selected
      : undefined;
  const activeOperation = editingOperation
    ? inferOperation(editingOperation.data)
    : draftOperation;
  const selectedSources = project.nodes.filter(
    (n) => n.selected && !n.parentId,
  );
  const composerSources = editingOperation
    ? inputs?.imageNodes || []
    : draftReferenceIds !== null
      ? project.nodes.filter((node) => draftReferenceIds.includes(node.id))
      : expandImageSources(
          project.nodes,
          selectedSources.length ? selectedSources : selected ? [selected] : [],
        );
  const composerRefs = composerSources
    .map(
      (n) =>
        project.assets.find((a) => a.id === n.data.assetId) ||
        (n.data.url
          ? ({
              id: n.data.assetId || n.id,
              name: n.data.label,
              url: n.data.url,
              width: n.data.width || 1024,
              height: n.data.height || 1024,
              version: 1,
              status: "source",
              origin: "canvas",
              createdAt: "",
            } as Asset)
          : undefined),
    )
    .filter(Boolean) as Asset[];
  const composerValue: CanvasComposerValue = editingOperation
    ? {
        prompt: editingOperation.data.prompt || "",
        modelId: editingOperation.data.modelId || selectCanvasModel(models, activeOperation, editingOperation.data.params)?.id || "",
        ...canvasNodeOutputSettings(editingOperation.data),
        ratio: editingOperation.data.ratio || "1:1",
        width: editingOperation.data.width || 1024,
        height: editingOperation.data.height || 1024,
        language: editingOperation.data.language || project.language,
        count:
          editingOperation.data.count ||
          Number(editingOperation.data.params?.count) ||
          1,
        params: {
          ...createOperationParams(activeOperation),
          ...editingOperation.data.params,
        },
        primaryReferenceId: composerSources.find(
          (n) => n.id === editingOperation.data.primaryReferenceId,
        )?.data.assetId,
      }
    : {
        ...draft,
        primaryReferenceId: composerRefs.some(
          (a) => a.id === draft.primaryReferenceId,
        )
          ? draft.primaryReferenceId
          : composerRefs[0]?.id,
      };
  const firstInline = compileInline(composerValue.prompt).images[0];
  const composerMain = composerRefs.find(a => a.id === firstInline) || project.assets.find(a => a.id === firstInline) || composerRefs[0];
  const composerSize = resolveOperationSize({
    ...composerValue,
    prompt: editingOperation ? inputs?.prompt : composerValue.prompt,
    reference: editingOperation && inputs ? firstSizeReference(inputs) : composerMain,
    defaults: { width: project.defaultWidth, height: project.defaultHeight },
  });
  const toNodeData = (value: CanvasComposerValue): Partial<CanvasNodeData> => ({
    ...value,
    sizeMode: value.sizeMode === "custom" ? "manual" : "auto",
    outputSizeMode: value.sizeMode,
    primaryReferenceId: composerSources.find(
      (n) =>
        n.data.assetId === value.primaryReferenceId ||
        n.id === value.primaryReferenceId,
    )?.id,
  });
  const changeComposer = (patch: Partial<CanvasComposerValue>) => {
    if (editingOperation)
      patchById(
        editingOperation.id,
        toNodeData({ ...composerValue, ...patch }),
      );
    else setDraft((current) => ({ ...current, ...patch }));
  };
  const changeOperation = (operation: OperationId) => {
    if (!isAvailableOperation(operation)) return;
    const params = createOperationParams(operation);
    const modelId = selectCanvasModel(models, operation, params)?.id || "";
    if (editingOperation) {
      history();
      patchById(editingOperation.id, {
        operation,
        label: getOperation(operation).label,
        kind: operation === "detail" ? "detail" : "generate",
        params,
        modelId,
        count: Number(params.count) || 1,
      });
    } else {
      setDraftOperation(operation);
      setDraft((current) => ({
        ...current,
        params,
        modelId,
        count: Number(params.count) || 1,
      }));
    }
  };
  const submitComposer = () => {
    if (editingOperation) {
      void runNode(editingOperation.id);
      return;
    }
    const sources =
      draftReferenceIds !== null
        ? project.nodes.filter((node) => draftReferenceIds.includes(node.id))
        : selectedSources.length
          ? selectedSources
          : selected
            ? [selected]
            : [];
    const id = createNode(
      activeOperation === "detail" ? "detail" : "generate",
      getOperation(activeOperation).label,
      composerValue.prompt,
      {
        ...toNodeData(composerValue),
        operation: activeOperation,
        attachmentIds: draftAttachments,
      },
      sources.map((n) => n.id),
    );
    if (id) void runNode(id);
    setDraftReferenceIds(null);
  };
  const openReferences = (target: string, role?: string) => {
    referenceRole.current = role;
    const node = projectRef.current.nodes.find((node) => node.id === target);
    setReferenceSelection(
      node
        ? (role ? getInputs(node).resolved.ports[role] || [] : getInputs(node).imageNodes).map((node) => node.id)
        : composerSources.map((node) => node.id),
    );
    setReferenceTarget(target);
  };
  const commitReferences = () => {
    if (!referenceTarget) return;
    if (referenceTarget === "draft") {
      setDraftReferenceIds(referenceSelection);
      setReferenceTarget(null);
      return;
    }
    const p = projectRef.current,
      node = p.nodes.find((node) => node.id === referenceTarget);
    if (!node) {
      setReferenceTarget(null);
      return;
    }
    const retained = p.edges.filter(
      (edge) =>
        edge.target !== node.id ||
        (referenceRole.current ? edge.targetHandle !== inputHandle(referenceRole.current) :
        !p.nodes.some(
          (source) =>
            source.id === edge.source &&
            (source.data.url || source.data.kind === "group"),
        )),
    );
    const valid = referenceSelection.filter((source) =>
      canConnectCards(p.nodes, retained, source, node.id, undefined, referenceRole.current ? inputHandle(referenceRole.current) : undefined),
    );
    const edges = [
      ...retained,
      ...valid.map((source) => ({
        id: uid(),
        source,
        target: node.id,
        targetHandle: referenceRole.current ? inputHandle(referenceRole.current) : undefined,
        type: "default",
      })),
    ];
    const errors = resolveNodePorts(p.nodes, edges, node).errors;
    if (errors.length) { onNotify(errors.join(' ')); return; }
    history();
    const nodes = invalidateResults(p.nodes, edges, [node.id], false);
    projectRef.current = { ...p, edges, nodes };
    onChange({ edges, nodes });
    setReferenceTarget(null);
  };
  const createTranslation = (
    nodeId: string | undefined,
    language: string,
    promptOverride?: string,
  ) => {
    const p = projectRef.current,
      node = p.nodes.find((node) => node.id === nodeId);
    const prompt = promptOverride ?? node?.data.prompt ?? "";
    if (!prompt.trim()) {
      onNotify("先填写需要翻译的提示词。");
      return;
    }
    const point = node
      ? nodeWorldPosition(node, p.nodes)
      : flow.screenToFlowPosition({ x: window.innerWidth / 2, y: 250 });
    const text: StudioNode =
      node?.data.kind === "prompt"
        ? node
        : {
            id: uid(),
            type: "studio",
            position: { x: point.x, y: point.y + 300 },
            data: { kind: "prompt", label: "翻译原文", prompt },
          };
    const task: StudioNode = {
      id: uid(),
      type: "studio",
      position: { x: text.position.x + 360, y: text.position.y },
      data: {
        kind: "generate",
        operation: "prompt-edit",
        label: "提示词翻译",
        prompt,
        language,
        params: {
          ...createOperationParams("prompt-edit"),
          editMode: "translate",
        },
        modelId: selectCanvasModel(models, "prompt-edit")?.id,
        status: "待执行",
      },
      selected: true,
    };
    history();
    const patch = {
      nodes: [
        ...p.nodes.map((n) => ({ ...n, selected: false })),
        ...(text === node ? [] : [text]),
        task,
      ],
      edges: [
        ...p.edges,
        { id: uid(), source: text.id, target: task.id, type: "default" },
      ],
    };
    projectRef.current = { ...p, ...patch };
    onChange(patch);
    setSelectedId(task.id);
    onNotify(`已创建翻译为 ${language} 的任务，原文保留；当前未调用推理模型。`);
  };
  const importAttachments = async (files: File[]) => {
    const projectId = projectRef.current.id;
    const textFiles = files.filter(isCanvasTextFile);
    if (!files.length || projectRef.current.id !== projectId) return;
    try {
      const canvasId = projectRef.current.activeCanvasId;
      const operationId = editingOperation?.id;
      const { documents, warnings } = await attachmentUploads.upload(files);
      const p = projectRef.current;
      if (p.id !== projectId || p.activeCanvasId !== canvasId) { onNotify('范围已切换，原件保留在原项目；未挂接到其他画布。'); return; }
      if (textFiles.length) await importCanvasFiles(textFiles, undefined, operationId);
      if (projectRef.current.id !== projectId || projectRef.current.activeCanvasId !== canvasId) return;
      if (operationId && !projectRef.current.nodes.some(node=>node.id===operationId)) { onNotify('原操作节点已移除，原件保留在项目资料中，未挂接其他节点。'); return; }
      const ids = documents.filter(doc => !textFiles.some(file=>file.name===doc.name && file.type===doc.type)).map((d) => d.id);
      if (operationId && p.nodes.some(node=>node.id===operationId))
        patchById(operationId, {
          attachmentIds: [
            ...(p.nodes.find(node=>node.id===operationId)?.data.attachmentIds || []),
            ...ids,
          ],
        });
      else setDraftAttachments((current) => [...current, ...ids]);
      onNotify(`已本地保存 ${documents.length} 份附件。${warnings.join("；")}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "附件保存失败。");
    }
  };
  const saveSidebarPrompt = () => {
    const p = projectRef.current;
    const node = p.nodes.find((n) => n.id === sidebarNode?.id);
    if (!node) return;
    const nodes = recordNodePrompt(p.nodes, node.id, {
      id: uid(),
      text: nodePrompt(node, p),
      createdAt: new Date().toISOString(),
      source: "saved",
      nodeId: node.id,
    });
    projectRef.current = { ...p, nodes };
    onChange({ nodes });
  };
  const focusSidebarNode = (id: string) => {
    const p = projectRef.current;
    const node = p.nodes.find((n) => n.id === id);
    if (!node) return;
    const select = () => {
      const current = projectRef.current;
      const nodes = current.nodes.map((n) =>
        n.selected === (n.id === id) ? n : { ...n, selected: n.id === id },
      );
      projectRef.current = { ...current, nodes };
      onChange({ nodes });
      setSelectedId(id);
      const node = nodes.find(item => item.id === id);
      setNodeSidebarOpen(!!node && hasNodeSidebar(node.data));
      setInspectorOpen(false);
      focusNodes([id]);
    };
    if (node.hidden && node.parentId) {
      toggleGroup(node.parentId);
      requestAnimationFrame(select);
    } else select();
  };
  const createSidebarTask = ({
    operation,
    data = {},
    sourceIds,
    run = true,
  }: SidebarTask) => {
    if (activeRun.current || !sidebarNode || !isAvailableOperation(operation))
      return;
    const p = projectRef.current;
    const source = p.nodes.find((n) => n.id === sidebarNode.id);
    if (!source) return;
    const ids = sourceIds || [source.id];
    if (ids.some((id) => !p.nodes.some((n) => n.id === id))) {
      onNotify("输入节点已移除，请重新选择。");
      return;
    }
    const definition = getOperation(operation);
    const point = nodeWorldPosition(source, p.nodes);
    const task: StudioNode = {
      id: uid(),
      type: "studio",
      position: { x: point.x + 380, y: point.y },
      selected: !run,
      data: {
        kind: "generate",
        label: definition.label,
        operation,
        params: createOperationParams(operation),
        prompt: "",
        modelId: selectCanvasModel(models, operation)?.id,
        language: p.language,
        width: source.data.width || 1024,
        height: source.data.height || 1024,
        sizeMode: "auto",
        outputSizeMode: "auto",
        count: 1,
        resolution: "2K",
        ...data,
        sidebarSourceId: source.id,
      },
    };
    history();
    const placed = placeOutputNodes([task], p.nodes);
    const nodes = [
      ...(run
        ? p.nodes
        : p.nodes.map((n) => (n.selected ? { ...n, selected: false } : n))),
      ...placed,
    ];
    const edges = [
      ...p.edges,
      ...ids.map((id) => ({
        id: uid(),
        source: id,
        target: task.id,
        type: "default",
      })),
    ];
    projectRef.current = { ...p, nodes, edges };
    onChange({ nodes, edges });
    if (run) void runNode(task.id);
    else {
      setSelectedId(task.id);
      setNodeSidebarOpen(false);
      focusNodes([task.id]);
    }
  };
  const sidebarInputs =
    sidebarNode && nodeSidebarOpen ? getInputs(sidebarNode) : null;
  const selectionCount = project.nodes.filter((node) => node.selected).length;
  const renderCanvas = useMemo(() => createCanvasRenderer(), []);
  const renderedProjectNodes = renderCanvas({
    nodes: project.nodes,
    edges: project.edges,
    assets: project.assets,
    runStates,
    connectionTargetId,
    getInputs,
    groupImages: (node) => expandImageSources(project.nodes, [node]),
  });
  const renderedNodes = useMemo(
    () =>
      generationCards.length
        ? [...renderedProjectNodes, ...generationCards]
        : renderedProjectNodes,
    [renderedProjectNodes, generationCards],
  );
  const renderedEdges = useMemo(
    () =>
      [...visibleCanvasEdges(project.nodes, project.edges), ...generationProgressEdges(project.nodes, generationCards)].map((edge) => ({
        ...edge,
        type: "default",
        interactionWidth: 20,
        style: { ...edge.style, stroke: "#858585", strokeWidth: 1.4 },
      })),
    [project.edges, project.nodes, generationCards],
  );
  const size = selected
    ? { ...composerSize, source: composerSize.sourceLabel }
    : null;
  const paletteOperations = CANVAS_NODE_OPERATIONS.filter((op) => {
    if (
      !`${op.label} ${op.description} ${op.id}`
        .toLowerCase()
        .includes(paletteQuery.toLowerCase())
    )
      return false;
    const data: CanvasNodeData = {
      kind: "generate",
      label: op.label,
      operation: op.id,
    };
    const source = project.nodes.find((node) => node.id === menu?.sourceId);
    const target = project.nodes.find((node) => node.id === menu?.targetId);
    return (
      (!menu?.sourceId ||
        (!!source && acceptsCanvasSource(source.data, data))) &&
      (!menu?.targetId || (!!target && acceptsCanvasSource(data, target.data)))
    );
  });

  const nodeActions = useNodeActions({
    collectPrompt: onSavePrompt,
    edit: editNode,
    run: runNode,
    toggleGroup,
    angle: angleNode,
    branch: branchNode,
    saveImage: (id) => void saveNodeImage(id),
    regenerate: regenerateResult,
    focus: focusSidebarNode,
    reference: (id) => {
      const node = projectRef.current.nodes.find(n => n.id === id);
      if (!node?.data.url) return;
      const atom = { type: 'image' as const, id: node.data.assetId || node.id, label: node.data.label, url: node.data.url };
      const input = workspaceElement.current?.querySelector<HTMLTextAreaElement>('.cc-composer .inline-input');
      if (input && !input.closest('[hidden]')) insertInline(input, atom, prompt => changeComposer({ prompt }));
      else {
        const targetId = createNode('generate', '生成图片', '', { ...canvasReferenceTaskData(node.data, selectCanvasModel(models, 'generate')?.id), primaryReferenceId: id }, [id]);
        if (targetId) { setNodeSidebarOpen(false); setInspectorOpen(false); }
      }
    },
    savingImages,
    configure: (id) => {
      const p = projectRef.current;
      const nodes = p.nodes.map((n) => ({
        ...n,
        selected: n.id === id,
      }));
      projectRef.current = { ...p, nodes };
      onChange({ nodes });
      setSelectedId(id);
      const node = nodes.find(item => item.id === id);
      setNodeSidebarOpen(!!node && hasNodeSidebar(node.data));
      setInspectorOpen(false);
    },
    patch: patchById,
    models,
    busy: runBusy,
    runStates,
    importForNode: (id, files, role) => void importImages(files, id, role),
    chooseReferences: openReferences,
    removeReference: (id, referenceId) => {
      if (runBusy) return;
      const p = projectRef.current;
      history();
      const patch = removeInputReference(p.nodes, p.edges, id, referenceId);
      projectRef.current = { ...p, ...patch };
      onChange(patch);
    },
    translate: (id, language) => createTranslation(id, language),
    detail: onDetail,
  });

  return (
    <div
      ref={workspaceElement}
      className={`canvas-workspace${panning ? " is-panning" : ""}`}
      onPointerDownCapture={(event) => {
        const target = event.target as HTMLElement;
        if (!target.closest(".canvas-context-menu")) setNodeMenu(null);
        if (!target.closest(".canvas-add-menu,.canvas-tools")) setToolMenu(false);
        const editable = target.closest(
          "input,textarea,select,button,[contenteditable]",
        );
        boxSelectionRef.current =
          event.button === 0 &&
          event.ctrlKey &&
          !editable &&
          !!target.closest(".react-flow")
            ? {
                ids: projectRef.current.nodes
                  .filter((n) => n.selected)
                  .map((n) => n.id),
                edgeIds: projectRef.current.edges
                  .filter((e) => e.selected)
                  .map((e) => e.id),
                additive: event.shiftKey,
                start: { x: event.clientX, y: event.clientY },
              }
            : null;
        if (event.ctrlKey && editable) {
          event.stopPropagation();
          return;
        }
        const element = (event.target as HTMLElement).closest(
          ".react-flow__node",
        );
        const nodeId = element?.getAttribute("data-id");
        selectionBeforeClickRef.current = nodeId
          ? {
              nodeId,
              ids: projectRef.current.nodes
                .filter((n) => n.selected)
                .map((n) => n.id),
            }
          : null;
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void importCanvasFiles(e.dataTransfer.files, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }
      }}
    >
      {browserRedesignEnabled && projectRailOpen && <BrowserProjectRail
        mode="canvas" project={project} models={availableModels}
        references={project.assets.filter(asset => isActiveItem(asset) && project.nodes.some(node => node.data.kind === 'image' && (node.data.assetId === asset.id || node.data.url === asset.url)))}
        busy={runBusy || assistantBusy || pendingImports > 0} onChange={patchMaterials}
        onModels={onSettings} onMaterials={() => setMaterialsOpen(true)}
        onFolders={() => setMaterialFoldersOpen(true)} onUpload={() => setMaterialsOpen(true)}
        onPreview={onEdit} onBrand={onBrand} onClose={() => setProjectRailOpen(false)}
        onOptions={() => { setProjectRailOpen(false); setInspectorOpen(true); setAssistantOpen(false); setNodeSidebarOpen(false); }}
      />}
      {visible && materialsOpen && <ProjectMaterials models={models}
        project={project} getProject={() => projectRef.current} onChange={patchMaterials}
        onClose={() => setMaterialsOpen(false)} onReference={addProjectMaterials}
        onCanvas={asset => addProjectMaterials([asset], [])} onEdit={onEdit} onNotify={onNotify}
        referenceLabel="添加到当前画布"
        onManageFolders={() => { setMaterialsOpen(false); setMaterialFoldersOpen(true); }}
      />}
      {visible && materialFoldersOpen && <ResourceLibrary project={project} onChange={patchMaterials}
        onClose={() => { setMaterialFoldersOpen(false); setMaterialsOpen(true); }} />}
      <PendingUploadNotice task={attachmentUploads} onNotify={onNotify}/>
      <input
        ref={fileInput}
        type="file"
        accept="image/*,.txt,text/plain"
        aria-label="导入图片或 TXT 文本"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void importCanvasFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="canvas-header">
        <div>
          <button aria-label="选取项目素材" title="选取项目图片和文档，添加到当前画布" onClick={() => setMaterialsOpen(true)}>
            <FolderOpen size={15} />{!browserRedesignEnabled && '项目素材'}
          </button>
          {browserRedesignEnabled && <button aria-label="项目资料与成员" title="项目资料与模型成员" aria-expanded={projectRailOpen} onClick={() => {
            setProjectRailOpen(open => !open); setInspectorOpen(false); setAssistantOpen(false); setNodeSidebarOpen(false);
          }}><Users size={17}/></button>}
          <button
            aria-label="查找节点"
            title="查找节点 Ctrl+F"
            onClick={() => setNavigatorOpen((value) => !value)}
          >
            <Search size={15} />
          </button>
          <button
            className="canvas-inspector-toggle"
            aria-label="切换参数面板"
            onClick={() => {
              setInspectorOpen((v) => !v);
              setProjectRailOpen(false);
              setAssistantOpen(false);
              setNodeSidebarOpen(false);
            }}
          >
            <Settings2 size={16} />
          </button>
          <button
            aria-label="打开画布对话"
            aria-expanded={assistantOpen}
            onClick={() => {
              setAssistantOpen((v) => !v);
              setProjectRailOpen(false);
              setInspectorOpen(false);
              setNodeSidebarOpen(false);
            }}
          >
            画布对话
          </button>
        </div>
        <div className="canvas-execution-controls">
          {runBusy && activeRun.current && (
            <RequestElapsed startedAt={activeRun.current.startedAt} />
          )}
          {workflowProgress && (
            <span className="canvas-run-progress" role="status">
              {workflowProgress.done} / {workflowProgress.total}
            </span>
          )}
          <button
            aria-label="运行记录"
            aria-expanded={logOpen}
            onClick={() => setLogOpen((value) => !value)}
          >
            <ListChecks size={15} />
          </button>
          {runBusy ? (
            <button
              onClick={() => {
                if (activeRun.current) {
                  activeRun.current.cancelled = true;
                  activeRun.current.controller.abort();
                }
              }}
            >
              <Square size={12} />
              停止
            </button>
          ) : (
            <button
              className="canvas-run-workflow"
              onClick={() => void runWorkflow()}
            >
              <Play size={13} />
              {project.nodes.some((node) => node.selected)
                ? "运行所选流程"
                : "运行画布"}
            </button>
          )}
        </div>
      </div>
      <div className="canvas-body">
        <nav className="canvas-tools" aria-label="画布工具">
          <button
            className={!panning ? "active" : ""}
            onClick={() => setHandTool(false)}
            title="选择 · V"
          >
            <MousePointer2 size={20} />
            <span>选择</span>
          </button>
          <button title="抓手 · 按住空格" aria-label="抓手工具" aria-keyshortcuts="Space" aria-pressed={panning} className={panning ? 'active' : ''} onClick={() => setHandTool(true)}><Hand size={20}/></button>
          <button title="画布资产" aria-label="画布资产" onClick={() => setNavigatorOpen(v => !v)}><Search size={20}/></button>
          {onAssetFolders && <button title="关联资产文件夹" aria-label="关联资产文件夹" onClick={onAssetFolders}><FolderOpen size={20}/></button>}
          <button title="画布对话" aria-label="画布对话" onClick={() => { setAssistantOpen(v => !v); setNodeSidebarOpen(false); setInspectorOpen(false); }}><MessageSquare size={20}/></button>
          <button title="生成历史" aria-label="生成历史" onClick={() => setLogOpen(v => !v)}><ListChecks size={20}/></button>
          {CANVAS_PRESETS.length > 0 && (
            <button
              title="插入工作流模板"
              onClick={() => {
                setMenu(null);
                setToolMenu(true);
                setPaletteTab("workflows");
              }}
            >
              <Workflow size={20} />
              <span>工作流</span>
            </button>
          )}
          <div className="canvas-tools-bottom">
            <button
              title="快捷键 ?"
              aria-label="画布快捷键"
              onClick={() => setShowShortcuts((value) => !value)}
            >
              <Keyboard size={18} />
            </button>
          </div>
        </nav>
        <div className="canvas-flow-wrap">
          {logOpen && (
            <section
              className="canvas-run-log"
              role="dialog"
              aria-label="节点运行记录"
            >
              <header>
                <strong>运行记录</strong>
                <button
                  aria-label="关闭运行记录"
                  onClick={() => setLogOpen(false)}
                >
                  <X size={14} />
                </button>
              </header>
              {!runLog.length && <p>还没有运行记录</p>}
              {runLog.map((entry, index) => (
                <button
                  key={`${entry.id}-${index}`}
                  onClick={() => focusNodes([entry.id])}
                >
                  <span>{entry.label}</span>
                  <small className={`is-${entry.state}`}>
                    {entry.state === "success"
                      ? "已完成"
                      : entry.state === "stopped"
                        ? "已停止"
                        : "检查输入 / 设置"}
                  </small>
                </button>
              ))}
            </section>
          )}
          {navigatorOpen && (
            <section
              className="canvas-navigator"
              role="dialog"
              aria-label="查找画布节点"
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") setNavigatorOpen(false);
              }}
            >
              <header>
                <Search size={15} />
                <input
                  autoFocus
                  aria-label="搜索画布节点"
                  placeholder="搜索名称、提示词或功能…"
                  value={nodeQuery}
                  onChange={(event) => setNodeQuery(event.target.value)}
                />
                <button
                  aria-label="关闭节点查找"
                  onClick={() => setNavigatorOpen(false)}
                >
                  <X size={14} />
                </button>
              </header>
              <div>
                {project.nodes
                  .filter((node) =>
                    `${node.data.label} ${node.data.prompt || ""} ${node.data.operation || ""}`
                      .toLowerCase()
                      .includes(nodeQuery.toLowerCase()),
                  )
                  .map((node) => (
                    <button
                      key={node.id}
                      onClick={() => {
                        const nodes = projectRef.current.nodes.map((item) => ({
                          ...item,
                          selected: item.id === node.id,
                        }));
                        onChange({ nodes });
                        setSelectedId(node.id);
                        focusNodes([node.id]);
                      }}
                    >
                      <span>
                        {node.data.url ? (
                          <CanvasThumbnail src={node.data.url} sourceWidth={node.data.width} sourceHeight={node.data.height} alt="" />
                        ) : node.data.kind === "group" ? (
                          <Group size={16} />
                        ) : (
                          <Sparkles size={16} />
                        )}
                      </span>
                      <span>
                        {node.data.label}
                        <small>
                          {["generate", "detail"].includes(node.data.kind)
                            ? getOperation(inferOperation(node.data)).label
                            : kindNames[node.data.kind]}
                          {node.hidden ? " · 已折叠" : ""}
                        </small>
                      </span>
                      <Focus size={14} />
                    </button>
                  ))}
                {!project.nodes.some((node) =>
                  `${node.data.label} ${node.data.prompt || ""} ${node.data.operation || ""}`
                    .toLowerCase()
                    .includes(nodeQuery.toLowerCase()),
                ) && <p>没有匹配的节点</p>}
              </div>
            </section>
          )}
          <NodeContext.Provider value={nodeActions}>
            <ReactFlow<StudioNode>
              nodes={renderedNodes}
              edges={renderedEdges}
              nodeTypes={nodeTypes}
              onlyRenderVisibleElements
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onEdgeClick={() => {
                setSelectedId(null);
                setMenu(null);
              }}
              onEdgeDoubleClick={(event, edge) => {
                event.preventDefault();
                event.stopPropagation();
                const p = projectRef.current;
                if (!p.edges.some((item) => item.id === edge.id)) return;
                history();
                const patch = disconnectGraphEdge(p.nodes, p.edges, edge.id);
                projectRef.current = { ...p, ...patch };
                onChange(patch);
                onNotify("已断开连接，相关结果保留为历史版本；可撤销恢复。");
              }}
              onConnect={onConnect}
              onConnectStart={(_, params) => {
                if (!params.nodeId || !params.handleType) return;
                const drag: ConnectionDrag = {
                  nodeId: params.nodeId,
                  handleId: params.handleId || null,
                  handleType: params.handleType,
                  reconnectId: connectionDragRef.current?.reconnectId,
                };
                connectionCommittedRef.current = false;
                connectionDragRef.current = drag;
                setConnectionDrag(drag);
                setMenu(null);
              }}
              onConnectEnd={endConnectionDrag}
              onReconnect={onReconnect}
              onReconnectStart={(_, edge, fixedHandleType) => {
                connectionDragRef.current = {
                  nodeId:
                    fixedHandleType === "source" ? edge.source : edge.target,
                  handleId:
                    (fixedHandleType === "source"
                      ? edge.sourceHandle
                      : edge.targetHandle) || null,
                  handleType: fixedHandleType,
                  reconnectId: edge.id,
                };
                connectionCommittedRef.current = false;
              }}
              isValidConnection={(connection) =>
                canConnectCards(
                  projectRef.current.nodes,
                  projectRef.current.edges,
                  connection.source,
                  connection.target,
                  connectionDragRef.current?.reconnectId,
                  connection.targetHandle,
                )
              }
              onNodeDragStart={() => { history(); nodeDragging.current = true; setInteracting(true); }}
              onNodeContextMenu={(event, node) => {
                event.preventDefault();
                const p = projectRef.current;
                if (!node.selected) {
                  const nodes = p.nodes.map((item) => ({
                    ...item,
                    selected: item.id === node.id,
                  }));
                  projectRef.current = { ...p, nodes };
                  onChange({ nodes });
                }
                setSelectedId(node.id);
                setMenu(null);
                setToolMenu(false);
                setNodeMenu({ x: event.clientX, y: event.clientY });
              }}
              onNodeDragStop={(_, node) => { nodeDragging.current = false; setInteracting(false); onChange({ nodes: projectRef.current.nodes }); attachToGroup(node); setDragPositions({}); }}
              onNodeClick={(event, n) => {
                if (
                  (event.target as HTMLElement).closest(
                    "button,input,select,textarea,[contenteditable]",
                  )
                )
                  return;
                const p = projectRef.current;
                const captured = selectionBeforeClickRef.current;
                const nodes = applyClickSelection(
                  p.nodes,
                  n.id,
                  event.shiftKey,
                  captured?.nodeId === n.id ? captured.ids : undefined,
                );
                selectionBeforeClickRef.current = null;
                projectRef.current = { ...p, nodes };
                onChange({ nodes });
                setSelectedId(
                  nodes.find((node) => node.id === n.id && node.selected)?.id ||
                    nodes.filter((node) => node.selected).at(-1)?.id ||
                    null,
                );
                setMenu(null);
                if (
                  nodes.filter((node) => node.selected).length > 1 ||
                  hasNodeSidebar(n.data)
                ) {
                  setNodeSidebarOpen(true);
                  setInspectorOpen(false);
                } else setNodeSidebarOpen(false);
              }}
              onPaneClick={() => {
                setMenu(null);
                setSelectedId(null);
                setNodeSidebarOpen(false);
              }}
              onPaneContextMenu={(e) => {
                e.preventDefault();
                const pos = flow.screenToFlowPosition({
                  x: e.clientX,
                  y: e.clientY,
                });
                setMenu({
                  x: e.clientX,
                  y: e.clientY,
                  flowX: pos.x,
                  flowY: pos.y,
                });
              }}
              onDoubleClick={(e) => {
                if (
                  (e.target as HTMLElement).classList.contains(
                    "react-flow__pane",
                  )
                ) {
                  const pos = flow.screenToFlowPosition({
                    x: e.clientX,
                    y: e.clientY,
                  });
                  setMenu({
                    x: e.clientX,
                    y: e.clientY,
                    flowX: pos.x,
                    flowY: pos.y,
                  });
                }
              }}
              onMoveStart={() => { viewportMoving.current = true; setInteracting(true); }}
              onMoveEnd={(_, viewport) => {
                viewportMoving.current = false;
                setInteracting(false);
                setZoom(Math.round(viewport.zoom * 100));
                onChange({ viewport });
              }}
              defaultViewport={project.viewport}
              fitView={!project.viewport}
              fitViewOptions={{ padding: 0.18, maxZoom: 0.95 }}
              minZoom={0.15}
              zoomOnDoubleClick={false}
              connectionLineType={ConnectionLineType.Bezier}
              connectionLineStyle={{ stroke: "#bcbcbc", strokeWidth: 1.4 }}
              maxZoom={2}
              deleteKeyCode={null}
              selectionKeyCode="Control"
              multiSelectionKeyCode="Shift"
              panActivationKeyCode="Space"
              panOnDrag={[0, 1]}
              nodesDraggable={!panning}
              onSelectionEnd={(event) => {
                const captured = boxSelectionRef.current;
                boxSelectionRef.current = null;
                const p = projectRef.current;
                const nodes = captured
                  ? applyBoxSelection(
                      p.nodes,
                      captured.ids,
                      captured.additive,
                      boxHitNodeIds(
                        p.nodes,
                        flow.screenToFlowPosition(captured.start),
                        flow.screenToFlowPosition({
                          x: event.clientX,
                          y: event.clientY,
                        }),
                      ),
                    )
                  : p.nodes;
                const edges = captured?.additive
                  ? p.edges.map((edge) => ({
                      ...edge,
                      selected: captured.edgeIds.includes(edge.id),
                    }))
                  : captured
                    ? p.edges.map((edge) => ({ ...edge, selected: false }))
                    : p.edges;
                projectRef.current = { ...p, nodes, edges };
                onChange({ nodes, edges });
                setSelectedId(
                  nodes.filter((n) => n.selected).at(-1)?.id || null,
                );
              }}
              defaultEdgeOptions={{
                type: "default",
                interactionWidth: 20,
                style: { stroke: "#858585", strokeWidth: 1.5 },
              }}
              proOptions={{ hideAttribution: true }}
              colorMode="dark"
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={24}
                size={1}
                color="#39414e"
              />
              {showMinimap && (
                <MiniMap
                  className="canvas-minimap"
                  nodeColor={(n) =>
                    n.data.kind === "prompt" ? "#999999" : "#737373"
                  }
                  maskColor="rgba(17,20,26,.72)"
                  pannable
                  zoomable
                />
              )}
              <Controls
                showInteractive={false}
                showZoom={false}
                showFitView={false}
              />
            </ReactFlow>
          </NodeContext.Provider>
          <CanvasComposer
            anchorId={selectionCount === 1 ? selected?.id : undefined}
            visible={!nodeSidebarOpen && selectionCount === 1 && !!selected && (selected.data.kind === 'result' || (!!editingOperation && activeOperation !== 'text-join'))}
            promptTemplates={promptTemplates}
            operation={activeOperation}
            value={composerValue}
            connectedPrompt={editingOperation && inputs ? connectedNodePrompt(editingOperation, inputs.resolved) : undefined}
            refs={composerRefs}
            referenceRoles={editingOperation && inputs ? Object.fromEntries(Object.entries(inputs.resolved.ports).map(([role, nodes]) => [role, nodes.map(node => node.data.assetId || node.id)])) : undefined}
            models={models}
            onChange={changeComposer}
            onOperationChange={changeOperation}
            onSubmit={submitComposer}
            onImportImages={(files, role) =>
              void importImages(files, editingOperation?.id, role)
            }
            onChooseReferences={(role) =>
              openReferences(editingOperation?.id || "draft", role)
            }
            onTranslate={(language) =>
              createTranslation(
                editingOperation?.id,
                language,
                composerValue.prompt,
              )
            }
            onImportAttachment={importAttachments}
            onEditReference={onEdit}
            onAngleReference={(asset) =>
              onAngle(
                asset,
                activeOperation === "angle" && editingOperation
                  ? editingOperation.id
                  : composerSources.find((n) => n.data.assetId === asset.id)
                      ?.id,
              )
            }
            onDetail={onDetail}
            busy={runBusy}
            contextLabel={
              editingOperation
                ? `编辑节点 · ${editingOperation.data.label}`
                : composerRefs.length
                  ? `已选择 ${composerRefs.length} 张图片`
                  : "选择图片，或描述新的画面"
            }
            resolvedSize={
              getOperation(activeOperation).showSize
                ? { ...composerSize, source: composerSize.sourceLabel }
                : undefined
            }
            attachmentNames={project.documents
              .filter((d) =>
                (
                  editingOperation?.data.attachmentIds || draftAttachments
                ).includes(d.id),
              )
              .map((d) => d.name)}
          />
          {!project.nodes.length && (
            <div className="canvas-empty">
              <div>
                <Sparkles size={30} />
              </div>
              <h2>从一个灵感开始</h2>
              <p>拖入图片或 TXT 文本，连接想法。双击空白处添加节点。</p>
              <button onClick={() => fileInput.current?.click()}>
                <Plus size={16} />
                导入图片或文本
              </button>
            </div>
          )}
          <div className="canvas-bottom-bar">
            <button
              title="撤销 Ctrl+Z"
              disabled={!undoStack.length}
              onClick={undo}
            >
              <Undo2 size={16} />
            </button>
            <button
              title="重做 Ctrl+Shift+Z"
              disabled={!redoStack.length}
              onClick={redo}
            >
              <Redo2 size={16} />
            </button>
            <span />
            <button onClick={arrange}>
              <Maximize size={15} />
              整理
            </button>
            <button onClick={groupSelected}>
              <Group size={15} />
              分组
            </button>
            <button
              aria-label="切换缩略图"
              aria-pressed={showMinimap}
              title="缩略图 M"
              onClick={() => setShowMinimap((value) => !value)}
            >
              <MapIcon size={15} />
            </button>
            <span />
            <button onClick={() => flow.zoomOut()}>−</button>
            <button
              title="适应画布"
              onClick={() => flow.fitView({ padding: 0.18, duration: 350 })}
            >
              {zoom}%
            </button>
            <button onClick={() => flow.zoomIn()}>+</button>
          </div>
          {selectionCount > 1 && (
            <div
              className="canvas-selection-bar"
              role="toolbar"
              aria-label="多选操作"
            >
              <span>{selectionCount} 个节点</span>
              <button onClick={groupSelected}>
                <Group size={14} />
                创建组
              </button>
              <button onClick={duplicate} title="复制副本 Ctrl+D">
                <Copy size={14} />
                副本
              </button>
              <button onClick={() => alignSelection("left")} title="左对齐">
                <AlignLeft size={15} />
              </button>
              <button onClick={() => alignSelection("top")} title="顶对齐">
                <AlignStartVertical size={15} />
              </button>
              <button
                onClick={() => focusNodes(selectionIds())}
                title="聚焦选中 F"
              >
                <Focus size={15} />
              </button>
              <button onClick={removeSelected} title="删除选中">
                <Trash2 size={14} />
              </button>
            </div>
          )}
          {showShortcuts && (
            <section
              className="canvas-keyboard-panel"
              role="dialog"
              aria-label="画布快捷键列表"
            >
              <header>
                <strong>快捷键</strong>
                <button
                  onClick={() => setShowShortcuts(false)}
                  aria-label="关闭快捷键"
                >
                  <X size={15} />
                </button>
              </header>
              {[
                ["Ctrl + 拖动", "框选节点"],
                ["Shift + 点击 / 框选", "追加或取消选择"],
                ["空格 + 拖动 / 中键", "平移画布"],
                ["双击空白 / Ctrl K", "添加节点"],
                ["Ctrl F / F", "查找节点 / 聚焦选中"],
                ["Ctrl C / V / D", "复制 / 粘贴 / 创建副本"],
                ["Ctrl G / Ctrl Shift G", "创建组 / 解除分组"],
                ["Ctrl Z / Ctrl Shift Z", "撤销 / 重做"],
                ["双击连线", "断开连接"],
                ["M / Esc", "缩略图 / 取消选择"],
              ].map(([key, label]) => (
                <div key={key}>
                  <span>{label}</span>
                  <kbd>{key}</kbd>
                </div>
              ))}
            </section>
          )}
        </div>
        {(assistantOpen || assistantBusy) && (
          <div
            style={{ display: assistantOpen ? "contents" : "none" }}
            hidden={!assistantOpen}
            inert={!assistantOpen}
          >
            <CanvasAssistantPanel
              onBusyChange={setAssistantBusy}
              key={project.id}
              project={project}
              models={models}
              selectedIds={project.nodes
                .filter((n) => n.selected || n.id === selectedId)
                .map((n) => n.id)}
              running={runBusy}
              getProject={() => projectRef.current}
              onClose={() => setAssistantOpen(false)}
              onProjectChange={(patch) => {
                projectRef.current = { ...projectRef.current, ...patch };
                onChange(patch);
              }}
              onRun={(id) => void runNode(id)}
              onHistoryChange={(canvasChat) => {
                const p = projectRef.current;
                projectRef.current = {
                  ...p,
                  canvasChat,
                  folderMemories: undefined,
                };
                onChange({ canvasChat, folderMemories: undefined });
              }}
              onMessage={(message) => {
                const p = projectRef.current;
                if (p.id !== project.id) return;
                const canvasChat = [
                  ...canvasChatMessages(p.canvasChat),
                  message,
                ];
                projectRef.current = { ...p, canvasChat };
                onChange({ canvasChat });
              }}
              onApply={(reply, snapshot, imageModel) => {
                if (activeRun.current)
                  throw new Error("画布正在运行，请完成后再修改节点。");
                const p = projectRef.current;
                const plan = planCanvasAssistantChanges(
                  p,
                  snapshot,
                  reply,
                  uid,
                  imageModel,
                );
                if (!plan.changedIds.length && !plan.createdIds.length)
                  return plan;
                history();
                const existing = plan.nodes.filter(
                  (n) => !plan.createdIds.includes(n.id),
                );
                const anchor = snapshot.nodes.find((n) =>
                  snapshot.selectedIds.includes(n.id),
                );
                const created = placeOutputNodes(
                  plan.nodes
                    .filter((n) => plan.createdIds.includes(n.id))
                    .map((n) => ({
                      ...n,
                      position: {
                        x: (anchor?.position.x || 0) + 460,
                        y: anchor?.position.y || 0,
                      },
                    })),
                  existing,
                );
                const nodes = invalidateResults(
                  [...existing, ...created],
                  plan.edges,
                  plan.changedIds,
                  false,
                );
                projectRef.current = { ...p, nodes, edges: plan.edges };
                onChange({ nodes, edges: plan.edges });
                setRunStates({});
                if (created[0]) {
                  setSelectedId(created[0].id);
                  void flow.fitView({
                    nodes: [{ id: created[0].id }],
                    maxZoom: 1,
                    duration: 250,
                  });
                }
                return plan;
              }}
            />
          </div>
        )}
        {nodeSidebarOpen &&
          (selectionCount > 1 ||
            (sidebarNode && hasNodeSidebar(sidebarNode.data))) && (
            <CanvasNodeSidebar
              key={selectionCount > 1 ? "multi" : sidebarNode?.id}
              node={sidebarNode}
              count={selectionCount}
              project={project}
              models={models}
              images={sidebarInputs?.imageNodes || []}
              promptTemplates={promptTemplates}
              sources={sidebarInputs?.directSources || []}
              groupImages={
                sidebarNode?.data.kind === "group"
                  ? expandImageSources(project.nodes, [sidebarNode])
                  : []
              }
              busy={runBusy}
              saving={savingImages.includes(sidebarNode?.id || "")}
              onClose={() => setNodeSidebarOpen(false)}
              onPatch={(data, record = true) => {
                if (!runBusy && sidebarNode) {
                  if (record) history();
                  patchById(sidebarNode.id, data);
                }
              }}
              onHistory={history}
              onSavePrompt={saveSidebarPrompt}
              onCollectPrompt={onSavePrompt}
              onCreate={createSidebarTask}
              onRun={() => {
                if (sidebarNode) void runNode(sidebarNode.id);
              }}
              onFocus={focusSidebarNode}
              onEdit={() => {
                if (sidebarNode) editNode(sidebarNode.id);
              }}
              onSave={() => {
                if (sidebarNode) void saveNodeImage(sidebarNode.id);
              }}
              onCollect={
                onCollect && sidebarNode
                  ? () => onCollect(sidebarNode.id)
                  : undefined
              }
              onDuplicate={duplicate}
              onDelete={removeSelected}
              onToggleGroup={() => {
                if (sidebarNode) toggleGroup(sidebarNode.id);
              }}
              onUngroup={ungroupSelected}
              onGroup={groupSelected}
              onReferences={() => {
                if (sidebarNode) openReferences(sidebarNode.id);
              }}
              onRemoveReference={(id) => {
                if (sidebarNode)
                  nodeActions.removeReference?.(sidebarNode.id, id);
              }}
              onSettings={onSettings}
              onNotify={onNotify}
            />
          )}
        {inspectorOpen && !nodeSidebarOpen && (
          <aside className="canvas-inspector">
            <div className="canvas-inspector-heading">
              <span>
                <Settings2 size={15} />
                {selected ? "节点参数" : "画布信息"}
              </span>
              <button
                aria-label="收起参数"
                onClick={() => setInspectorOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            {selected ? (
              <>
                <div className="canvas-inspector-section">
                  <label className="canvas-field-label">节点名称</label>
                  <input
                    value={selectedData?.label || ""}
                    onFocus={history}
                    onChange={(e) => patchNode({ label: e.target.value })}
                  />
                  <div className="canvas-inspector-node-meta">
                    <span>{kindNames[selectedData!.kind]}</span>
                    <span>{selectedData?.status || "本地节点"}</span>
                  </div>
                </div>
                {selectedData?.kind === "group" ? (
                  <div className="canvas-inspector-section">
                    <p className="canvas-help">
                      组内共{" "}
                      {expandImageSources(project.nodes, [selected]).length}{" "}
                      张图片。拖动右侧输出点，只需一条连线即可将全部图片传给生成或编辑节点。折叠不会减少输入图片。
                    </p>
                    <button
                      className="canvas-secondary"
                      onClick={() => toggleGroup(selected.id)}
                    >
                      {selectedData.collapsed ? "展开图片组" : "折叠图片组"}
                    </button>
                    <button
                      className="canvas-secondary"
                      onClick={ungroupSelected}
                    >
                      解除分组
                    </button>
                  </div>
                ) : (
                  <>
                    {selectedData?.url && (
                      <div className="canvas-inspector-section">
                        <CanvasThumbnail
                          className="canvas-inspector-preview"
                          src={selectedData.url}
                          sourceWidth={selectedData.width}
                          sourceHeight={selectedData.height}
                          alt={selectedData.label}
                        />
                        <div className="canvas-inline-actions">
                          <button
                            onClick={() => void saveNodeImage(selected.id)}
                            disabled={savingImages.includes(selected.id)}
                          >
                            <ArrowDownToLine size={13} />
                            {savingImages.includes(selected.id)
                              ? "保存中…"
                              : "保存原图"}
                          </button>
                          <button
                            onClick={() =>
                              selectedData.operation === "angle"
                                ? angleNode(selected.id)
                                : editNode(selected.id)
                            }
                          >
                            {selectedData.operation === "angle"
                              ? "多角度参数"
                              : "图层编辑"}
                          </button>
                          <button onClick={branch}>
                            <Plus size={13} />
                            创建修复分支
                          </button>
                        </div>
                      </div>
                    )}
                    {!!inputs?.imageNodes.length && (
                      <div className="canvas-inspector-section canvas-input-section">
                        <label className="canvas-field-label">
                          图片输入{" "}
                          <span>
                            共 {inputs.imageNodes.length} 张 · 全部参与
                          </span>
                        </label>
                        <div className="canvas-reference-list">
                          {inputs.imageNodes.map((input) => (
                            <button
                              key={input.id}
                              title={`设为主参考：${input.data.label}`}
                              className={
                                inputs.refNode?.id === input.id ? "active" : ""
                              }
                              onClick={() =>
                                patchNode(
                                  { primaryReferenceId: input.id },
                                  true,
                                )
                              }
                            >
                              <CanvasThumbnail
                                src={input.data.url}
                                sourceWidth={input.data.width}
                                sourceHeight={input.data.height}
                                alt={input.data.label}
                              />
                              <span>
                                {inputs.refNode?.id === input.id
                                  ? "主参考"
                                  : input.data.label}
                              </span>
                            </button>
                          ))}
                        </div>
                        <p className="canvas-help">
                          Auto 使用实际输入顺序中的第一张参考图比例。主参考选择不改变该顺序。
                        </p>
                      </div>
                    )}
                    <div className="canvas-inspector-section">
                      <label className="canvas-field-label">
                        画面描述 <span>提示词</span>
                      </label>
                      <textarea
                        rows={5}
                        placeholder="描述构图、材质、光线与想要的变化…"
                        value={selectedData?.prompt || ""}
                        onFocus={history}
                        onChange={(e) => patchNode({ prompt: e.target.value })}
                      />
                      <p className="canvas-help">
                        连接的提示词会合并为执行输入。
                      </p>
                      <label className="canvas-field-label">执行模型</label>
                      <select
                        value={
                          selectedData?.modelId ||
                          models.find((m) => m.capabilities.includes("image"))
                            ?.id ||
                          ""
                        }
                        onChange={(e) =>
                          patchNode({ modelId: e.target.value }, true)
                        }
                      >
                        <option value="">选择模型</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                            {m.status === "demo" ? " · 演示" : ""}
                          </option>
                        ))}
                      </select>
                      {!models.length && (
                        <button
                          className="canvas-text-button"
                          onClick={onSettings}
                        >
                          前往设置添加模型 →
                        </button>
                      )}
                    </div>
                    <div className="canvas-inspector-section">
                      <label className="canvas-field-label">画布尺寸</label>
                      {!!inputs?.sources.filter((n) => n.data.url).length && (
                        <>
                          <label className="canvas-field-label">主参考图</label>
                          <select
                            value={
                              (selectedData?.primaryReferenceId as string) ||
                              inputs?.refNode?.id ||
                              ""
                            }
                            onChange={(e) =>
                              patchNode(
                                { primaryReferenceId: e.target.value },
                                true,
                              )
                            }
                          >
                            {inputs?.sources
                              .filter((n) => n.data.url)
                              .map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.data.label}
                                </option>
                              ))}
                          </select>
                          <p className="canvas-help">
                            Auto 优先提示词中的尺寸或比例；没有时使用第一张输入图比例，并结合所选分辨率。
                          </p>
                        </>
                      )}
                      <div className="canvas-segment">
                        <button
                          className={
                            selectedData?.sizeMode !== "manual" ? "active" : ""
                          }
                          onClick={() => patchNode({ sizeMode: "auto" }, true)}
                        >
                          Auto 自动
                        </button>
                        <button
                          className={
                            selectedData?.sizeMode === "manual" ? "active" : ""
                          }
                          onClick={() =>
                            patchNode({ sizeMode: "manual" }, true)
                          }
                        >
                          自定义
                        </button>
                      </div>
                      {selectedData?.sizeMode === "manual" && (
                        <div className="canvas-size-inputs">
                          <input
                            type="number"
                            min="64"
                            max="8192"
                            aria-label="图片宽度"
                            value={selectedData.width || 1024}
                            onChange={(e) =>
                              patchNode({
                                width: Math.max(
                                  64,
                                  Math.min(8192, Number(e.target.value)),
                                ),
                              })
                            }
                          />
                          <span>×</span>
                          <input
                            type="number"
                            min="64"
                            max="8192"
                            aria-label="图片高度"
                            value={selectedData.height || 1024}
                            onChange={(e) =>
                              patchNode({
                                height: Math.max(
                                  64,
                                  Math.min(8192, Number(e.target.value)),
                                ),
                              })
                            }
                          />
                        </div>
                      )}
                      <p
                        className={`canvas-size-summary ${size?.conflict ? "error" : ""}`}
                      >
                        {size?.conflict
                          ? "尺寸冲突：请修改提示词中的多个尺寸"
                          : `${size?.width} × ${size?.height} px · ${size?.source || "项目默认"}`}
                      </p>
                      <div className="canvas-two-fields">
                        <label>
                          分辨率
                          <select
                            value={selectedData?.resolution || "2K"}
                            onChange={(e) =>
                              patchNode({ resolution: e.target.value }, true)
                            }
                          >
                            <option>1K</option>
                            <option>2K</option>
                            <option>4K</option>
                          </select>
                        </label>
                        <label>
                          图内语种
                          <select
                            value={selectedData?.language || project.language}
                            onChange={(e) =>
                              patchNode({ language: e.target.value }, true)
                            }
                          >
                            <option value="zh-CN">简体中文</option>
                            <option value="en">English</option>
                            <option value="ja">日本語</option>
                            <option value="de">Deutsch</option>
                          </select>
                        </label>
                      </div>
                    </div>
                    <div className="canvas-inspector-section">
                      <button
                        className="canvas-lock-toggle"
                        onClick={() =>
                          patchNode({ locked: !selectedData?.locked }, true)
                        }
                      >
                        <span>
                          <LockKeyhole size={16} />
                          <span>
                            产品一致性锁定
                            <small>保留结构、颜色、材质与 Logo</small>
                          </span>
                        </span>
                        <span
                          className={`canvas-switch ${selectedData?.locked ? "on" : ""}`}
                        />
                      </button>
                      <p className="canvas-help">
                        锁定是生成约束，输出仍需人工检查。
                      </p>
                    </div>
                    <div className="canvas-inspector-footer">
                      <button
                        className="canvas-primary"
                        disabled={runBusy || !!size?.conflict}
                        onClick={() => runNode(selected.id)}
                      >
                        <Sparkles size={16} />
                        {selectedData?.kind === "detail"
                          ? "打开详情策划"
                          : "运行节点"}
                      </button>
                      <p>
                        模型节点会发送请求，费用以服务商计费为准；本地图片工具在本机执行。
                      </p>
                      <div className="canvas-node-actions">
                        <button onClick={duplicate}>
                          <Copy size={13} />
                          复制
                        </button>
                        <button onClick={branch}>
                          <Plus size={13} />
                          分支
                        </button>
                        <button onClick={removeSelected}>
                          <Trash2 size={13} />
                          删除
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="canvas-inspector-intro">
                  <div>
                    <MousePointer2 size={24} />
                  </div>
                  <h3>选择节点，继续创作</h3>
                  <p>
                    选中图片或生成节点，在这里调整提示词、尺寸和产品保护项。
                  </p>
                </div>
                <div className="canvas-inspector-section">
                  <label className="canvas-field-label">当前项目</label>
                  <div className="canvas-project-facts">
                    <span>
                      节点数量<strong>{project.nodes.length}</strong>
                    </span>
                    <span>
                      关联素材<strong>{project.assets.length}</strong>
                    </span>
                    <span>
                      销售平台<strong>{project.platform}</strong>
                    </span>
                    <span>
                      品牌<strong>{project.brand || "未指定"}</strong>
                    </span>
                  </div>
                </div>
                <div className="canvas-inspector-section">
                  <button className="canvas-primary" onClick={onDetail}>
                    <FileText size={15} />
                    一键详情
                  </button>
                  <p className="canvas-help">
                    读取图需 → 确认逐图策划 → 批量输出
                  </p>
                </div>
                <div className="canvas-inspector-tip">
                  <LockKeyhole size={16} />
                  <p>
                    图片和节点随项目保存在本机。
                    <br />
                    可通过导出画布留存结构。
                  </p>
                </div>
              </>
            )}
          </aside>
        )}
      </div>
      {referenceTarget && (
        <div
          className="canvas-ref-backdrop"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setReferenceTarget(null)}
        >
          <section
            className="canvas-ref-picker"
            role="dialog"
            aria-label="选择画布参考"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <strong>画布参考</strong>
              <button
                aria-label="关闭参考选择"
                onClick={() => setReferenceTarget(null)}
              >
                <X size={16} />
              </button>
            </header>
            <div className="canvas-ref-grid">
              {project.nodes
                .filter(
                  (node) =>
                    node.data.url &&
                    ["image", "result"].includes(node.data.kind) &&
                    node.id !== referenceTarget,
                )
                .map((node) => (
                  <button
                    key={node.id}
                    aria-pressed={referenceSelection.includes(node.id)}
                    className={
                      referenceSelection.includes(node.id) ? "selected" : ""
                    }
                    onClick={() =>
                      setReferenceSelection((current) =>
                        current.includes(node.id)
                          ? current.filter((id) => id !== node.id)
                          : [...current, node.id],
                      )
                    }
                  >
                    <CanvasThumbnail src={node.data.url} sourceWidth={node.data.width} sourceHeight={node.data.height} alt={node.data.label} />
                    <span>{node.data.label}</span>
                    {referenceSelection.includes(node.id) && (
                      <Check size={15} />
                    )}
                  </button>
                ))}
            </div>
            <footer>
              <button onClick={() => setReferenceTarget(null)}>取消</button>
              <button onClick={commitReferences}>
                应用 {referenceSelection.length} 张参考
              </button>
            </footer>
          </section>
        </div>
      )}
      {(menu || toolMenu) && (
        <div
          className="canvas-add-menu"
          role="dialog"
          aria-label="添加画布节点"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") {
              setMenu(null);
              setToolMenu(false);
            }
          }}
          style={
            menu
              ? {
                  left: Math.max(8, Math.min(menu.x, window.innerWidth - 330)),
                  top: Math.max(80, Math.min(menu.y, window.innerHeight - 480)),
                }
              : {
                  left: 72,
                  top: Math.max(80, Math.min(170, window.innerHeight - 480)),
                }
          }
        >
          <div className="canvas-menu-label">
            {menu?.sourceId
              ? "添加下一步"
              : menu?.targetId
                ? "添加上游输入"
                : "添加节点"}
            <button
              className="canvas-menu-dismiss"
              title="取消创建"
              onClick={() => {
                setMenu(null);
                setToolMenu(false);
              }}
            >
              <X size={13} />
            </button>
          </div>
          <label className="canvas-palette-search">
            <Search size={14} />
            <input
              autoFocus
              aria-label="搜索节点功能"
              placeholder={
                CANVAS_PRESETS.length ? "搜索节点或工作流…" : "搜索节点…"
              }
              value={paletteQuery}
              onChange={(event) => setPaletteQuery(event.target.value)}
            />
          </label>
          {CANVAS_PRESETS.length > 0 && !menu?.sourceId && !menu?.targetId && (
            <div
              className="canvas-palette-tabs"
              role="tablist"
              aria-label="节点菜单分类"
            >
              <button
                role="tab"
                aria-selected={paletteTab === "nodes"}
                onClick={() => setPaletteTab("nodes")}
              >
                功能节点
              </button>
              <button
                role="tab"
                aria-selected={paletteTab === "workflows"}
                onClick={() => setPaletteTab("workflows")}
              >
                工作流模板
              </button>
            </div>
          )}
          {CANVAS_PRESETS.length > 0 &&
          paletteTab === "workflows" &&
          !menu?.sourceId &&
          !menu?.targetId ? (
            <div className="canvas-preset-list">
              {CANVAS_PRESETS.filter((preset) =>
                `${preset.name} ${preset.description}`.includes(paletteQuery),
              ).map((preset) => (
                <button key={preset.id} onClick={() => insertPreset(preset.id)}>
                  <Workflow size={17} />
                  <span>
                    {preset.name}
                    <small>{preset.description}</small>
                  </span>
                  <Plus size={14} />
                </button>
              ))}
            </div>
          ) : (
            <>
              {!paletteQuery &&
                clipboard &&
                !menu?.sourceId &&
                !menu?.targetId && (
                  <button
                    onClick={() => {
                      pasteSelection();
                      setMenu(null);
                      setToolMenu(false);
                    }}
                  >
                    <ClipboardPaste size={15} />
                    <span>粘贴节点</span>
                    <span className="canvas-menu-key">Ctrl V</span>
                  </button>
                )}
              {!paletteQuery && !menu?.sourceId && !menu?.targetId && (
                <button
                  onClick={() => {
                    groupSelected();
                    setMenu(null);
                    setToolMenu(false);
                  }}
                >
                  <Group size={16} />
                  <span>创建组</span>
                  <span className="canvas-menu-key">多图输入</span>
                </button>
              )}
              {!paletteQuery &&
                !menu?.sourceId &&
                !menu?.targetId &&
                selected?.data.url && (
                  <button
                    onClick={() => {
                      angleNode(selected.id);
                      setMenu(null);
                      setToolMenu(false);
                    }}
                  >
                    <Orbit size={16} />
                    <span>产品多角度</span>
                  </button>
                )}
              {(!paletteQuery ||
                "导入图片 image upload".includes(paletteQuery.toLowerCase())) &&
                !menu?.sourceId &&
                (!menu?.targetId ||
                  acceptsCanvasSource(
                    { kind: "image", label: "图片" },
                    project.nodes.find((node) => node.id === menu.targetId)!
                      .data,
                  )) && (
                  <button
                    onClick={() => {
                      createNode("image", "图片素材");
                    }}
                  >
                    <ImagePlus size={16} />
                    <span>导入图片</span>
                    <span className="canvas-menu-key">图片</span>
                  </button>
                )}
              {(!paletteQuery ||
                "文本提示词 text prompt".includes(
                  paletteQuery.toLowerCase(),
                )) &&
                !menu?.sourceId &&
                (!menu?.targetId ||
                  acceptsCanvasSource(
                    { kind: "prompt", label: "文本" },
                    project.nodes.find((n) => n.id === menu.targetId)!.data,
                  )) && (
                  <button onClick={() => createNode("prompt", "文本")}>
                    <TextCursorInput size={16} />
                    <span>文本</span>
                  </button>
                )}
              {Object.entries(CATEGORY_LABELS)
                .filter(([category]) =>
                  paletteOperations.some((op) => op.category === category),
                )
                .map(([category, label]) => (
                  <div key={category}>
                    <div className="canvas-menu-label">{label}</div>
                    {paletteOperations
                      .filter((op) => op.category === category)
                      .map((op) => (
                        <button
                          key={op.id}
                          title={op.description}
                          onClick={() =>
                            createNode(
                              op.id === "detail" ? "detail" : "generate",
                              op.label,
                              "",
                              {
                                operation: op.id,
                                params: createOperationParams(op.id),
                                modelId: models.find((m) =>
                                  supportsOperationModel(op.id, m.capabilities),
                                )?.id,
                                resolution: "2K",
                              },
                            )
                          }
                        >
                          <Sparkles size={15} />
                          <span>
                            {op.label}
                            <small className="canvas-operation-description">
                              {op.description}
                            </small>
                          </span>
                          <span className="canvas-menu-key">
                            {op.execution === "local"
                              ? "本地"
                              : op.execution === "hybrid"
                                ? "本地 / AI 待接入"
                                : [
                                      "generate",
                                      "prompt-reverse",
                                      "angle-reference",
                                      "prompt-edit",
                                    ].includes(op.id)
                                  ? "AI"
                                  : op.id === "detail"
                                    ? "策划入口"
                                    : "待接入"}
                          </span>
                        </button>
                      ))}
                  </div>
                ))}
            </>
          )}
        </div>
      )}
      {nodeMenu && (
        <div
          className="canvas-context-menu"
          role="menu"
          aria-label="节点操作"
          style={{
            left: Math.max(8, Math.min(nodeMenu.x, window.innerWidth - 220)),
            top: Math.max(70, Math.min(nodeMenu.y, window.innerHeight - 320)),
          }}
        >
          <div className="canvas-menu-label">
            {selectionCount > 1
              ? `${selectionCount} 个节点`
              : selected?.data.label}
          </div>
          <button role="menuitem" onClick={() => void copySelectionFromMenu()}>
            <Copy size={14} />
            复制节点<kbd>Ctrl C</kbd>
          </button>
          <button role="menuitem" onClick={duplicate}>
            <Layers2 size={14} />
            创建副本<kbd>Ctrl D</kbd>
          </button>
          <button
            role="menuitem"
            onClick={() => {
              focusNodes(selectionIds());
              setNodeMenu(null);
            }}
          >
            <Focus size={14} />
            聚焦选中<kbd>F</kbd>
          </button>
          {selected?.data.kind === "group" ? (
            <>
              <button
                role="menuitem"
                onClick={() => {
                  toggleGroup(selected.id);
                  setNodeMenu(null);
                }}
              >
                <Group size={14} />
                {selected.data.collapsed ? "展开组" : "折叠组"}
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  ungroupSelected();
                  setNodeMenu(null);
                }}
              >
                <Group size={14} />
                解除分组
              </button>
            </>
          ) : selectionCount > 1 ? (
            <button
              role="menuitem"
              onClick={() => {
                groupSelected();
                setNodeMenu(null);
              }}
            >
              <Group size={14} />
              创建组<kbd>Ctrl G</kbd>
            </button>
          ) : (
            <button
              role="menuitem"
              onClick={() => {
                setInspectorOpen(true);
                setNodeMenu(null);
              }}
            >
              <Settings2 size={14} />
              节点参数
            </button>
          )}
          {selectionCount > 1 && (
            <>
              <button role="menuitem" onClick={() => alignSelection("left")}>
                <AlignLeft size={14} />
                左对齐
              </button>
              <button role="menuitem" onClick={() => alignSelection("top")}>
                <AlignStartVertical size={14} />
                顶对齐
              </button>
            </>
          )}
          <button
            role="menuitem"
            className="is-danger"
            onClick={() => {
              removeSelected();
              setNodeMenu(null);
            }}
          >
            <Trash2 size={14} />
            删除<kbd>Delete</kbd>
          </button>
        </div>
      )}
    </div>
  );
}

export default function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasWorkspace {...props} />
    </ReactFlowProvider>
  );
}
