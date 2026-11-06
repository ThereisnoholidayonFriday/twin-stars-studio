import InlineDisplay from './InlineDisplay';
import InlineInput, { insertInline } from './InlineInput';
import { compileInline, encodePart, decodeParts, displayInline } from '../inlineContent';
import { ResourceSources } from "./ProjectResources";
import { projectFolders, type ResourceSource } from "../projectResources";
import { memberTaskIssue } from "../projectMembers";
import { rememberMessage } from "../projectMemory";
import { useProjectActivity } from "../projectActivity";
import { useConfirm } from "./LifecycleControls";
import { useEffect, useRef, useState } from "react";
import {
  MessageSquare,
  X,
  Plus,
  Send,
  Square,
  Play,
  Copy,
  Trash2,
  RotateCcw,
  BookmarkPlus,
} from "lucide-react";
import type { ModelConfig, Project } from "../types";
import { modelIsImage } from "../modelApi";
import {
  canvasChatMessages,
  captureCanvasChat,
  requestCanvasAssistant,
  type CanvasChatMessage,
  type CanvasChatSnapshot,
  type CanvasReply,
} from "../canvasAssistant";
import "./CanvasAssistantPanel.css";
import RequestElapsed from "./RequestElapsed";
import CoordinatorQuestions from './CoordinatorQuestions';
import { useSkillPicker } from "./useSkillPicker";
import { resolveSkillPrompt } from "../skillInvocation";

type Props = {
  project: Project;
  models: ModelConfig[];
  selectedIds: string[];
  running: boolean;
  getProject: () => Project;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
  onMessage: (message: CanvasChatMessage) => void;
  onHistoryChange: (messages: CanvasChatMessage[]) => void;
  onProjectChange: (patch: Partial<Project>) => void;
  onApply: (
    reply: CanvasReply,
    snapshot: CanvasChatSnapshot,
    model?: ModelConfig,
  ) => { changedIds: string[]; createdIds: string[] };
  onRun: (id: string) => void;
};
export default function CanvasAssistantPanel(props: Props) {
  const { project, models, selectedIds } = props;
  const textModels = models.filter(
    (m) => !modelIsImage(m) && m.status !== "demo" && m.baseUrl.trim(),
  );
  const imageModels = models.filter(
    (m) => modelIsImage(m) && m.status !== "demo" && m.baseUrl.trim(),
  );

  const [question, setQuestion] = useState(() => (project.composerDraft || []).map(encodePart).join(""));
  const refs = compileInline(question).images;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const skillPicker = useSkillPicker(question, setQuestion, inputRef);
  const [memberMenu, setMemberMenu] = useState(false);
  const [mentionClosed, setMentionClosed] = useState(false);
  const [editing, setEditing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [runIds, setRunIds] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  const [showDeleted, setShowDeleted] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);
  useProjectActivity(project.id, busy);
  useEffect(() => {
    props.onBusyChange?.(busy);
  }, [busy, props.onBusyChange]);
  const history = canvasChatMessages(project.canvasChat);
  const matchingMessages = history.filter((m) =>
    showDeleted ? !!m.deletedAt : !m.deletedAt,
  );
  const messages = matchingMessages.slice(-visibleCount);
  const manageMessages = async (id?: string) => {
    if (!id && controller.current) return;
    if (
      !id &&
      !(await confirm({
        title: "清空画布对话？",
        description: "消息移到已删除消息，可恢复。画布节点和图片保留。",
        confirmLabel: "清空对话",
      }))
    )
      return;
    if (!id && controller.current) return;
    props.onHistoryChange(
      canvasChatMessages(props.getProject().canvasChat).map((m) =>
        !id || m.id === id
          ? {
              ...m,
              deletedAt:
                id && showDeleted ? undefined : new Date().toISOString(),
            }
          : m,
      ),
    );
  };
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, busy]);
  useEffect(() => { const close=(e:Event)=>{if(e.type==='keydown' && (e as KeyboardEvent).key!=='Escape')return;if(e.type==='keydown'||!(e.target as HTMLElement).closest('.canvas-assistant-members'))setMemberMenu(false);if(e.type==='keydown'||!(e.target as HTMLElement).closest('.canvas-assistant-mentions,.inline-input'))setMentionClosed(true);};document.addEventListener('pointerdown',close,true);document.addEventListener('keydown',close,true);return()=>{document.removeEventListener('pointerdown',close,true);document.removeEventListener('keydown',close,true)}} ,[]);
  const addRefs = (ids: string[]) => {
    const next = [...new Set([...refs, ...ids])];
    if (next.length > 8) {
      setError("一次最多引用 8 个节点。");
      return;
    }

    const nodes = props.getProject().nodes;
    const newParts = ids.filter(id => !compileInline(question).images.includes(id)).flatMap(id => { const n = nodes.find(n => n.id === id); return n ? [{ type: 'image' as const, id: n.id, label: n.data.label, url: n.data.url }] : []; });
    if (newParts.length) {
      const caret = inputRef.current?.selectionStart ?? question.length;
      setQuestion(question.slice(0, caret) + newParts.map(encodePart).join(' ') + question.slice(caret));
    }
    setError("");
  };
  useEffect(() => { props.onProjectChange({ composerDraft: decodeParts(question) }); }, [question]);
  const send = async () => {
    if (controller.current || !question.trim()) return;
    let snapshot: CanvasChatSnapshot;
    try {
      snapshot = captureCanvasChat(props.getProject(), [...new Set([...compileInline(question).images, ...refs])]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法引用节点");
      return;
    }
    const hasImages = snapshot.nodes.some((n) => !!n.data.url);
    const chosen = compileInline(question).members.find(p => p.type === 'member');
    if (chosen?.type === 'member') {
      const explicit = textModels.find(m => m.id === chosen.modelId || m.id === chosen.id);
      if (!explicit || memberTaskIssue(explicit, hasImages ? 'vision' : 'chat')) { setError('所选成员不可用或不支持本次任务，请重新选择。'); return; }
    }
    const model = (chosen?.type === 'member' ? textModels.find(m => m.id === chosen.modelId || m.id === chosen.id) : undefined) ||
      (projectFolders(project).length
        ? textModels.find((m) => !memberTaskIssue(m, "vision"))
        : undefined) ||
      textModels.find(
        (m) => !memberTaskIssue(m, hasImages ? "vision" : "chat"),
      );
    if (!model) {
      setError(
        hasImages
          ? "请在项目成员中添加支持看图的对话成员。"
          : "请在项目成员中添加对话成员。",
      );
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setStartedAt(Date.now());
    setBusy(true);
    setError("");
    setRunIds([]);
    const content = question.trim();
    setQuestion("");
    skillPicker.close();
    const message = (
      text: string,
      role: "user" | "assistant",
      nodeIds?: string[],
      sourceRecords?: ResourceSource[],
    ) =>
      props.onMessage({
        id: crypto.randomUUID(),
        role,
        content: text,
        inlineParts: role === "user" ? decodeParts(content) : undefined,
        time: new Date().toISOString(),
        nodeIds,
        sourceRecords,
      });
    message(displayInline(content), "user", snapshot.selectedIds);
    try {
      const invocation = await resolveSkillPrompt(content);
      abort.signal.throwIfAborted();
      const reply = await requestCanvasAssistant(
        model,
        snapshot,
        invocation.prompt,
        history.filter((m) => !m.deletedAt),
        editing,
        abort.signal,
        props.getProject(),
        setProgress,
        (memory) =>
          props.onProjectChange({
            folderMemories: {
              ...props.getProject().folderMemories,
              [model.id]: memory,
            },
          }),
        invocation.instructions,
      );
      abort.signal.throwIfAborted();
      const applied = editing
        ? props.onApply(
            reply,
            snapshot,
            imageModels.find(
              (m) =>
                !memberTaskIssue(
                  m,
                  reply.createImage?.referenceIds.length ? "edit" : "generate",
                ),
            ),
          )
        : { changedIds: [], createdIds: [] };
      const ids = [...applied.changedIds, ...applied.createdIds];
      setRunIds(ids);
      const status = editing
        ? `\n\n${ids.length ? `已修改 ${applied.changedIds.length} 个节点，新建 ${applied.createdIds.length} 个节点。可用画布撤销恢复；图片尚未生成。` : "本轮未修改画布。"}`
        : "";
      message(reply.answer + status, "assistant", ids, reply.sourceRecords);
    } catch (e) {
      if (!abort.signal.aborted) {
        const text = e instanceof Error ? e.message : "对话失败";
        setError(text);
        message(`未应用修改：${text}`, "assistant");
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setBusy(false);
      }
    }
  };
  const mention = question.match(/@([^@\n]*)$/);
  const options = mention && !mentionClosed
    ? project.nodes
        .filter(
          (n) =>
            !refs.includes(n.id) &&
            n.data.label.toLowerCase().includes(mention[1].toLowerCase()),
        )
        .slice(0, 8)
    : [];
  return (
    <aside
      className="canvas-assistant"
      aria-label="画布对话"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <span>
          <MessageSquare size={16} />
          画布对话
        </span>
        <button aria-label="关闭画布对话" onClick={props.onClose}>
          <X size={16} />
        </button>
      </header>
      <p className="canvas-assistant-routing">根据引用内容自动分配项目成员</p>
      <div className="management-actions" style={{ padding: "8px 14px" }}>
        <button onClick={() => setShowDeleted((value) => !value)}>
          {showDeleted ? "返回对话" : "已删除消息"} ·{" "}
          {history.filter((m) => m.deletedAt).length}
        </button>
        {!showDeleted && (
          <button
            disabled={busy || props.running || !messages.length}
            onClick={() => void manageMessages()}
          >
            清空对话
          </button>
        )}
      </div>
      <div className="canvas-assistant-history" aria-live="polite">
        {!messages.length && (
          <div className="canvas-assistant-empty">
            <MessageSquare size={24} />
            <p>选中节点，把想法写在这里</p>
            <small>
              可看图讨论、改提示词与尺寸数量，或从参考图创建改图节点。
            </small>
          </div>
        )}
        {matchingMessages.length > visibleCount && (
          <button onClick={() => setVisibleCount((count) => count + 60)}>
            加载更早消息（还有 {matchingMessages.length - visibleCount} 条）
          </button>
        )}
        {messages.map((m) => (
          <article key={m.id} className={m.role}>
            <small>{m.role === "user" ? "你" : "画布助手"}</small>
            <p>{m.inlineParts ? <InlineDisplay parts={m.inlineParts} images={project.nodes.filter(n => n.data.url).map(n => ({id:n.id,url:n.data.url!}))}/> : m.content}</p>
            <ResourceSources project={project} sources={m.sourceRecords} />
            <div
              className="canvas-message-actions"
              role="group"
              aria-label="消息操作"
            >
              {!showDeleted && (
                <button
                  title="复制消息"
                  aria-label="复制消息"
                  onClick={async () => {
                    try {
                      if (window.studioDesktop?.clipboard) {
                        const result =
                          await window.studioDesktop.clipboard.writeText(
                            m.content,
                          );
                        if (!result.ok) throw new Error("复制失败");
                      } else await navigator.clipboard.writeText(m.content);
                    } catch {
                      setError("复制失败，请选中文字后复制。");
                    }
                  }}
                >
                  <Copy size={14} />
                </button>
              )}
              {!showDeleted && (
                <button
                  title="记住这条"
                  aria-label="记住这条"
                  disabled={busy || props.running}
                  onClick={() => {
                    try {
                      props.onProjectChange({
                        memory: rememberMessage(
                          props.getProject(),
                          "canvas",
                          m.id,
                        ),
                        folderMemories: undefined,
                      });
                    } catch (error) {
                      setError((error as Error).message);
                    }
                  }}
                >
                  <BookmarkPlus size={14} />
                </button>
              )}
              <button
                title={showDeleted ? "恢复消息" : "删除消息"}
                aria-label={showDeleted ? "恢复消息" : "删除消息"}
                onClick={() => void manageMessages(m.id)}
              >
                {showDeleted ? <RotateCcw size={14} /> : <Trash2 size={14} />}
              </button>
            </div>
          </article>
        ))}
        {busy && (
          <p role="status">
            {progress || "正在读取引用并处理…"}{" "}
            <RequestElapsed startedAt={startedAt} />
          </p>
        )}
        {runIds
          .filter((id) =>
            project.nodes.some(
              (n) =>
                n.id === id &&
                n.data.kind === "generate" &&
                n.data.operation === "generate",
            ),
          )
          .map((id) => (
            <button
              key={id}
              disabled={props.running || busy}
              onClick={() => props.onRun(id)}
            >
              <Play size={13} />
              运行：{project.nodes.find((n) => n.id === id)?.data.label}
            </button>
          ))}
        <CoordinatorQuestions project={project} models={models} />
        <div ref={bottom} />
      </div>
      <div className="canvas-assistant-compose">
        <button
          disabled={!selectedIds.length || busy}
          onClick={() => addRefs(selectedIds)}
        >
          <Plus size={13} />
          引用选中节点
        </button>
        {options.length > 0 && (
          <div className="canvas-assistant-mentions">
            {options.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  addRefs([n.id]);
                  setQuestion(question.replace(/@([^@\n]*)$/, encodePart({ type: 'image', id: n.id, label: n.data.label, url: n.data.url }) + ' '));
                }}
              >
                {n.data.label}
              </button>
            ))}
          </div>
        )}
        <div className="canvas-assistant-members"><button title="选择成员" aria-label="选择对话成员" aria-expanded={memberMenu} onClick={() => setMemberMenu(v => !v)}>＠</button>{memberMenu && textModels.map(m => <button key={m.id} title={`选择成员 ${m.name}`} onClick={() => { insertInline(inputRef.current, { type: 'member', id: m.id, modelId: m.id, label: m.name }, setQuestion); setMemberMenu(false); }}>@ {m.name}</button>)}</div>
        {skillPicker.menu}
        <InlineInput imageSources={project.nodes.filter(n => n.data.url).map(n => ({ id: n.id, url: n.data.url! }))}
          ref={inputRef}
          {...skillPicker.inputProps}
          aria-label="画布对话内容"
          value={question}
          disabled={busy}
          onChange={(e) => { setMentionClosed(false); setQuestion(e.target.value); skillPicker.update(e.target.value, e.target.selectionStart); }}
          onClick={(e) => skillPicker.update(e.currentTarget.value, e.currentTarget.selectionStart)}
          placeholder="输入 / 或 $ 调用 Skill，@ 引用节点，例如：把背景改为暖灰色"
          onKeyDown={(e) => {
            if (skillPicker.onKeyDown(e)) return;
            if (
              e.key === "Enter" &&
              (e.ctrlKey || e.metaKey) &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {error && (
          <p className="canvas-assistant-error" role="alert">
            {error}
          </p>
        )}
        <div className="canvas-assistant-actions">
          <select
            aria-label="画布对话模式"
            disabled={busy}
            value={editing ? "edit" : "discuss"}
            onChange={(e) => setEditing(e.target.value === "edit")}
          >
            <option value="edit">修改节点</option>
            <option value="discuss">只讨论</option>
          </select>
          {busy ? (
            <button onClick={() => controller.current?.abort()}>
              <Square size={13} />
              停止
            </button>
          ) : (
            <button
              disabled={
                !question.trim() ||
                props.running
              }
              onClick={() => void send()}
            >
              <Send size={14} />
              发送
            </button>
          )}
        </div>
        <small>修改可撤销；生图需点击运行。Ctrl + Enter 发送。</small>
      </div>
    </aside>
  );
}
