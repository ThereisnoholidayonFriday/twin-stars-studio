import { releaseWorkspace } from "./releaseWorkspace";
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
import { collectAsset, renameProjectAsset } from "./assetLibrary";
import { collectCanvasNode } from "./canvasSidebar";
import { useMaxWorkflow } from "./useMaxWorkflow";
import { restoreModelKeys } from "./modelApi";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  Component,
  Suspense,
  lazy,
  type ReactNode,
} from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowLeftRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Cloud,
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
  exportProject,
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
const MultiAngle = lazy(() => import("./components/MultiAngle"));
import QuickDetail from "./components/QuickDetail";
import BrandLibrary from "./components/BrandLibrary";
import LocalFiles from "./components/LocalFiles";
import { importLocalDocuments } from "./localLibrary";
import {
  activeModeProject,
  activateProjectMode,
  createProjectCopy,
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
const taskNames = { quick: "快速出图", set: "套图设计", fine: "精细制作" };
export default function App() {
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
  const [workbenchPanelProjectId, setWorkbenchPanelProjectId] = useState("");
  const [state, setState] = useState<StudioState | null>(null);
  useMaxWorkflow(state, setState);
  const [saveStatus, setSaveStatus] = useState("正在加载");
  const [toast, setToast] = useState("");
  const [newTask, setNewTask] = useState<Project["category"] | null>(null);
  const [editor, setEditor] = useState<{
    asset: Asset;
    projectId: string;
  } | null>(null);
  const [detail, setDetail] = useState(false);
  const [angleTarget, setAngleTarget] = useState<{
    asset: Asset;
    projectId: string;
    nodeId?: string;
    initialSettings?: AngleSettings;
  } | null>(null);
  const [help, setHelp] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [updatesRequest, setUpdatesRequest] = useState(0);
  useEffect(() => {
    const flush = (event: Event) => {
      const { resolve, reject } = (
        event as CustomEvent<{
          resolve: () => void;
          reject: (reason: unknown) => void;
        }>
      ).detail;
      if (!stateRef.current) {
        reject(new Error("项目尚未加载"));
        return;
      }
      void saveWorkspace(stateRef.current).then(resolve, reject);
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
  }, []);
  const notify = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3800);
  }, []);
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
        const recovered = saved ? recoverState(saved) : initialState();
        let released = releaseWorkspace(recovered);
        if (released !== recovered) {
          try {
            await backupWorkspaceForRecovery();
          } catch {
            released = recovered;
          }
        }
        if (active) setState(normalizeProjectModes(released));
      })
      .catch(async () => {
        await backupWorkspaceForRecovery().catch(() => {});
        if (active) {
          setState(normalizeProjectModes(initialState()));
          notify("本地记录无法恢复，已尝试保留恢复副本。可导入项目备份。");
        }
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
  const updateProjectById = useCallback(
    (targetProjectId: string | undefined, patch: Partial<Project>) =>
      setState((prev) =>
        prev
          ? {
              ...prev,
              projects: prev.projects.map((p) =>
                p.id === targetProjectId
                  ? {
                      ...p,
                      ...patch,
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
  const updateProject = useCallback(
    (patch: Partial<Project>) => updateProjectById(targetProjectId, patch),
    [targetProjectId, updateProjectById],
  );
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (stateRef.current)
          saveWorkspace(stateRef.current)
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
  }, [notify]);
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
        <Loader2 className="spin" size={18} />
      </div>
    );
  const mode = currentProjectMode(state);
  const project = activeModeProject(state);
  const allModeProjects = state.projects.filter(
    (p) => resolveProjectMode(p) === mode,
  );
  const modeProjects = allModeProjects.filter(isActiveItem);
  const isCanvas = state.view === "canvas";
  const newCurrentProject = () =>
    setNewTask(mode === "canvas" ? "quick" : "set");
  const openProject = (id: string) => {
    setState((prev) => (prev ? openModeProject(prev, id) : prev));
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
    const current = stateRef.current;
    if (!current) return;
    try {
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
  const convertCurrentProject = (
    targetMode: ProjectMode,
    extraAsset?: Asset,
  ) => {
    if (!project) return;
    const source =
      extraAsset && !project.assets.some((a) => a.id === extraAsset.id)
        ? { ...project, assets: [...project.assets, extraAsset] }
        : project;
    const copy = createProjectCopy(source, targetMode);
    if (extraAsset && targetMode === "canvas") {
      const focusedAsset =
        copy.assets[source.assets.findIndex((a) => a.id === extraAsset.id)];
      copy.nodes = copy.nodes.map((node) => ({
        ...node,
        selected: node.data.assetId === focusedAsset?.id,
      }));
    }
    setState((prev) =>
      prev
        ? openModeProject(
            { ...prev, projects: [copy, ...prev.projects] },
            copy.id,
          )
        : prev,
    );
    notify(
      `已新建${projectModeNames[targetMode]}副本，原项目保留。需求与图片需重新确认。`,
    );
    return copy;
  };
  const sendToCanvas = (asset: Asset) => {
    if (!project) return;
    if (!isActiveItem(asset)) {
      notify("这张图片已归档或移入回收站，请先在素材库恢复后再创建画布副本。");
      return;
    }
    if (resolveProjectMode(project) !== "canvas") {
      convertCurrentProject("canvas", asset);
      return;
    }
    const sourceNode = project.nodes.find((n) => n.data.assetId === asset.id);
    updateProject({
      assets: project.assets.some((a) => a.id === asset.id)
        ? project.assets
        : [...project.assets, asset],
      nodes: sourceNode
        ? project.nodes
        : [
            ...project.nodes,
            {
              id: uid("node"),
              type: "studio",
              position: {
                x: 220 + project.nodes.length * 40,
                y: 100 + project.nodes.length * 30,
              },
              data: {
                kind: "image",
                label: asset.name,
                url: asset.url,
                assetId: asset.id,
                width: asset.width,
                height: asset.height,
                locked: true,
              },
            },
          ],
    });
    navigate("canvas");
    notify("图片已加入画布，来源与版本已保留");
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
      initialSettings: node?.data.angle as AngleSettings | undefined,
    });
  };
  const applyAngle = (angle: AngleSettings) => {
    if (!angleTarget) return;
    const { asset, projectId, nodeId } = angleTarget;
    setState((prev) => {
      if (!prev) return prev;
      const owner = prev.projects.find((p) => p.id === projectId);
      if (!owner) return prev;
      const ownerMode = resolveProjectMode(owner);
      return {
        ...prev,
        activeProjectId: projectId,
        activeMode: ownerMode,
        lastProjectByMode: {
          ...prev.lastProjectByMode,
          [ownerMode]: projectId,
        },
        view: ownerMode,
        projects: prev.projects.map((p) => {
          if (p.id !== projectId) return p;
          let nodes = [...p.nodes];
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
          const id = nodeId || uid("angle");
          const data = {
            kind: "generate" as const,
            operation: "angle",
            angle,
            params: { ...angle },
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
                      params: { ...n.data.params, ...angle },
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
          return {
            ...p,
            updatedAt: now(),
            nodes,
            edges: nodeId
              ? p.edges
              : [
                  ...p.edges,
                  {
                    id: uid("edge"),
                    source: source.id,
                    target: id,
                    type: "default",
                  },
                ],
          };
        }),
      };
    });
    setAngleTarget(null);
    notify("多角度参数已保存为节点，原图保留；当前未执行真实视角生成。");
  };
  const saveEdited = (asset: Asset) => {
    if (!editor) return;
    const pid = editor.projectId;
    setState((prev) =>
      prev
        ? {
            ...prev,
            projects: prev.projects.map((p) => {
              if (p.id !== pid) return p;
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
              return {
                ...p,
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
              };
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
    const p = makeProject(name, category, demo);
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
  const importProject = async (file: File) => {
    try {
      if (file.size > 100 * 1024 * 1024)
        throw new Error("项目文件请小于 100 MB");
      const p = validateImportedProject(JSON.parse(await file.text()));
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
      onClick={() => navigate(view)}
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
        className={`studio-shell apple-ui ${isCanvas ? "canvas-mode" : ""} ${state.sidebarCollapsed ? "sidebar-collapsed" : ""}`}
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
              Twin Stars<small>STUDIO</small>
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
            {renderNav("home", "工作空间", <LayoutGrid size={18} />)}
            {renderNav("assets", "素材库", <Images size={18} />)}
            {state.view === "assets" && (
              <div className="library-subnav">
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
                  <span>资产库</span>
                </button>
              </div>
            )}
            {renderNav("brand", "品牌规范", <Palette size={18} />)}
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
            {modeProjects.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className={`recent-project-row ${p.id === project?.id ? "selected" : ""}`}
              >
                <button
                  className="recent-nav"
                  title={p.name}
                  onClick={() => openProject(p.id)}
                  onDoubleClick={() => setRenameProjectId(p.id)}
                >
                  <Folder size={16} />
                  <span>{p.name}</span>
                </button>
                <LifecycleActions
                  item={p}
                  name={`最近项目 ${p.name}`}
                  onRename={() => setRenameProjectId(p.id)}
                  onAction={(action) => void manageProject(p.id, action)}
                />
              </div>
            ))}
            <button
              className="sidebar-all-projects"
              onClick={() => navigate("home")}
            >
              全部项目与归档
              <ChevronRight size={13} />
            </button>
          </div>
          <div className="sidebar-bottom">
            <button className="local-note" onClick={() => setHelp(true)}>
              <ShieldCheck size={16} />
              <span>创作保存在你的电脑</span>
            </button>
            {renderNav("settings", "设置与连接", <Settings2 size={18} />)}
            <div className="profile">
              <div className="user-avatar">L</div>
              <div>
                <b>设计师</b>
                <small>{state.teamName}</small>
              </div>
              <button
                className="icon-button"
                title="团队设置"
                onClick={() => navigate("settings")}
              >
                <ChevronDown size={15} />
              </button>
            </div>
          </div>
        </aside>
        <main className="main-shell">
          <header className="topbar">
            <div className="topbar-left">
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
                  <span className="breadcrumb">{project.name}</span>
                </button>
              ) : (
                <span className="breadcrumb">
                  {state.view === "home"
                    ? "工作空间"
                    : state.view === "settings"
                      ? "设置中心"
                      : state.view === "brand"
                        ? "品牌规范"
                        : state.view === "assets"
                          ? "项目素材"
                          : project?.name || projectModeNames[mode]}
                </span>
              )}
            </div>
            <div className="mode-switch">
              <button
                className={mode === "workbench" ? "active" : ""}
                onClick={() => navigate("workbench")}
              >
                <MessageSquare size={15} />
                设计工作台
              </button>
              <button
                className={mode === "canvas" ? "active" : ""}
                onClick={() => navigate("canvas")}
              >
                <Grid2X2 size={15} />
                无限画布
              </button>
            </div>
            <div className="topbar-right">
              {project && (
                <LifecycleActions
                  item={project}
                  name="当前项目"
                  onRename={() => setRenameProjectId(project.id)}
                  onAction={(action) => void manageProject(project.id, action)}
                />
              )}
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
              {project && (
                <button
                  className="button secondary project-convert"
                  title="复制素材与要求，新建独立项目"
                  onClick={() =>
                    convertCurrentProject(
                      mode === "canvas" ? "workbench" : "canvas",
                    )
                  }
                >
                  <ArrowLeftRight size={14} />
                  {mode === "canvas" ? "回传工作台副本" : "新建画布副本"}
                </button>
              )}
              <span
                className={`save-status ${saveStatus === "保存失败" ? "save-error" : ""}`}
              >
                <span />
                {saveStatus}
              </span>
              <button
                className="button secondary"
                title="API 设置"
                onClick={() => navigate("settings")}
              >
                <Settings2 size={14} />
                API 设置
              </button>
              <button
                className="icon-button"
                title="导出项目备份"
                onClick={() => {
                  if (!project) return;
                  exportProject(project);
                  notify("已导出当前项目备份");
                }}
              >
                <ArrowDownToLine size={17} />
              </button>
              <button
                className="icon-button help-button"
                title="帮助与快捷键"
                onClick={() => setHelp(true)}
              >
                <CircleHelp size={17} />
              </button>
            </div>
          </header>
          <div className={`view-container view-${state.view}`}>
            {state.view === "home" && (
              <Home
                state={{ ...state, projects: allModeProjects }}
                onManage={(id, action) => void manageProject(id, action)}
                onRename={setRenameProjectId}
                onNew={setNewTask}
                onOpen={openProject}
                onImport={importProject}
              />
            )}
            {state.projects.map((sessionProject) => (
              <ProjectSession
                key={`workbench:${sessionProject.id}`}
                sessionKey={`workbench:${sessionProject.id}`}
                visible={
                  state.view === "workbench" &&
                  project?.id === sessionProject.id
                }
              >
                <Workbench
                  key={sessionProject.id}
                  initialPanelOpen={
                    workbenchPanelProjectId === sessionProject.id ||
                    !!sessionProject.linkedWorkbenchId
                  }
                  project={sessionProject}
                  models={state.models}
                  personas={state.personas}
                  onChange={(patch) =>
                    updateProjectById(sessionProject.id, patch)
                  }
                  onCanvas={sendToCanvas}
                  onEdit={(asset) =>
                    setEditor({ asset, projectId: sessionProject.id })
                  }
                  onAngle={openAngle}
                  onNotify={notify}
                  onSettings={() => navigate("settings")}
                />
              </ProjectSession>
            ))}
            {state.projects.map((sessionProject) => (
              <ProjectSession
                key={`canvas:${sessionProject.id}`}
                sessionKey={`canvas:${sessionProject.id}`}
                visible={
                  state.view === "canvas" && project?.id === sessionProject.id
                }
              >
                <div className="canvas-project-session">
                  <ProjectMembers
                    project={sessionProject}
                    models={state.models}
                    onChange={(patch) =>
                      updateProjectById(sessionProject.id, patch)
                    }
                    onSettings={() => navigate("settings")}
                  />
                  <Canvas
                    key={sessionProject.id}
                    project={sessionProject}
                    models={projectMemberModels(sessionProject, state.models)}
                    onChange={(patch) =>
                      updateProjectById(sessionProject.id, patch)
                    }
                    onEdit={(asset) =>
                      setEditor({ asset, projectId: sessionProject.id })
                    }
                    onAngle={openAngle}
                    onNotify={notify}
                    onSettings={() => navigate("settings")}
                    onDetail={() => setDetail(true)}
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
                          ? collectCanvasNode(prev, sessionProject.id, nodeId)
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
              visible={state.view === "settings"}
            >
              <Settings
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
                    project={project}
                    onChange={updateProject}
                    onEdit={(asset) =>
                      setEditor({ asset, projectId: project.id })
                    }
                    onCanvas={sendToCanvas}
                    onNotify={notify}
                    sharedAssets={state.sharedAssets || []}
                    onCollect={(asset) => {
                      setState((prev) =>
                        prev ? collectAsset(prev, project.id, asset.id) : prev,
                      );
                      notify("已收藏到公共资产库，可在其他项目中复用。");
                    }}
                  />
                )}
              </LibraryHub>
            )}
            {state.view === "brand" && project && (
              <BrandLibrary
                key={project.id}
                project={project}
                onChange={updateProject}
                onNotify={notify}
              />
            )}
            {!project &&
              ["workbench", "canvas", "brand"].includes(state.view) && (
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
            category={newTask}
            onClose={() => setNewTask(null)}
            onCreate={createProject}
          />
        )}
        {editor && (
          <Suspense fallback={<div role="status">正在打开编辑器…</div>}>
            <ImageEditor
              asset={editor.asset}
              onSave={saveEdited}
              onClose={() => setEditor(null)}
              onNotify={notify}
            />
          </Suspense>
        )}
        {angleTarget && (
          <Suspense fallback={<div role="status">正在打开多角度视图…</div>}>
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
  onOpen,
  onImport,
  onManage,
  onRename,
}: {
  onRename: (id: string) => void;
  onManage: (id: string, action: LifecycleAction) => void;
  state: StudioState;
  onNew: (category: Project["category"]) => void;
  onOpen: (id: string, view?: View) => void;
  onImport: (f: File) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ItemStatus>("active");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const filtered = state.projects.filter(
    (p) =>
      itemStatus(p) === status &&
      p.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="home-scroll">
      <div className="home-content">
        <div className="home-heading">
          <div>
            <h1>项目</h1>
            <p>
              {currentProjectMode(state) === "canvas"
                ? "无限画布"
                : "设计工作台"}{" "}
              · 本机项目
            </p>
          </div>
          <button
            className="button secondary import-project"
            onClick={() => document.getElementById("import-project")?.click()}
          >
            <Upload size={15} />
            导入项目
          </button>
          <input
            id="import-project"
            type="file"
            accept=".json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImport(file);
              e.target.value = "";
            }}
          />
        </div>
        <div className="section-heading">
          <div>
            <h2>
              {status === "active"
                ? "最近项目"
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
        {status !== "active" && (
          <p className="lifecycle-note">
            恢复后可继续打开项目。回收站中的项目会保留，直到你选择彻底删除。
          </p>
        )}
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
      </div>
    </div>
  );
}
function ArrowUpRightIcon() {
  return <ArrowRight size={16} className="task-entry-arrow" />;
}

function NewProject({
  category: initial,
  onClose,
  onCreate,
}: {
  category: Project["category"];
  onClose: () => void;
  onCreate: (
    name: string,
    category: Project["category"],
    platform: string,
    demo: boolean,
  ) => void;
}) {
  const [category, setCategory] = useState(initial);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("亚马逊");
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        className="modal new-project-modal"
        role="dialog"
        aria-modal="true"
        aria-label="新建项目"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(
            name.trim() || `未命名${taskNames[category]}项目`,
            category,
            platform,
            false,
          );
        }}
      >
        <div className="modal-heading">
          <div>
            <span className="eyebrow">A NEW BEGINNING</span>
            <h2>开始一个新项目</h2>
          </div>
          <button
            type="button"
            title="关闭"
            className="icon-button"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        <label className="field">
          项目名称
          <input
            autoFocus
            placeholder="给这次创作起个名字"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field">
          <span>这次想做什么？</span>
          <div className="new-task-options">
            {(["quick", "set", "fine"] as const).map((c) => (
              <button
                type="button"
                key={c}
                className={c === category ? "selected" : ""}
                onClick={() => setCategory(c)}
              >
                {c === "quick" ? (
                  <WandSparkles />
                ) : c === "set" ? (
                  <Layers3 />
                ) : (
                  <Palette />
                )}
                <b>{taskNames[c]}</b>
                <small>
                  {c === "set"
                    ? "完整 Max 流程"
                    : c === "quick"
                      ? "轻松生成单图"
                      : "画布与图层编辑"}
                </small>
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          销售平台
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            <option>天猫</option>
            <option>淘宝</option>
            <option>京东</option>
            <option>抖音电商</option>
            <option value="亚马逊">亚马逊 Amazon</option>
            <option>独立站</option>
            <option>自定义</option>
          </select>
        </label>
        <div className="modal-footer">
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" type="submit">
            创建项目 <ArrowRight size={15} />
          </button>
        </div>
      </form>
    </div>
  );
}
function AssetLibrary({
  project,
  sharedAssets,
  onCollect,
  onChange,
  onEdit,
  onCanvas,
  onNotify,
}: {
  project: Project;
  sharedAssets: NonNullable<StudioState["sharedAssets"]>;
  onCollect: (asset: Asset) => void;
  onChange: (p: Partial<Project>) => void;
  onEdit: (a: Asset) => void;
  onCanvas: (a: Asset) => void;
  onNotify: (s: string) => void;
}) {
  const [renameAsset, setRenameAsset] = useState<Asset | null>(null);
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(60);
  const [status, setStatus] = useState<ItemStatus>("active");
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
      itemStatus(a) === status && (filter === "all" || a.origin === filter),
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
          <span className="eyebrow">ASSET LIBRARY</span>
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
      <div className="asset-library-grid">
        {assets.slice(0, limit).map((a) => (
          <article className="asset-library-card" key={a.id}>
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
                  onClick={() => onCollect(a)}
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
