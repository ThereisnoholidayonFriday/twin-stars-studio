import { makeFlowDemoProject } from './projectFlowDemo';
import { observeProjectLearning } from './backgroundLearning';
import { ensureBrandLibrary } from './brandLibrary';
import { flushSync } from 'react-dom';
import { activeConversationId, rootConversationId, conversationProject, patchConversation, addConversation, adoptConversationProposal } from './projectConversations';
import { ProjectConversationContext } from './components/ProjectConversations';
import { mergeSharedPatch } from './projectSharedPatch';
import { libraryEntries, promptFromNode, savePromptEntry, type PromptEntry } from './promptLibrary';
import { PromptEditor } from './components/PromptLibrary';
import ProjectTree from './components/ProjectTree';
import { useDismissibleMenus } from './components/DismissibleMenus';
import './chatstars.css';
import { browserRedesignEnabled, applyBrowserAppearance } from './browserAppearance';
import { normalizeProject, canvasProject, patchCanvas, addCanvas, projectSupports } from './projectCanvases';
import { changeProjectItemLifecycle, patchProjectItem, pinnedFirst, toggleProjectItemPin, type ProjectItemKind } from './projectItems';
import { releaseWorkspace } from "./releaseWorkspace";
import { studioCall } from "./studioServices";
import ProjectMembers from "./components/ProjectMembers";
import RenameProjectDialog from "./components/RenameProjectDialog";
import { projectMemberIds, projectMemberModels } from "./projectMembers";
import ProjectSession from "./components/ProjectSession";
import {
  LifecycleActions,
  LifecycleTabs,
  ConfirmationProvider,
  useConfirm,
} from "./components/LifecycleControls";
import {
  activeAssets,
  changeAssetLifecycle,
  changeProjectLifecycle,
  isActiveItem,
  itemStatus,
  type ItemStatus,
  type LifecycleAction,
} from "./lifecycle";
import { editedSetVersion } from "./designSets";
import LibraryHub, { type LibrarySection } from "./components/LibraryHub";
import { renameProjectAsset, unlinkAssetFolder, updateAssetFolder } from "./assetLibrary";
import AssetCollectionDialog from './components/AssetCollectionDialog';
import AssetExportStatus, { useAssetExport } from './components/AssetExportStatus';
import AssetFolderPicker from './components/AssetFolderPicker';
import { callAssetFolder, type AssetFolderTarget } from './assetFolderIntegration';
import { collectCanvasNode } from "./canvasSidebar";
import { useMaxWorkflow } from "./useMaxWorkflow";
import { restoreModelKeys } from "./modelApi";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  Component,
  Suspense,
  lazy,
  type ReactNode,
} from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  Command,
  Folder,
  FolderOpen,
  Grid2X2,
  ImagePlus,
  Images,
  Layers3,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pencil,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import type { AngleSettings, Asset, Project, StudioState, View } from "./types";
import { initialState, makeProject } from "./data";
import {
  loadWorkspace,
  saveWorkspace,
  backupWorkspaceForRecovery,
} from "./storage";
import {
  importImage,
  now,
  recoverState,
  uid,
  validateImportedProject,
} from "./utils";
const Workbench = lazy(() => import("./components/Workbench"));
const Canvas = lazy(() => import("./components/Canvas"));
const ImageEditor = lazy(() => import("./components/ImageEditor"));
const Settings = lazy(() => import("./components/Settings"));
import {useDeliverableAssets} from './components/useDeliverableAssets';
const MultiAngle = lazy(() => import("./components/MultiAngle"));
import QuickDetail from "./components/QuickDetail";
import TaskEntry from './components/TaskEntry';
import { entryLabels, type EntryIntent } from './taskEntry';
import { explicitTaskIntent } from './projectTaskRouting';
import { productionWorks } from './productionPlan';
import { productionSummary } from './productionPlan';
import { encodePart } from './inlineContent';
import BrandLibrary from "./components/BrandLibrary";
import LocalFiles from "./components/LocalFiles";
import { importLocalDocuments } from "./localLibrary";
import {
  activeModeProject,
  activateProjectMode,
  currentProjectMode,
  normalizeProjectModes,
  openModeProject,
  projectModeNames,
  resolveProjectMode,
  type ProjectMode,
} from "./projectMode";

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: string }
> {
  state = { error: "" };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  render() {
    return this.state.error ? (
      <div className="error-screen">
        <Sparkles size={32} />
        <h2>这个视图遇到了一点问题</h2>
        <p>{this.state.error}</p>
        <button className="button primary" onClick={() => location.reload()}>
          重新加载已保存的项目
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
const stageNames: Record<Project["stage"], string> = {
  intake: "资料准备",
  research: "设计研究",
  directions: "方向策划",
  samples: "样图确认",
  production: "批量制作",
  review: "待审核",
  complete: "已完成",
};
const taskNames = { fine: "对话与单图", set: "整套制作", quick: "自由画布" };
export default function App() {
  useDismissibleMenus();
  return (
    <ErrorBoundary>
      <ConfirmationProvider>
        <Studio />
      </ConfirmationProvider>
    </ErrorBoundary>
  );
}
function Studio() {
  const confirm = useConfirm();
  const [renameProjectId, setRenameProjectId] = useState<string | null>(null);
  const [librarySection, setLibrarySection] =
    useState<LibrarySection>("projects");
  const [libraryProjectId, setLibraryProjectId] = useState("");
  const [libraryExpanded, setLibraryExpanded] = useState(true);
  const [assetFolderTarget, setAssetFolderTarget] = useState<AssetFolderTarget | null>(null);
  const [collectionTarget, setCollectionTarget] = useState<{ projectId: string; assetIds: string[] } | null>(null);
  const [assetFolderRequest, setAssetFolderRequest] = useState<(AssetFolderTarget & { id: string; assetIds: string[] }) | null>(null);
  const [workbenchPanelProjectId, setWorkbenchPanelProjectId] = useState("");
  const [state, setState] = useState<StudioState | null>(null);
  useLayoutEffect(() => { applyBrowserAppearance(state?.view, state?.activeMode); }, [state?.view, state?.activeMode]);
  const [loadError, setLoadError] = useState("");
  useMaxWorkflow(state, setState);
  const [saveStatus, setSaveStatus] = useState("正在加载");
  const exportBusy = useRef(false);
  const [exportingProject, setExportingProject] = useState(false);
  const [toast, setToast] = useState("");
  const [newTask, setNewTask] = useState<Project["category"] | null>(null);
  const [editor, setEditor] = useState<{
    initialPrompt?: string;
    asset: Asset;
    projectId: string;
    canvasId?: string;
  } | null>(null);
  const [detail, setDetail] = useState(false);
  const [angleRunRequest, setAngleRunRequest] = useState<{id:string;nodeId:string;projectId:string;canvasId?:string} | null>(null);
  const [promptDraft, setPromptDraft] = useState<PromptEntry | null>(null);
  const [angleTarget, setAngleTarget] = useState<{
    asset: Asset;
    projectId: string;
    nodeId?: string;
    canvasId?: string;
    initialSettings?: AngleSettings;
  } | null>(null);
  const [help, setHelp] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const flushWorkspace = useCallback(() => {
    // Dragging stays local for smooth rendering, but explicit saves must include it.
    flushSync(() => window.dispatchEvent(new Event("studio:flush-canvas-edits")));
    const current = stateRef.current;
    return current ? saveWorkspace(current) : Promise.reject(new Error("项目尚未加载"));
  }, []);
  const navigationHistory = useRef<Array<{ view: View; projectId: string; mode: ProjectMode }>>([]);
  const previousLocation = useRef<{ view: View; projectId: string; mode: ProjectMode } | null>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (!state) return;
    const next = { view: state.view, projectId: state.activeProjectId, mode: currentProjectMode(state) };
    const previous = previousLocation.current;
    if (previous && (previous.view !== next.view || previous.projectId !== next.projectId)) {
      if (!returning.current) navigationHistory.current.push(previous);
      navigationHistory.current = navigationHistory.current.slice(-30);
    }
    returning.current = false;
    previousLocation.current = next;
  }, [state?.view, state?.activeProjectId, state?.activeMode]);
  const goBack = () => {
    const current = stateRef.current;
    if (!current) return;
    const previous = navigationHistory.current.pop();
    returning.current = true;
    if (previous) {
      const available = current.projects.some(p => p.id === previous.projectId && isActiveItem(p));
      setState({ ...current, view: available || !["canvas", "workbench"].includes(previous.view) ? previous.view : "home", activeProjectId: available ? previous.projectId : current.activeProjectId, activeMode: previous.mode });
    } else {
      const view = !["canvas", "workbench"].includes(current.view) && activeModeProject(current) ? currentProjectMode(current) : "home";
      setState({ ...current, view });
    }
  };
  const [updatesRequest, setUpdatesRequest] = useState(0);
  const [profileRequest, setProfileRequest] = useState(0);
  useEffect(() => {
    const flush = (event: Event) => {
      const { resolve, reject } = (
        event as CustomEvent<{
          resolve: () => void;
          reject: (reason: unknown) => void;
        }>
      ).detail;
      void flushWorkspace().then(resolve, reject);
    };
    const openUpdates = () => {
      setUpdatesRequest((value) => value + 1);
      setState((previous) =>
        previous ? { ...previous, view: "settings" } : previous,
      );
    };
    window.addEventListener("studio:flush-workspace", flush);
    window.addEventListener("studio:open-updates", openUpdates);
    return () => {
      window.removeEventListener("studio:flush-workspace", flush);
      window.removeEventListener("studio:open-updates", openUpdates);
    };
  }, [flushWorkspace]);
  const notify = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3800);
  }, []);
  useEffect(() => {
    const adopt = (event: Event) => {
      const { projectId, conversationId, messageId } = (event as CustomEvent).detail || {};
      const current = stateRef.current;
      const canonical = current?.projects.find(item => item.id === projectId && isActiveItem(item));
      if (!current || !canonical) return;
      try {
        const adopted = adoptConversationProposal(canonical, conversationId, messageId);
        setState({ ...current, activeProjectId: projectId, activeMode: 'workbench', view: 'workbench', projects: current.projects.map(item => item.id === projectId ? adopted : item) });
        window.dispatchEvent(new CustomEvent('studio:proposal-adopted', { detail: { projectId, text: adopted.composerDraft?.map(encodePart).join('') || '' } }));
        notify('方案与来源已回到主任务，确认输入后继续制作。');
      } catch (error) { notify((error as Error).message); }
    };
    window.addEventListener('studio:adopt-proposal', adopt);
    return () => window.removeEventListener('studio:adopt-proposal', adopt);
  }, [notify]);
  useEffect(() => {
    let active = true;
    loadWorkspace()
      .then(async (saved) => {
        await restoreModelKeys().catch((error) => {
          if (active)
            notify(
              error instanceof Error ? error.message : "本机密钥读取失败。",
            );
        });
        if (saved && saved.version !== 1) {
          await backupWorkspaceForRecovery();
          throw new Error("版本不受支持");
        }
        if (saved?.projects.some(p => p.projectSchema !== 2)) await backupWorkspaceForRecovery();
        const recovered = saved ? recoverState(saved) : initialState();
        let released = releaseWorkspace(recovered);
        if (released !== recovered) {
          try {
            await backupWorkspaceForRecovery();
          } catch {
            released = recovered;
          }
        }
        if (active) setState(ensureBrandLibrary(normalizeProjectModes(released)));
      })
      .catch((error) => {
        // Never overwrite an unreadable workspace (or its existing recovery point)
        // with a fresh default state.
        if (active) setLoadError(error instanceof Error ? error.message : "本地资料读取失败");
      });
    return () => {
      active = false;
    };
  }, [notify]);
  useEffect(() => {
    if (!state) return;
    setSaveStatus("保存中");
    let active = true;
    let idle: number | undefined;
    const persist = () => {
      idle = undefined;
      void saveWorkspace(state)
        .then(() => {
          if (active) setSaveStatus("已保存到本机");
          void observeProjectLearning(state.projects).catch(error => notify("自动记忆未完成：" + error.message));
        })
        .catch(() => {
          if (active) {
            setSaveStatus("保存失败");
            notify("本地保存失败，请导出项目备份。");
          }
        });
    };
    const timer = setTimeout(() => {
      // IndexedDB clones synchronously at put(); don't start that work in a
      // busy interaction frame. Explicit saves and update backups still flush.
      if (typeof window.requestIdleCallback === "function")
        idle = window.requestIdleCallback(persist, { timeout: 1500 });
      else persist();
    }, 450);
    return () => {
      active = false;
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [state, notify]);
  const patchState = useCallback(
    (patch: Partial<StudioState>) =>
      setState((prev) => (prev ? { ...prev, ...patch } : prev)),
    [],
  );
  const navigate = useCallback((view: View) => {
    if (view === "assets") {
      setLibraryExpanded(true);
      setLibrarySection("projects");
      setLibraryProjectId("");
    }
    setState((prev) =>
      prev
        ? view === "workbench" || view === "canvas"
          ? activateProjectMode(prev, view)
          : { ...prev, view }
        : prev,
    );
  }, []);
  const targetProjectId = state?.activeProjectId;
  const useAssetFolder = (folderId: string, target: AssetFolderTarget) => {
    const current = stateRef.current;
    if (!current) return;
    const result = callAssetFolder(current, folderId, target);
    setState({ ...result.state, activeProjectId: target.projectId, activeMode: target.mode, view: target.mode });
    if (target.mode === "workbench") setAssetFolderRequest({ ...target, id: uid("folder-call"), assetIds: result.assets.map(a => a.id) });
    if (target.mode === "canvas") notify(`已调用 ${result.assets.length} 张文件夹资产，并在画布中归组。`);
  };
  const updateProjectById = useCallback(
    (targetProjectId: string | undefined, patch: Partial<Project>, activeOnly = false, base?: Project) =>
      setState((prev) =>
        prev
          ? {
              ...prev,
              projects: prev.projects.map((p) =>
                p.id === targetProjectId && (!activeOnly || isActiveItem(p))
                  ? {
                      ...p,
                      ...mergeSharedPatch(p, patch, base),
                      ...(patch.assets && !patch.designSets
                        ? {
                            designSets: patch.assets
                              .filter(
                                (a) =>
                                  a.parentId &&
                                  !p.assets.some((old) => old.id === a.id),
                              )
                              .reduce(
                                (sets, a) =>
                                  editedSetVersion(sets, a.parentId!, a.id),
                                p.designSets,
                              ),
                          }
                        : {}),
                      updatedAt: now(),
                    }
                  : p,
              ),
            }
          : prev,
      ),
    [],
  );
  const updateConversationById = useCallback((id: string, conversationId: string, patch: Partial<Project>, base?: Project) => {
    setState(prev => prev ? {...prev, projects: prev.projects.map(p => p.id === id && isActiveItem(p) ? {
      ...patchConversation(p, conversationId, patch, base),
      ...(patch.assets && !patch.designSets ? {designSets:patch.assets.filter(a=>a.parentId&&!p.assets.some(old=>old.id===a.id)).reduce((sets,a)=>editedSetVersion(sets,a.parentId!,a.id),p.designSets)} : {}),
      updatedAt:now()
    } : p)} : prev);
  }, []);
  const updateCanvasById = useCallback((id: string, canvasId: string, patch: Partial<Project>, base?: Project) => {
    setState(prev => prev ? { ...prev, projects: prev.projects.map(p => p.id === id && isActiveItem(p) ? { ...patchCanvas(p, canvasId, mergeSharedPatch(p, patch, base)), updatedAt: now() } : p) } : prev);
  }, []);
  const updateProject = useCallback(
    (patch: Partial<Project>) => {
      const current = stateRef.current; const p = current?.projects.find(p => p.id === targetProjectId);
      if (p && currentProjectMode(current!) === "canvas") updateCanvasById(p.id, normalizeProject(p).activeCanvasId!, patch);
      else if (p) updateConversationById(p.id, activeConversationId(p), patch);
    },
    [targetProjectId, updateConversationById, updateCanvasById],
  );
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        flushWorkspace()
          .then(() => notify("项目已保存到本机"))
          .catch(() => notify("保存失败，请导出备份"));
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setNewTask(
          stateRef.current && currentProjectMode(stateRef.current) === "canvas"
            ? "quick"
            : "set",
        );
      }
      if (e.key === "Escape") {
        setNewTask(null);
        setHelp(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [notify, flushWorkspace]);
  if (!state)
    return (
      <div className="boot">
        <div className="brand-symbol">
          <img
            src="/images/twin-stars-icon.png"
            alt="Twin Stars"
            style={{ width: 44, height: 44 }}
          />
        </div>
        <b>Twin Stars Studio</b>
        {loadError ? <><p role="alert">{loadError}。原项目已保留，未覆盖任何记录。</p><button className="button secondary" onClick={() => location.reload()}>重新加载</button></> : <Loader2 className="spin" size={18} />}
      </div>
    );
  const mode = currentProjectMode(state);
  const activeProject = activeModeProject(state);
  const project = activeProject && (mode === "canvas" ? canvasProject(activeProject) : conversationProject(activeProject));
  const allModeProjects = state.projects;
  const modeProjects = pinnedFirst(allModeProjects.filter(isActiveItem));
  const isCanvas = mode === "canvas";
  const newCurrentProject = () =>
    setNewTask(mode === "canvas" ? "quick" : "fine");
  const openProject = (id: string, view?: View) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = openModeProject(prev, id);
      const target = next.projects.find(item => item.id === id);
      return target && (view === 'canvas' || view === 'workbench') && projectSupports(target, view) ? { ...next, activeMode: view, view } : next;
    });
  };
  const manageProject = async (id: string, action: LifecycleAction) => {
    const target = stateRef.current?.projects.find((p) => p.id === id);
    if (!target) return;
    if (
      action === "purge" &&
      !(await confirm({
        title: "彻底删除项目？",
        description:
          "“" +
          target.name +
          "”的项目记录、画布和对话将无法恢复。其他项目副本和电脑上的源文件不受影响。",
      }))
    )
      return;
    try {
      if (action !== "restore" && window.studioDesktop?.services) {
        const run = await studioCall('coordinator.current', { projectId: id });
        if (run && !['complete', 'cancelled', 'delivered_unreviewed'].includes(run.status)) {
          await studioCall(action === 'purge' ? 'runs.cancel' : 'runs.pause', { id: run.id });
        }
      }
      const current = stateRef.current;
      if (!current) return;
      const next = changeProjectLifecycle(current, id, action);
      stateRef.current = next;
      setState(next);
      notify(
        action === "archive"
          ? "项目已归档，可在已归档中恢复。"
          : action === "trash"
            ? "项目已移到回收站，可随时恢复。"
            : action === "restore"
              ? "项目已恢复，自动任务保持暂停。"
              : "项目已彻底删除。",
      );
    } catch (error) {
      notify((error as Error).message);
    }
  };
  const toggleProjectPin = (id: string) => setState(prev => prev ? {
    ...prev, projects: prev.projects.map(p => p.id === id ? { ...p, pinnedAt: p.pinnedAt ? undefined : new Date().toISOString() } : p),
  } : prev);
  const manageProjectItem = async (projectId: string, kind: ProjectItemKind, id: string, action: LifecycleAction) => {
    if (action === 'purge' && !(await confirm({ title: '彻底删除子项目？', description: '该子项目的画布或对话将无法恢复。共享素材和其他子项目会保留。' }))) return;
    try {
      const current = stateRef.current;
      const target = current?.projects.find(p => p.id === projectId);
      if (!current || !target) return;
      const nextProject = changeProjectItemLifecycle(target, kind, id, action);
      const next = { ...current, projects: current.projects.map(p => p.id === projectId ? nextProject : p),
        view: current.activeProjectId === projectId && !projectSupports(nextProject, currentProjectMode(current)) ? 'home' as const : current.view };
      stateRef.current = next;
      setState(next);
      notify(action === 'archive' ? '子项目已归档，可在项目下方恢复。' : action === 'trash' ? '子项目已移到回收站，可在项目下方恢复。' : action === 'restore' ? '子项目已恢复。' : '子项目已彻底删除。');
    } catch (error) { notify((error as Error).message); }
  };
  const convertCurrentProject = (
    targetMode: ProjectMode,
    extraAsset?: Asset,
  ) => {
    if (!project) return;
    const p = normalizeProject(state.projects.find(p => p.id === project.id)!);
    let next = p;
    if (extraAsset && targetMode === 'canvas') {
      const view = canvasProject(p);
      next = patchCanvas(p, view.activeCanvasId!, {
        assets: p.assets.some(a => a.id === extraAsset.id) ? p.assets : [...p.assets, extraAsset],
        nodes: view.nodes.some(n => n.data.assetId === extraAsset.id) ? view.nodes : [...view.nodes, { id: uid('node'), type: 'studio', position: { x: 120 + view.nodes.length * 30, y: 100 + view.nodes.length * 30 }, data: { kind: 'image', label: extraAsset.name, assetId: extraAsset.id, url: extraAsset.url, width: extraAsset.width, height: extraAsset.height, locked: true } }],
      });
    }
    setState(prev => prev ? { ...prev, projects: prev.projects.map(item => item.id === p.id ? next : item), activeProjectId: p.id, activeMode: targetMode, view: targetMode } : prev);
    return next;
  };
  const sendToCanvas = (asset: Asset) => {
    if (!project) return;
    if (!isActiveItem(asset)) {
      notify("这张图片已归档或移入回收站，请先在素材库恢复后再创建画布副本。");
      return;
    }
    convertCurrentProject('canvas', asset);
    notify('图片已加入关联画布，共享资料与版本已保留');
  };
  const openAngle = (asset: Asset, nodeId?: string) => {
    if (!project) return;
    const node = project.nodes.find(
      (n) => n.id === nodeId && n.data.operation === "angle",
    );
    setAngleTarget({
      asset,
      projectId: project.id,
      nodeId: node?.id,
      canvasId: project.activeCanvasId,
      initialSettings: node?.data.angle as AngleSettings | undefined,
    });
  };
  const applyAngle = (angle: AngleSettings, replacement?: Asset, runImmediately = false) => {
    if (!angleTarget) return;
    const { projectId, nodeId, canvasId } = angleTarget;
    const asset = replacement || angleTarget.asset;
    const angleNodeId = nodeId || uid("angle");
    const { backReference: _backReference, ...angleParams } = angle;
    setState((prev) => {
      if (!prev) return prev;
      const owner = prev.projects.find((p) => p.id === projectId);
      if (!owner) return prev;
      const ownerMode = "canvas" as const;
      return {
        ...prev,
        activeProjectId: projectId,
        activeMode: ownerMode,
        lastProjectByMode: {
          ...prev.lastProjectByMode,
          [ownerMode]: projectId,
        },
        view: ownerMode,
        projects: prev.projects.map((canonical) => {
          if (canonical.id !== projectId) return canonical;
          const p = canvasProject(canonical, canvasId);
          let nodes: typeof p.nodes = p.nodes.map(n => ({ ...n, selected: false }));
          let source = nodes.find(
            (n) => n.data.assetId === asset.id && n.data.operation !== "angle",
          );
          if (!source) {
            source = {
              id: uid("source"),
              type: "studio",
              position: { x: 120, y: 120 },
              data: {
                kind: "image",
                label: asset.name,
                url: asset.url,
                assetId: asset.id,
                width: asset.width,
                height: asset.height,
                locked: true,
              },
            };
            nodes.push(source);
          }
          const position = { ...source.position };
          let parentId = source.parentId;
          const seen = new Set<string>();
          while (parentId && !seen.has(parentId)) {
            seen.add(parentId);
            const parent = nodes.find((n) => n.id === parentId);
            if (!parent) break;
            position.x += parent.position.x;
            position.y += parent.position.y;
            parentId = parent.parentId;
          }
          const id = angleNodeId;
          const data = {
            kind: "generate" as const,
            operation: "angle",
            angle,
            params: { ...angleParams },
            primaryReferenceId: source.id,
            sourceAssetId: asset.id,
            assetId: asset.id,
            url: asset.url,
            label: `${angle.mode === "subject" ? "主体" : "摄像头"}多角度 · ${asset.name}`,
            prompt:
              "以参考图片为产品身份，保护产品结构、颜色、材质与标识。仅在模型支持视角编辑时执行。",
            modelId:
              p.generationModelId ||
              projectMemberModels(p, prev.models).find((m) =>
                m.capabilities.includes("image"),
              )?.id,
            sizeMode: "auto" as const,
            width: asset.width,
            height: asset.height,
            resolution: "2K",
            language: p.language,
            locked: true,
            status: "参数待执行",
          };
          if (nodeId && nodes.some((n) => n.id === nodeId)) {
            nodes = nodes.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      angle,
                      params: { ...n.data.params, ...angleParams },
                      assetId: asset.id, sourceAssetId: asset.id, url: asset.url, primaryReferenceId: source.id,
                      status: "参数待执行",
                    },
                  }
                : n,
            );
            const affected = new Set([nodeId]);
            let count = 0;
            do {
              count = affected.size;
              for (const node of nodes)
                if (affected.has(node.id) && node.parentId)
                  affected.add(node.parentId);
              for (const edge of p.edges)
                if (affected.has(edge.source)) affected.add(edge.target);
            } while (count !== affected.size);
            nodes = nodes.map((n) =>
              affected.has(n.id) && n.data.kind === "result"
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      stale: true,
                      status: "输入已修改 · 历史结果",
                    },
                  }
                : n,
            );
          } else {
            nodes.push({
              id,
              type: "studio",
              position: { x: position.x + 360, y: position.y },
              data,
              selected: true,
            });
          }
          return patchCanvas(canonical, p.activeCanvasId!, {
            activeCanvasId: p.activeCanvasId,
            updatedAt: now(),
            nodes,
            assets: p.assets.some(a => a.id === asset.id) ? p.assets : [...p.assets, asset],
            edges: nodeId
              ? [...p.edges.filter(e => e.target !== nodeId || (e.targetHandle && e.targetHandle !== "in:source")), { id: uid("edge"), source: source.id, target: nodeId, type: "default" }]
              : [
                  ...p.edges,
                  {
                    id: uid("edge"),
                    source: source.id,
                    target: id,
                    type: "default",
                  },
                ],
          });
        }),
      };
    });
    setAngleTarget(null);
    if (runImmediately) setAngleRunRequest({id:uid("run-angle"),nodeId:angleNodeId,projectId,canvasId});
    notify(runImmediately ? "已应用角度，准备使用项目图片模型生成。" : "多角度参数已保存为节点，原图保留；当前未执行真实视角生成。");
  };
  const saveEdited = (asset: Asset) => {
    if (!editor) return;
    const pid = editor.projectId;
    setState((prev) =>
      prev
        ? {
            ...prev,
            projects: prev.projects.map((canonical) => {
              if (canonical.id !== pid) return canonical;
              if (!editor.canvasId) return { ...canonical, updatedAt: now(), assets: [...canonical.assets, asset], designSets: editedSetVersion(canonical.designSets, editor.asset.id, asset.id), ...(asset.productionBinding ? { selectedWorkKey: asset.productionBinding.key, selectedCandidateByWork: { ...canonical.selectedCandidateByWork, [asset.productionBinding.key]: asset.id }, workspaceSection: "works" as const } : {}) };
              const p = canvasProject(canonical, editor.canvasId);
              const sourceNode = p.nodes.find(
                (n) => n.data.assetId === editor.asset.id,
              );
              const sourcePosition = {
                x: sourceNode?.position.x ?? 100,
                y: sourceNode?.position.y ?? 200,
              };
              let parentId = sourceNode?.parentId;
              const ancestors = new Set<string>();
              while (parentId && !ancestors.has(parentId)) {
                ancestors.add(parentId);
                const parent = p.nodes.find((node) => node.id === parentId);
                if (!parent) break;
                sourcePosition.x += parent.position.x;
                sourcePosition.y += parent.position.y;
                parentId = parent.parentId;
              }
              const nodeId = uid("node");
              return patchCanvas(canonical, editor.canvasId, {
                updatedAt: now(),
                assets: [...p.assets, asset],
                designSets: editedSetVersion(
                  p.designSets,
                  editor.asset.id,
                  asset.id,
                ),
                stage: p.stage === "complete" ? "review" : p.stage,
                nodes: [
                  ...p.nodes,
                  {
                    id: nodeId,
                    type: "studio",
                    position: {
                      x: sourcePosition.x + 370,
                      y: sourcePosition.y,
                    },
                    data: {
                      label: asset.name,
                      kind: "result",
                      assetId: asset.id,
                      url: asset.url,
                      width: asset.width,
                      height: asset.height,
                      status: "待审核",
                    },
                  },
                ],
                edges: sourceNode
                  ? [
                      ...p.edges,
                      {
                        id: uid("edge"),
                        source: sourceNode.id,
                        target: nodeId,
                      },
                    ]
                  : p.edges,
              });
            }),
          }
        : prev,
    );
    setEditor(null);
    notify(`已保存 V${asset.version}，原图保留，新版本待审核`);
  };
  const createProject = (
    name: string,
    category: Project["category"],
    platform: string,
    demo: boolean,
  ) => {
    const p = normalizeProject({ ...makeProject(name, category, demo), kind: category === "quick" ? "canvas" : category === "set" ? "decision" : "chat" });
    p.platform = platform;
    p.mode = category === "quick" ? "canvas" : "workbench";
    setState((prev) =>
      prev
        ? openModeProject({ ...prev, projects: [p, ...prev.projects] }, p.id)
        : prev,
    );
    setNewTask(null);
    notify("项目已创建，开始你的设计");
  };
  const createGoalProject = async (text: string, intent: Exclude<EntryIntent, 'undecided'>, files: File[]) => {
    const category = intent === 'canvas' ? 'quick' : intent === 'set' ? 'set' : 'fine';
    const created = normalizeProject({ ...makeProject(text.slice(0, 36) || '未命名画布', category), kind: intent === 'canvas' ? 'canvas' : intent === 'set' ? 'decision' : 'chat', mode: intent === 'canvas' ? 'canvas' : 'workbench' });
    created.participantModelIds = (stateRef.current?.models || []).filter(model => model.status !== 'demo' && model.baseUrl.trim() && model.modelId.trim()).map(model => model.id);
    const images: Asset[] = [];
    for (const file of files.filter(file => file.type.startsWith('image/'))) images.push(await importImage(file));
    const imported = await importLocalDocuments(files.filter(file => !file.type.startsWith('image/')));
    created.assets = images; created.documents = imported.documents;
    const raw = text + images.map(asset => encodePart({ type: 'image', id: asset.id, label: asset.name, version: String(asset.version) })).join('');
    created.composerDraft = [{ type: 'text', text }, ...images.map(asset => ({ type: 'image' as const, id: asset.id, label: asset.name, version: String(asset.version) }))];
    created.composerSession = { documentIds: imported.documents.filter(doc => doc.content?.trim()).map(doc => doc.id), editingMessageId: null, beforeEdit: null };
    const directEdit = intent === 'single' && images.length === 1 && explicitTaskIntent(text, 0) === 'edit';
    if (intent !== 'canvas' && !directEdit && text.trim()) created.entryRequest = { id: uid('entry'), text: raw, intent };
    if (directEdit) {
      created.requirements = [{ id: uid('req'), title: text.slice(0, 48), description: text, copy: '', size: `${images[0].width} × ${images[0].height}`, confirmed: true, language: created.language }];
      const work = productionWorks(created)[0];
      images[0].productionBinding = { key: work.key, specification: work.specification };
      created.selectedWorkKey = work.key; created.workspaceSection = 'works';
    }
    if (intent === 'canvas') {
      created.nodes = images.map((asset, index) => ({ id: uid('node'), type: 'studio', position: { x: 80 + index * 360, y: 100 }, data: { kind: 'image', label: asset.name, assetId: asset.id, url: asset.url, width: asset.width, height: asset.height } }));
      created.canvases![0].nodes = created.nodes;
    }
    setState(previous => previous ? openModeProject({ ...previous, projects: [created, ...previous.projects] }, created.id) : previous);
    setNewTask(null);
    if (directEdit) setEditor({ asset: images[0], projectId: created.id, initialPrompt: text });
    notify(imported.warnings.join('；') || `${entryLabels[intent]}已打开`);
  };
  const importProject = async (file: File) => {
    try {
      if (file.size > (/\.zip$/i.test(file.name) ? 512 : 100) * 1024 * 1024)
        throw new Error("项目文件请小于 100 MB");
      const p = /\.zip$/i.test(file.name)
        ? (await (await import('./projectBundle')).importProjectBundle(file)).project
        : validateImportedProject(JSON.parse(await file.text()));
      Object.assign(p, normalizeProject(p));
      p.mode = resolveProjectMode(p);
      setState((prev) =>
        prev
          ? openModeProject({ ...prev, projects: [p, ...prev.projects] }, p.id)
          : prev,
      );
      notify("项目已导入");
    } catch (error) {
      notify(error instanceof Error ? error.message : "项目导入失败");
    }
  };
  const renderNav = (view: View, label: string, icon: ReactNode) => (
    <button
      key={view}
      className={`nav-item ${state.view === view ? "active" : ""}`}
      onClick={() => {
        if (view === "assets" && state.view === "assets") {
          setLibraryExpanded((expanded) => !expanded);
        } else navigate(view);
      }}
      aria-expanded={view === "assets" ? state.view === "assets" && libraryExpanded : undefined}
      aria-controls={view === "assets" ? "library-subnav" : undefined}
      title={label}
    >
      {icon}
      <span>{label}</span>
      {view === "assets" && (
        <small>{state.projects.filter(isActiveItem).length}</small>
      )}
    </button>
  );
  return (
    <Suspense
      fallback={
        <div className="boot">
          <Sparkles />
          <span>正在打开工作空间…</span>
        </div>
      }
    >
      <div
        className={`studio-shell apple-ui ${browserRedesignEnabled && ["settings", "skills"].includes(state.view) ? "browser-settings-view" : ""} ${isCanvas ? "canvas-mode" : ""} ${state.sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      >
        <aside className="sidebar" aria-label="项目与工作空间">
          <button
            className="brand"
            onClick={() => navigate("home")}
            title="Twin Stars Studio 首页"
          >
            <span className="brand-symbol">
              <img
                src="/images/twin-stars-icon.png"
                alt="Twin Stars"
                style={{ width: 40, height: 40, objectFit: "contain" }}
              />
            </span>
            <span>
              Twin Stars<small>Studio</small>
            </span>
          </button>
          <button
            className="new-project-button"
            onClick={newCurrentProject}
            title="新建项目"
          >
            <Plus size={18} />
            <span>新建项目</span>
            <kbd>Ctrl N</kbd>
          </button>
          <nav>
            {renderNav("home", "工作台", <LayoutGrid size={18} />)}
            {renderNav("projects", "项目", <FolderOpen size={18} />)}
            {renderNav("assets", "资源库", <Images size={18} />)}
            {state.view === "assets" && libraryExpanded && (
              <div className="library-subnav" id="library-subnav">
                <button
                  className={`nav-item ${librarySection === "projects" ? "active" : ""}`}
                  onClick={() => {
                    setLibrarySection("projects");
                    setLibraryProjectId("");
                  }}
                >
                  <FolderOpen size={15} />
                  <span>项目素材</span>
                </button>
                <button
                  className={`nav-item ${librarySection === "shared" ? "active" : ""}`}
                  onClick={() => setLibrarySection("shared")}
                >
                  <Star size={15} />
                  <span>公共资产库</span>
                </button>
                <button className={`nav-item ${librarySection === "prompts" ? "active" : ""}`} onClick={() => setLibrarySection("prompts")}><Star size={15}/><span>提示词库</span></button>
                {renderNav("brand", "品牌规范", <Palette size={15} />)}
              </div>
            )}
            {state.view === 'brand' && renderNav("brand", "品牌规范", <Palette size={18} />)}
          </nav>
          <div className="sidebar-recent">
            <div className="sidebar-section-label">
              {mode === "canvas" ? "最近画布项目" : "最近项目"}{" "}
              <button
                className="icon-button"
                title="新建项目"
                onClick={newCurrentProject}
              >
                <Plus size={13} />
              </button>
            </div>
            {modeProjects.slice(0, 12).map(p => <ProjectTree key={p.id} project={p} active={p.id === project?.id} mode={mode}
              onRenameProject={() => setRenameProjectId(p.id)}
              onProjectAction={action => void manageProject(p.id, action)}
              onTogglePin={() => toggleProjectPin(p.id)}
              onOpen={(view, id) => setState(prev => prev ? { ...prev, activeProjectId: p.id, activeMode: view, view, projects: prev.projects.map(item => item.id === p.id && id ? { ...normalizeProject(item), ...(view === 'canvas' ? {activeCanvasId:id} : {activeConversationId:id}) } : item) } : prev)}
              onAdd={() => setState(prev => prev ? { ...prev, activeProjectId: p.id, activeMode: 'canvas', view: 'canvas', projects: prev.projects.map(item => item.id === p.id ? addCanvas(item, uid('canvas'), '子画布 ' + normalizeProject(item).canvases!.length) : item) } : prev)}
              onAddConversation={() => setState(prev => prev ? {...prev,activeProjectId:p.id,activeMode:'workbench',view:'workbench',projects:prev.projects.map(item=>item.id===p.id?addConversation(item,uid('chat'),'子对话 ' + ((item.conversations?.length||0)+1)):item)}:prev)}
              onRenameItem={(kind,id,name) => setState(prev=>prev?{...prev,projects:prev.projects.map(item=>item.id===p.id?patchProjectItem(item,kind,id,{name:name.slice(0,120)}):item)}:prev)}
              onToggleItemPin={(kind,id) => setState(prev=>prev?{...prev,projects:prev.projects.map(item=>item.id===p.id?toggleProjectItemPin(item,kind,id):item)}:prev)}
              onItemAction={(kind,id,action) => void manageProjectItem(p.id,kind,id,action)}
            />)}
          </div>
          <div className="sidebar-bottom">
            {renderNav("settings", "设置与连接", <Settings2 size={18} />)}
            <button className="profile profile-button" aria-label="个人资料" onClick={() => {setProfileRequest(n=>n+1);navigate('settings');}}>
              <div className="user-avatar">{state.personalProfile?.avatar ? <img src={state.personalProfile.avatar} alt="个人头像"/> : (state.personalProfile?.name || '设计师').slice(0,1)}</div>
              <div>
                <b>{state.personalProfile?.name || '设计师'}</b>
                <small>{state.teamName}</small>
              </div>
              <ChevronDown size={15} />
            </button>
          </div>
        </aside>
        <main className="main-shell">
          <header className="topbar">
            <div className="topbar-left">
              {state.view !== "home" && (
                <button className="button secondary workspace-back" onClick={goBack} aria-label="返回上一页" title="返回上一页">
                  <ArrowLeft size={15} />返回
                </button>
              )}
              <button
                className="icon-button"
                title={state.sidebarCollapsed ? "展开侧栏" : "收起侧栏"}
                aria-label={
                  state.sidebarCollapsed ? "展开项目侧栏" : "收起项目侧栏"
                }
                aria-expanded={!state.sidebarCollapsed}
                onClick={() =>
                  patchState({ sidebarCollapsed: !state.sidebarCollapsed })
                }
              >
                {state.sidebarCollapsed ? (
                  <PanelLeftOpen size={18} />
                ) : (
                  <PanelLeftClose size={18} />
                )}
              </button>
              {project && ["workbench", "canvas"].includes(state.view) ? (
                <button
                  className="project-title-rename"
                  title="双击重命名项目"
                  aria-label="重命名当前项目"
                  onDoubleClick={() => setRenameProjectId(project.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === 'F2') {
                      event.preventDefault(); setRenameProjectId(project.id);
                    }
                  }}
                >
                  <span className="breadcrumb">{project.name}</span><span className="project-view-tag" data-kind={mode === "canvas" ? "canvas" : "chat"}>{mode === "canvas" ? "Canvas" : "Chat"}</span>
                </button>
              ) : (
                <span className="breadcrumb">
                  {state.view === "home"
                    ? "工作台"
                    : state.view === 'projects' ? '项目'
                    : state.view === "settings" || state.view === "skills"
                      ? "设置中心"
                      : state.view === "brand"
                        ? "品牌规范"
                        : state.view === "assets"
                          ? (librarySection === "prompts" ? "提示词库" : librarySection === "shared" ? "资产库" : "项目素材")
                          : project?.name || projectModeNames[mode]}
                </span>
              )}
              {isCanvas && project && <select className="canvas-view-picker" aria-label="切换画布" value={project.activeCanvasId} onChange={e => {
                const id = e.target.value;
                if (id === '__new') { setState(prev => prev ? { ...prev, projects: prev.projects.map(p => p.id === project.id ? addCanvas(p, uid('canvas'), `子画布 ${p.canvases?.length || 1}`) : p) } : prev); }
                else updateProjectById(project.id, { activeCanvasId: id });
              }}>{pinnedFirst(project.canvases?.filter(isActiveItem) || []).map(c => <option key={c.id} value={c.id}>{c.pinnedAt ? '↑ ' : ''}{c.name}</option>)}<option value="__new">＋ 新建子画布</option></select>}
            </div>
            {(state.view === "workbench" || state.view === "canvas") && <div className="mode-switch">
              <button
                className={mode === "workbench" ? "active" : ""}
                onClick={() => navigate("workbench")}
              >
                <MessageSquare size={15} />
                ChatStars
              </button>
              <button
                className={mode === "canvas" ? "active" : ""}
                onClick={() => navigate("canvas")}
              >
                <Grid2X2 size={15} />
                无限画布
              </button>
            </div>}
            <div className="topbar-right">
              {mode === "canvas" &&
                project?.linkedWorkbenchId &&
                state.projects.some(
                  (p) => isActiveItem(p) && p.id === project.linkedWorkbenchId,
                ) && (
                  <button
                    className="button secondary project-convert"
                    onClick={() => {
                      setWorkbenchPanelProjectId(project.linkedWorkbenchId!);
                      openProject(project.linkedWorkbenchId!);
                    }}
                  >
                    返回来源工作台
                  </button>
                )}
              {(state.view === "workbench" || state.view === "canvas") && project && project.kind !== "canvas" && (
                <button
                  className="button secondary project-convert"
                  title="打开同一项目的关联视图"
                  onClick={() =>
                    convertCurrentProject(
                      mode === "canvas" ? "workbench" : "canvas",
                    )
                  }
                >
                  <ArrowLeftRight size={14} />
                  {mode === "canvas" ? "打开 ChatStars" : "打开关联画布"}
                </button>
              )}
              {saveStatus === '保存失败' && <span role="alert"
                className={`save-status ${saveStatus === "保存失败" ? "save-error" : ""}`}
              >
                <span />
                {saveStatus}
              </span>}
              <button
                className="icon-button"
                title={exportingProject ? '正在打包项目与原文件…' : '导出项目资料包（含可用原文件）'}
                disabled={exportingProject}
                onClick={async () => {
                  if (!project || exportBusy.current) return;
                  exportBusy.current = true; setExportingProject(true);
                  notify('正在打包项目与原文件…');
                  try {
                    const result = await (await import('./projectBundle')).exportProjectBundle(project);
                    notify(result.missing.length ? `资料包已导出，${result.missing.length} 份原文件未找到，详见包内缺失清单；请保留源目录。` : `资料包已导出，包含 ${result.originals} 份原文件；后台执行记录和密钥不包含在内。`);
                  } catch (error) { notify((error as Error).message); }
                  finally { exportBusy.current = false; setExportingProject(false); }
                }}
              >
                <ArrowDownToLine size={17} />
              </button>
            </div>
          </header>
          <div className={`view-container view-${state.view}`}>
            {(state.view === "home" || state.view === 'projects') && (
              <Home
                projectsOnly={state.view === 'projects'}
                onStart={createGoalProject}
                state={{ ...state, projects: allModeProjects }}
                onManage={(id, action) => void manageProject(id, action)}
                onRename={setRenameProjectId}
                onTogglePin={toggleProjectPin}
                onNew={setNewTask}
                onOpen={openProject}
                onDemo={() => {
                  const demo = state.projects.find(p => p.workflowDemo && isActiveItem(p));
                  if (demo) { openProject(demo.id); return; }
                  const created = normalizeProject(makeFlowDemoProject());
                  setState(previous => previous ? openModeProject({ ...previous, projects: [created, ...previous.projects] }, created.id) : previous);
                }}
                onImport={importProject}
              />
            )}
            {state.projects.filter(isActiveItem).flatMap(p => [...(isActiveItem(p.rootConversationState || {}) ? [conversationProject(p,rootConversationId(p))] : []), ...(p.conversations||[]).filter(isActiveItem).map(c=>conversationProject(p,c.id))]).map((sessionProject) => (
              <ProjectSession
                key={`workbench:${sessionProject.id}:${sessionProject.activeConversationId}`}
                sessionKey={sessionProject.activeConversationId === rootConversationId(sessionProject) ? `workbench:${sessionProject.id}` : `workbench:${sessionProject.id}:${sessionProject.activeConversationId}`}
                visible={
                  state.view === "workbench" &&
                  project?.id === sessionProject.id && project.activeConversationId === sessionProject.activeConversationId
                }
              >
                <ProjectConversationContext.Provider value={state.projects.find(p=>p.id===sessionProject.id)!}><Workbench
                  key={sessionProject.id}
                  initialPanelOpen={
                    workbenchPanelProjectId === sessionProject.id ||
                    !!sessionProject.linkedWorkbenchId
                  }
                  project={sessionProject}
                  models={state.models}
                  onAssetFolders={() => setAssetFolderTarget({ projectId: sessionProject.id, mode: "workbench", conversationId: sessionProject.activeConversationId })}
                  assetFolderRequest={assetFolderRequest?.mode === "workbench" && assetFolderRequest.projectId === sessionProject.id && assetFolderRequest.conversationId === sessionProject.activeConversationId ? assetFolderRequest : undefined}
                  onAssetFolderRequestHandled={() => setAssetFolderRequest(null)}
                  personas={state.personas}
                  onChange={(patch) =>
                    updateConversationById(sessionProject.id, sessionProject.activeConversationId!, patch, sessionProject)
                  }
                  onCanvas={sendToCanvas}
                  onCollect={assets => setCollectionTarget({ projectId: sessionProject.id, assetIds: assets.map(asset => asset.id) })}
                  onEdit={(asset) =>
                    setEditor({ asset, projectId: sessionProject.id })
                  }
                  onAngle={openAngle}
                  onNotify={notify}
                  onSettings={() => navigate("settings")}
                  onBrand={() => navigate('brand')}
                /></ProjectConversationContext.Provider>
              </ProjectSession>
            ))}
            {state.projects.filter(isActiveItem).flatMap(p => normalizeProject(p).canvases!.filter(isActiveItem).map(c => canvasProject(p, c.id))).map((sessionProject) => (
              <ProjectSession
                key={`canvas:${sessionProject.id}:${sessionProject.activeCanvasId}`}
                sessionKey={`canvas:${sessionProject.id}:${sessionProject.activeCanvasId}`}
                visible={
                  state.view === "canvas" && project?.id === sessionProject.id && project.activeCanvasId === sessionProject.activeCanvasId
                }
              >
                <div className="canvas-project-session">
                  {!browserRedesignEnabled && <ProjectMembers
                    project={sessionProject}
                    models={state.models}
                    onChange={(patch) =>
                      updateCanvasById(sessionProject.id, sessionProject.activeCanvasId!, patch, sessionProject)
                    }
                    onSettings={() => navigate("settings")}
                  />}
                  <Canvas
                    key={sessionProject.id}
                    project={sessionProject}
                    models={projectMemberModels(sessionProject, state.models)}
                    availableModels={state.models}
                    onBrand={() => navigate('brand')}
                    onAssetFolders={() => setAssetFolderTarget({ projectId: sessionProject.id, mode: "canvas", canvasId: sessionProject.activeCanvasId })}
                    onChange={(patch) =>
                      updateCanvasById(sessionProject.id, sessionProject.activeCanvasId!, patch, sessionProject)
                    }
                    onEdit={(asset) =>
                      setEditor({ asset, projectId: sessionProject.id, canvasId: sessionProject.activeCanvasId })
                    }
                    onAngle={openAngle}
                    onNotify={notify}
                    onSettings={() => navigate("settings")}
                    onDetail={() => setDetail(true)}
                    requestedRun={angleRunRequest?.projectId === sessionProject.id && (!angleRunRequest.canvasId || angleRunRequest.canvasId === sessionProject.activeCanvasId) ? angleRunRequest : undefined}
                    onRequestedRunHandled={()=>setAngleRunRequest(null)}
                    promptTemplates={libraryEntries(state).filter(e => e.kind === "template" && !e.deletedAt)}
                    onSavePrompt={(nodeId) => { try { setPromptDraft(promptFromNode(sessionProject,nodeId)); } catch (e) { notify((e as Error).message); } }}
                    onCollect={(nodeId) => {
                      const node = sessionProject.nodes.find(
                        (n) => n.id === nodeId,
                      );
                      const asset = sessionProject.assets.find(
                        (a) => a.id === node?.data.assetId,
                      );
                      if (
                        !node?.data.url ||
                        !isActiveItem(sessionProject) ||
                        (asset && !isActiveItem(asset))
                      ) {
                        notify("请先恢复项目或素材，再收藏到公共资产库。");
                        return;
                      }
                      setState((prev) =>
                        prev
                          ? collectCanvasNode(prev, sessionProject.id, nodeId, sessionProject.activeCanvasId)
                          : prev,
                      );
                      notify("已收藏到公共资产库，可在其他项目中复用。");
                    }}
                  />
                </div>
              </ProjectSession>
            ))}
            <ProjectSession
              sessionKey="settings"
              visible={state.view === "settings" || state.view === "skills"}
            >
              <Settings
                onClose={goBack}
                profileRequest={profileRequest}
                onAllProjects={() => navigate('home')}
                initialSection={state.view === "skills" ? "skills" : undefined}
                project={project || undefined}
                onProjectChange={updateProject}
                onOpenProject={() => navigate("workbench")}
                state={state}
                onChange={patchState}
                onNotify={notify}
                updatesRequest={updatesRequest}
                onUseModel={(modelId) => {
                  setState((previous) => {
                    if (!previous) return previous;
                    let next =
                      previous.activeProjectId &&
                      previous.projects.some(
                        (p) =>
                          p.id === previous.activeProjectId && isActiveItem(p),
                      )
                        ? openModeProject(previous, previous.activeProjectId)
                        : activateProjectMode(previous, "workbench");
                    if (!next.activeProjectId) {
                      const created = makeProject("快捷创作", "set");
                      created.mode = "workbench";
                      created.autoRunPaused = true;
                      next = openModeProject(
                        { ...next, projects: [created, ...next.projects] },
                        created.id,
                      );
                    }
                    return {
                      ...next,
                      projects: next.projects.map((p) =>
                        p.id === next.activeProjectId
                          ? {
                              ...p,
                              participantModelIds: [
                                ...new Set([...projectMemberIds(p), modelId]),
                              ],
                            }
                          : p,
                      ),
                    };
                  });
                  notify("已加入项目成员，发送任务后自动分配。");
                }}
              />
            </ProjectSession>
            {state.view === "assets" && (
              <LibraryHub
                state={state}
                onUseFolder={activeProject ? folderId => { try { useAssetFolder(folderId, { projectId: activeProject.id, mode, canvasId: activeProject.activeCanvasId, conversationId: activeConversationId(activeProject) }); } catch (error) { notify((error as Error).message); } } : undefined}
                section={librarySection}
                selectedProjectId={libraryProjectId}
                onSection={setLibrarySection}
                onProject={(id) => {
                  setLibraryProjectId(id);
                  if (id)
                    setState((prev) =>
                      prev
                        ? { ...openModeProject(prev, id), view: "assets" }
                        : prev,
                    );
                }}
                onUpdate={(change) =>
                  setState((prev) => (prev ? change(prev) : prev))
                }
                onNotify={notify}
                onRenameProject={setRenameProjectId}
                onManageProject={(id, action) => { void manageProject(id, action).then(() => {
                  setLibraryProjectId(""); setState(previous => previous ? { ...previous, view: "assets" } : previous);
                }); }}
              >
                {project && project.id === libraryProjectId && (
                  <AssetLibrary
                    key={project.id}
                    state={state}
                    project={project}
                    onChange={updateProject}
                    onEdit={(asset) =>
                      setEditor({ asset, projectId: project.id })
                    }
                    onCanvas={sendToCanvas}
                    onNotify={notify}
                    sharedAssets={state.sharedAssets || []}
                    onCollect={assets => setCollectionTarget({ projectId: project.id, assetIds: assets.map(asset => asset.id) })}
                  />
                )}
              </LibraryHub>
            )}
            {state.view === "brand" && (
              <BrandLibrary
                state={state}
                onBack={goBack}
                project={activeProject}
                onUpdate={updater => setState(prev => prev ? updater(prev) : prev)}
                onNotify={notify}
              />
            )}
            {!project &&
              ["workbench", "canvas"].includes(state.view) && (
                <div className="empty-state mode-empty">
                  <FolderOpen size={35} />
                  <h2>创建你的{projectModeNames[mode]}项目</h2>
                  <p>
                    画布和工作台分别保存项目，也可以通过“新建副本”互相转换。
                  </p>
                  <button
                    className="button primary"
                    onClick={newCurrentProject}
                  >
                    <Plus size={16} />
                    新建项目
                  </button>
                </div>
              )}
          </div>
        </main>
        {toast && (
          <div className="toast" role="status">
            <Check size={16} />
            <span>{toast}</span>
            <button title="关闭提示" onClick={() => setToast("")}>
              <X size={14} />
            </button>
          </div>
        )}
        {renameProjectId &&
          state.projects.some((p) => p.id === renameProjectId) && (
            <RenameProjectDialog
              key={renameProjectId}
              name={state.projects.find((p) => p.id === renameProjectId)!.name}
              onClose={() => setRenameProjectId(null)}
              onSave={(name) => {
                setState((previous) =>
                  previous
                    ? {
                        ...previous,
                        projects: previous.projects.map((p) =>
                          p.id === renameProjectId
                            ? { ...p, name, updatedAt: now() }
                            : p,
                        ),
                      }
                    : previous,
                );
                setRenameProjectId(null);
                notify("项目已重命名。");
              }}
            />
          )}
        {newTask && (
          <NewProject
            onStart={createGoalProject}
            category={newTask}
            onClose={() => setNewTask(null)}
            onCreate={createProject}
          />
        )}
        {assetFolderTarget && <AssetFolderPicker state={state} projectId={assetFolderTarget.projectId}
          onUse={folderId => useAssetFolder(folderId, assetFolderTarget)}
          onUpdateVersion={folderId => setState(prev => prev ? updateAssetFolder(prev, folderId, assetFolderTarget.projectId) : prev)}
          onUnlink={folderId => setState(prev => prev ? unlinkAssetFolder(prev, folderId, assetFolderTarget.projectId) : prev)}
          onClose={() => setAssetFolderTarget(null)} />}
        {collectionTarget && <AssetCollectionDialog state={state} {...collectionTarget} onUpdate={change => setState(prev => prev ? change(prev) : prev)} onNotify={notify} onClose={() => setCollectionTarget(null)}/>}
        {editor && (
          <Suspense fallback={<div className="studio-overlay-loading" role="status">正在打开编辑器…</div>}>
            <ImageEditor
              asset={editor.asset}
              initialPrompt={editor.initialPrompt}
              models={state.models}
              preferredModelId={state.projects.find(p => p.id === editor.projectId)?.generationModelId}
              onSave={saveEdited}
              onClose={() => setEditor(null)}
              onNotify={notify}
            />
          </Suspense>
        )}
        {promptDraft && <PromptEditor entry={promptDraft} categories={[...new Set(libraryEntries(state).map(e=>e.category).filter(Boolean))]} onClose={()=>setPromptDraft(null)} onSave={entry=>{setState(s=>s?savePromptEntry(s,entry):s);setPromptDraft(null);notify("已收藏到提示词库。");}}/>}
        {angleTarget && (
          <Suspense fallback={<div className="studio-overlay-loading" role="status">正在打开多角度视图…</div>}>
            <MultiAngle
              asset={angleTarget.asset}
              initialSettings={angleTarget.initialSettings}
              onApply={applyAngle}
              onClose={() => setAngleTarget(null)}
            />
          </Suspense>
        )}
        {detail && project && (
          <QuickDetail
            project={project}
            onChange={updateProject}
            onClose={() => setDetail(false)}
            onNotify={notify}
          />
        )}
        {help && (
          <div className="modal-backdrop" onMouseDown={() => setHelp(false)}>
            <section
              className="modal help-modal"
              role="dialog"
              aria-modal="true"
              aria-label="使用帮助"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="modal-heading">
                <h2>让创作，顺畅一点。</h2>
                <button
                  className="icon-button"
                  title="关闭"
                  onClick={() => setHelp(false)}
                >
                  <X size={18} />
                </button>
              </div>
              <p className="muted">Twin Stars Studio · 本机创作工作空间</p>
              <div className="help-feature">
                <Check size={18} />
                <div>
                  <b>素材与画布</b>
                  <p>
                    图片导入、节点编排、基础图层编辑、图片导出、项目保存与备份。
                  </p>
                </div>
              </div>
              <div className="help-feature">
                <Sparkles size={18} />
                <div>
                  <b>模型与数据</b>
                  <p>
                    在 API
                    设置中连接服务，并将成员加入项目，即可对话、分析图片和生成图片。项目保存在本机，调用费用由所选服务商收取。
                  </p>
                </div>
              </div>
              <div className="shortcut-row">
                <span>保存项目</span>
                <kbd>Ctrl S</kbd>
              </div>
              <div className="shortcut-row">
                <span>新建项目</span>
                <kbd>Ctrl N</kbd>
              </div>
              <div className="shortcut-row">
                <span>画布平移</span>
                <kbd>空格＋拖动 / 中键拖动</kbd>
              </div>
              <div className="shortcut-row">
                <span>框选 / 追加选择</span>
                <kbd>Ctrl＋拖动 / Shift</kbd>
              </div>
              <div className="shortcut-row">
                <span>添加画布节点</span>
                <kbd>双击空白处</kbd>
              </div>
              <div className="shortcut-row">
                <span>断开连线 / 撤销</span>
                <kbd>双击连线 / Ctrl Z</kbd>
              </div>
              <p className="help-foot">
                项目保存在此浏览器的 IndexedDB
                中。清理浏览器数据前，请导出项目备份。
              </p>
            </section>
          </div>
        )}
      </div>
    </Suspense>
  );
}

function Home({
  state,
  onNew,
  onDemo,
  onOpen,
  onImport,
  onManage,
  onRename,
  onTogglePin,
  onStart,
  projectsOnly = false,
}: {
  projectsOnly?: boolean;
  onStart: (text: string, intent: Exclude<EntryIntent, 'undecided'>, files: File[]) => Promise<void>;
  onTogglePin: (id: string) => void;
  onRename: (id: string) => void;
  onManage: (id: string, action: LifecycleAction) => void;
  state: StudioState;
  onDemo: () => void;
  onNew: (category: Project["category"]) => void;
  onOpen: (id: string, view?: View) => void;
  onImport: (f: File) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ItemStatus>("active");
  const [layout, setLayout] = useState<"grid" | "list">(browserRedesignEnabled ? "list" : "grid");
  const filtered = pinnedFirst(state.projects.filter(
    (p) =>
      itemStatus(p) === status &&
      p.name.toLowerCase().includes(query.toLowerCase()),
  ));
  const featured = browserRedesignEnabled && status === 'active' && !query ? filtered.find(p => p.id === state.activeProjectId) || filtered[0] : undefined;
  const featuredAssets = featured ? activeAssets(featured) : [];
  const featuredCover = featuredAssets.find(asset => asset.width > asset.height) || featuredAssets[0];
  return (
    <div className="home-scroll">
      <div className="home-content">
        <div className="home-heading">
          <div>
            <h1>{projectsOnly ? '项目' : '工作台'}</h1>
            <p>{projectsOnly ? '找到项目、历史作品与交付版本' : '从目标开始，接着上次的作品继续'}</p>
          </div>
{import.meta.env.DEV && !browserRedesignEnabled && (          <button
            className="button secondary"
            onClick={onDemo}
          >
            <Sparkles size={15} />完整流程演示
          </button>)}
          {browserRedesignEnabled && <button className="button primary" onClick={() => onNew('set')}><Plus size={17}/>新建项目</button>}
          {!browserRedesignEnabled && <button
            className="button secondary import-project"
            onClick={() => document.getElementById("import-project")?.click()}
          >
            <Upload size={15} />
            导入项目
          </button>}
          <input
            id="import-project"
            type="file"
            accept=".json,.zip"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImport(file);
              e.target.value = "";
            }}
          />
        </div>
        {!projectsOnly && <TaskEntry onStart={onStart}/>}
        {!projectsOnly && <section className="home-attention" aria-label="待我决定"><h2>待我决定</h2><div>{state.projects.filter(project => isActiveItem(project) && !project.workflowDemo).flatMap(project => { const summary = productionSummary(project); const pending = summary.works.filter(work => !work.blocked.length).length - summary.approved; const failed = project.tasks.filter(task => ['failed', 'paused'].includes(task.status)).length; return pending || summary.blocked || failed ? [<button key={project.id} onClick={() => onOpen(project.id)}><strong>{project.name}</strong><span>{pending} 个图位待制作或审核{summary.blocked ? ` · ${summary.blocked} 个缺口` : ''}{failed ? ` · ${failed} 项待恢复` : ''}</span></button>] : []; })}</div><p className="muted small">已批准作品可在项目的「作品」中导出；运行中的问题在「进度」中处理。</p></section>}
        {!projectsOnly && featured && <section className="browser-continue" aria-label="继续创作">
          <h2>继续创作</h2>
          <div className="browser-continue-card">
            <div className="browser-continue-cover">{featuredCover ? <img src={featuredCover.url} alt={featured.name}/> : featured.mode === 'canvas' ? <Grid2X2 size={40} strokeWidth={1.5}/> : <MessageSquare size={40} strokeWidth={1.5}/>}
              {featuredAssets[0] && featuredAssets[0].id !== featuredCover?.id && <img className="browser-continue-product" src={featuredAssets[0].url} alt={featuredAssets[0].name}/>}
            </div>
            <div className="browser-continue-copy"><span>{stageNames[featured.stage]}</span><h3>{featured.name}</h3><p>{featuredAssets.length} 张项目素材 · {featured.mode === 'canvas' ? '无限画布' : 'ChatStars'}</p>
              <div><button className="button primary" onClick={() => onOpen(featured.id, featured.mode === 'canvas' ? 'canvas' : 'workbench')}><ArrowRight size={17}/>{featured.mode === 'canvas' ? '继续画布' : '继续对话'}</button>
                {projectSupports(featured, featured.mode === 'canvas' ? 'workbench' : 'canvas') && <button className="button browser-text-button" onClick={() => onOpen(featured.id, featured.mode === 'canvas' ? 'workbench' : 'canvas')}><Grid2X2 size={16}/>{featured.mode === 'canvas' ? '打开对话' : '打开画布'}</button>}</div>
            </div>
          </div>
        </section>}
        <div className="section-heading">
          <div>
            <h2>
              {status === "active"
                ? browserRedesignEnabled ? "全部项目" : "最近项目"
                : status === "archived"
                  ? "已归档项目"
                  : "项目回收站"}
            </h2>
            <span>{filtered.length} 个项目</span>
          </div>
          <div className="project-tools">
            <div className="search-input">
              <Search size={15} />
              <input
                placeholder="搜索项目"
                aria-label="搜索项目"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <kbd>⌕</kbd>
            </div>
            <div className="view-toggle">
              <button
                className={layout === "grid" ? "active" : ""}
                title="网格视图"
                onClick={() => setLayout("grid")}
              >
                <LayoutGrid size={16} />
              </button>
              <button
                className={layout === "list" ? "active" : ""}
                title="列表视图"
                onClick={() => setLayout("list")}
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </div>
        <LifecycleTabs
          items={state.projects}
          value={status}
          onChange={setStatus}
        />

        <div
          className={`project-grid ${layout === "list" ? "project-list" : ""}`}
        >
          {filtered.map((p, i) => (
            <article
              className={`project-card project-style-${i % 3}`}
              key={p.id}
            >
              <button
                className="project-card-open"
                disabled={status !== "active"}
                aria-label={`打开项目 ${p.name}`}
                onClick={() => onOpen(p.id)}
              >
                <div className="project-cover">
                  {activeAssets(p)[0]?.url ? (
                    <img src={activeAssets(p)[0].url} alt={p.name} />
                  ) : (
                    <div className="project-empty-cover">
                      <Folder size={32} />
                    </div>
                  )}
                  <span className="project-kind">{taskNames[p.category]}</span>
                  <span className="project-open">
                    <ArrowRight size={18} />
                  </span>
                </div>
              </button>
              <div className="project-card-meta">
                <button
                  className="project-card-name"
                  disabled={status !== "active"}
                  onClick={() => onOpen(p.id)}
                >
                  <h3>{p.name}</h3>
                  <p>
                    <span className="status-dot" />
                    {stageNames[p.stage]}
                    <span>·</span>
                    {activeAssets(p).length} 张素材
                  </p>
                </button>
                <LifecycleActions
                  item={p}
                  name={`项目 ${p.name}`}
                  onRename={() => onRename(p.id)}
                  onTogglePin={() => onTogglePin(p.id)}
                  onAction={(action) => onManage(p.id, action)}
                />
              </div>
            </article>
          ))}
          {filtered.length === 0 && (
            <div className="empty-state">
              <Search />
              <h3>没有找到这个项目</h3>
              <p>试试其他关键词，或新建一个项目。</p>
            </div>
          )}
        </div>
        {browserRedesignEnabled && <div className="browser-home-actions"><button className="button secondary" onClick={() => document.getElementById('import-project')?.click()}><Upload size={16}/>导入项目</button>{import.meta.env.DEV && <button className="button secondary" onClick={onDemo}><Sparkles size={16}/>完整流程演示</button>}</div>}
      </div>
    </div>
  );
}
function ArrowUpRightIcon() {
  return <ArrowRight size={16} className="task-entry-arrow" />;
}

function NewProject({ onClose, onStart }: {
  category: Project["category"];
  onClose: () => void;
  onCreate: (name: string, category: Project["category"], platform: string, demo: boolean) => void;
  onStart: (text: string, intent: Exclude<EntryIntent, 'undecided'>, files: File[]) => Promise<void>;
}) {
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section className="modal new-project-modal" role="dialog" aria-modal="true" aria-label="新建项目" onMouseDown={event => event.stopPropagation()}>
      <div className="modal-heading"><h2>开始一个新任务</h2><button type="button" className="icon-button" aria-label="关闭新建项目" onClick={onClose}><X size={19}/></button></div>
      <TaskEntry compact onStart={onStart}/>
    </section>
  </div>;
}

function AssetLibrary({
  state,
  project,
  sharedAssets,
  onCollect,
  onChange,
  onEdit,
  onCanvas,
  onNotify,
}: {
  state: StudioState;
  project: Project;
  sharedAssets: NonNullable<StudioState["sharedAssets"]>;
  onCollect: (assets: Asset[]) => void;
  onChange: (p: Partial<Project>) => void;
  onEdit: (a: Asset) => void;
  onCanvas: (a: Asset) => void;
  onNotify: (s: string) => void;
}) {
  const [renameAsset, setRenameAsset] = useState<Asset | null>(null);
  const deliverables=useDeliverableAssets(project);
  const exportTask = useAssetExport(state, onNotify);
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(60);
  const [status, setStatus] = useState<ItemStatus>("active");
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => setSelected([]), [filter, status]);
  useEffect(() => setLimit(60), [filter, status]);
  const confirm = useConfirm();
  const latest = useRef(project);
  latest.current = project;
  const manageAsset = async (asset: Asset, action: LifecycleAction) => {
    if (
      action === "purge" &&
      !(await confirm({
        title: "彻底删除素材？",
        description: `“${asset.name}”将从本项目永久移除，无法恢复。电脑上的源文件不受影响。`,
      }))
    )
      return;
    try {
      onChange(changeAssetLifecycle(latest.current, asset.id, action));
      onNotify(
        action === "purge"
          ? "素材已彻底删除。"
          : action === "restore"
            ? "素材已恢复。"
            : "素材已整理，历史消息和已有画布引用保留。",
      );
    } catch (error) {
      onNotify((error as Error).message);
    }
  };
  const assetsRef = useRef(project.assets);
  assetsRef.current = project.assets;
  const documentsRef = useRef(project.documents);
  documentsRef.current = project.documents;
  const collectedIds = new Set(
    sharedAssets
      .filter((s) => s.sourceProjectId === project.id && isActiveItem(s))
      .map((s) => s.sourceAssetId),
  );
  const assets = project.assets.filter(
    (a) =>
      itemStatus(a) === status && (filter === "all" || (filter === 'deliverable' ? deliverables.ids.includes(a.id) : a.origin === filter)),
  );
  const acceptLocalFiles = async (
    documents: Project["documents"],
    files: File[],
  ) => {
    const images: Asset[] = [];
    for (const file of files.filter((file) => file.type.startsWith("image/"))) {
      try {
        images.push(await importImage(file));
      } catch (error) {
        onNotify(
          error instanceof Error
            ? error.message
            : `无法显示 ${file.name}，原文件仍已保存。`,
        );
      }
    }
    const assets = [...assetsRef.current, ...images];
    const nextDocuments = [...documentsRef.current, ...documents];
    assetsRef.current = assets;
    documentsRef.current = nextDocuments;
    onChange({ assets, documents: nextDocuments });
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const result = await importLocalDocuments(Array.from(files));
      await acceptLocalFiles(result.documents, result.files);
      onNotify(
        `已保存 ${result.documents.length} 份文件到本机。${result.warnings.join("；")}`,
      );
    } catch (e) {
      onNotify((e as Error).message);
    }
  };
  return (
    <div className="library-page">
      <div className="page-heading">
        <div>
          <h1>{project.name}</h1>
          <p>
            {project.name} · {project.assets.length} 张素材与作品
          </p>
        </div>
        <label className="button primary">
          <ImagePlus size={16} />
          导入图片
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(e) => upload(e.target.files)}
          />
        </label>
      </div>
      <LocalFiles
        key={project.id}
        documents={project.documents}
        sourcePath={project.localSourcePath}
        scopeKey={`${project.id}:assets`}
        onPathChange={(localSourcePath) => onChange({ localSourcePath })}
        onDocumentsChange={(documents) => onChange({ documents })}
        onImported={acceptLocalFiles}
        onNotify={onNotify}
        title="本机素材文件夹"
        description="从本地文件或文件夹导入产品图、参考图及附件，图片会进入下方素材库。"
        compact
      />
      <div className="tabs">
        {[
          ["all", "全部素材"],
          ["deliverable", `可交付作品 · ${deliverables.ids.length}`],
          ["import", "本地导入"],
          ["canvas", "画布作品"],
          ["workbench", "工作台作品"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={filter === key ? "active" : ""}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <LifecycleTabs
        items={project.assets}
        value={status}
        onChange={setStatus}
      />
      <p className="lifecycle-note">
        归档或移到回收站后，不再出现在新素材选择中。历史消息和已有画布引用保留，恢复后可继续使用。
      </p>
      {status === "active" && <div className="asset-actions"><button className="button secondary" onClick={() => setSelected(assets.map(asset => asset.id))}>全选当前素材</button><button className="button secondary" disabled={!selected.length} onClick={() => setSelected([])}>清空选择</button><button className="button primary" disabled={!selected.some(id => assets.some(asset => asset.id === id))} onClick={() => onCollect(assets.filter(asset => selected.includes(asset.id)))}>收藏选中到资产库 · {selected.length}</button><button className="button secondary" disabled={exportTask.exporting || !selected.length} onClick={() => void exportTask.start(assets.filter(asset => selected.includes(asset.id)), `${project.name}-选中素材`, true)}>导出所选</button><button className="button secondary" disabled={exportTask.exporting || !assets.length} onClick={() => void exportTask.start(assets, `${project.name}-筛选结果`, true)}>导出当前结果</button></div>}
      {filter === "deliverable" && <p role="status">{deliverables.error || (assets.length ? "当前审核通过并已完成交付的独立成品" : "尚无经过终检并完成交付的作品")}</p>}
      <AssetExportStatus task={exportTask}/>

      <div className="asset-library-grid">
        {assets.slice(0, limit).map((a) => (
          <article className="asset-library-card" key={a.id}>
            {status === "active" && <label className="asset-material-select"><input type="checkbox" aria-label={`选择素材 ${a.name}`} checked={selected.includes(a.id)} onChange={event => setSelected(ids => event.target.checked ? [...ids, a.id] : ids.filter(id => id !== a.id))}/>选择</label>}
            <button
              className="asset-library-image"
              disabled={status !== "active"}
              onClick={() => onEdit(a)}
            >
              <img src={a.url} alt={a.name} loading="lazy" decoding="async" />
              <span>V{a.version}</span>
            </button>
            <div>
              <h3 title="双击重命名素材" onDoubleClick={() => { if (status !== "deleted") setRenameAsset(a); }}>{a.name}</h3>
              <p>
                {a.width} × {a.height}
                <span>
                  {a.status === "pending"
                    ? "待审核"
                    : a.status === "source"
                      ? "参考素材"
                      : a.status === "approved"
                        ? "已确认"
                        : "草稿"}
                </span>
              </p>
              <div className="asset-actions">
                <button className="icon-button" title="导出原图" aria-label={`导出 ${a.name} 原图`} disabled={exportTask.exporting} onClick={() => void exportTask.start([a], a.name, false)}><Download size={16}/></button>
                <button
                  className="button secondary"
                  disabled={status !== "active"}
                  onClick={() => onEdit(a)}
                >
                  编辑图片
                </button>
                <button
                  className="icon-button"
                  title="送入画布"
                  disabled={status !== "active"}
                  onClick={() => onCanvas(a)}
                >
                  <Grid2X2 size={17} />
                </button>
                <button
                  className="icon-button"
                  title={
                    collectedIds.has(a.id) ? "已收藏到资产库" : "收藏到资产库"
                  }
                  aria-label={`收藏素材 ${a.name} 到资产库`}
                  disabled={status !== "active" || collectedIds.has(a.id)}
                  onClick={() => onCollect([a])}
                >
                  <Star
                    size={17}
                    fill={collectedIds.has(a.id) ? "currentColor" : "none"}
                  />
                </button>
                <LifecycleActions
                  item={a}
                  name={`素材 ${a.name}`}
                  onRename={() => setRenameAsset(a)}
                  onAction={(action) => void manageAsset(a, action)}
                />
              </div>
            </div>
          </article>
        ))}
      </div>
      {renameAsset && <RenameProjectDialog subject="素材" name={renameAsset.name} onClose={() => setRenameAsset(null)} onSave={name => {
        const changed = renameProjectAsset(latest.current, renameAsset.id, name);
        onChange({ assets: changed.assets, nodes: changed.nodes }); setRenameAsset(null); onNotify("素材已重命名。");
      }} />}
      {assets.length > limit && (
        <button
          className="button secondary library-more"
          onClick={() => setLimit((n) => n + 60)}
        >
          加载更多（剩余 {assets.length - limit} 张）
        </button>
      )}
      {!assets.length && (
        <div className="empty-state">
          <Images size={32} />
          <h3>把灵感放进来</h3>
          <p>导入产品图片，或在工作台与画布中开始创作。</p>
        </div>
      )}
    </div>
  );
}
function BrandPage({
  project,
  onChange,
}: {
  project: Project;
  onChange: (p: Partial<Project>) => void;
}) {
  return (
    <div className="brand-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">BRAND DNA</span>
          <h1>统一表达，保持独特。</h1>
          <p>品牌规范会作为工作台与画布的共同设计约束。</p>
        </div>
        <span className="badge">{project.name}</span>
      </div>
      <div className="brand-layout">
        <section className="brand-preview">
          <div className="brand-preview-word">
            {project.brand || "YOUR BRAND"}
            <small>THE ART OF SLOW LIVING</small>
          </div>
          <img src="/images/interior.jpg" alt="品牌空间氛围参考" />
          <div className="brand-swatches">
            <span style={{ background: "#F2EEE6" }} />
            <span style={{ background: "#3F5148" }} />
            <span style={{ background: "#B4A694" }} />
            <span style={{ background: "#262B29" }} />
          </div>
          <p>品牌视觉规范</p>
        </section>
        <section className="brand-form">
          <label className="field">
            品牌名称
            <input
              value={project.brand}
              onChange={(e) => onChange({ brand: e.target.value })}
            />
          </label>
          <label className="field">
            图内文案语种
            <select
              value={project.language}
              onChange={(e) => onChange({ language: e.target.value })}
            >
              <option>简体中文</option>
              <option>English</option>
              <option>日本語</option>
              <option>Deutsch</option>
              <option>Français</option>
            </select>
          </label>
          <label className="field">
            品牌规则与产品保护项
            <textarea
              rows={12}
              value={project.brandRules}
              onChange={(e) => onChange({ brandRules: e.target.value })}
            />
          </label>
          <div className="info-callout">
            <ShieldCheck size={18} />
            <span>
              修改会自动保存。已有图片保持原版本，新任务使用当前规则。
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
