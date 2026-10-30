import { useEffect, useRef, useState } from "react";
import { MessageSquare, X, Plus, Send, Square, Play } from "lucide-react";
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

type Props = {
  project: Project;
  models: ModelConfig[];
  selectedIds: string[];
  running: boolean;
  getProject: () => Project;
  onClose: () => void;
  onMessage: (message: CanvasChatMessage) => void;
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
  const [modelId, setModelId] = useState(
    textModels.find((m) => m.capabilities.includes("vision"))?.id ||
      textModels[0]?.id ||
      "",
  );
  const [imageModelId, setImageModelId] = useState(imageModels[0]?.id || "");
  const [refs, setRefs] = useState<string[]>([]);
  const [question, setQuestion] = useState("");
  const [editing, setEditing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [runIds, setRunIds] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const messages = canvasChatMessages(project.canvasChat);
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, busy]);
  const addRefs = (ids: string[]) => {
    const next = [...new Set([...refs, ...ids])];
    if (next.length > 8) {
      setError("一次最多引用 8 个节点。");
      return;
    }
    setRefs(next);
    setError("");
  };
  const send = async () => {
    if (controller.current || !question.trim()) return;
    const model = textModels.find((m) => m.id === modelId);
    if (!model) {
      setError("请在 API 设置中配置文本模型；看图需要 vision 能力。");
      return;
    }
    let snapshot: CanvasChatSnapshot;
    try {
      snapshot = captureCanvasChat(props.getProject(), refs);
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法引用节点");
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setRunIds([]);
    const content = question.trim();
    setQuestion("");
    const message = (
      text: string,
      role: "user" | "assistant",
      nodeIds?: string[],
    ) =>
      props.onMessage({
        id: crypto.randomUUID(),
        role,
        content: text,
        time: new Date().toISOString(),
        nodeIds,
      });
    message(content, "user", refs);
    try {
      const reply = await requestCanvasAssistant(
        model,
        snapshot,
        content,
        messages,
        editing,
        abort.signal,
      );
      abort.signal.throwIfAborted();
      const applied = editing
        ? props.onApply(
            reply,
            snapshot,
            imageModels.find((m) => m.id === imageModelId),
          )
        : { changedIds: [], createdIds: [] };
      const ids = [...applied.changedIds, ...applied.createdIds];
      setRunIds(ids);
      const status = editing
        ? `\n\n${ids.length ? `已修改 ${applied.changedIds.length} 个节点，新建 ${applied.createdIds.length} 个节点。可用画布撤销恢复；图片尚未生成。` : "本轮未修改画布。"}`
        : "";
      message(reply.answer + status, "assistant", ids);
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
  const options = mention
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
      <div className="canvas-assistant-models">
        <label>
          对话模型
          <select
            aria-label="画布对话模型"
            value={modelId}
            disabled={busy}
            onChange={(e) => setModelId(e.target.value)}
          >
            <option value="">选择文本模型</option>
            {textModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.modelId}
                {m.capabilities.includes("vision") ? " · 看图" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          新建改图使用
          <select
            aria-label="对话改图模型"
            value={imageModelId}
            disabled={busy}
            onChange={(e) => setImageModelId(e.target.value)}
          >
            <option value="">选择图像模型</option>
            {imageModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.modelId}
              </option>
            ))}
          </select>
        </label>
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
        {messages.map((m) => (
          <article key={m.id} className={m.role}>
            <small>{m.role === "user" ? "你" : "画布助手"}</small>
            <p>{m.content}</p>
          </article>
        ))}
        {busy && <p role="status">正在读取引用并处理…</p>}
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
        <div className="canvas-assistant-refs">
          {refs.map((id) => {
            const n = project.nodes.find((n) => n.id === id);
            return (
              <button
                key={id}
                disabled={busy}
                title="移除引用"
                onClick={() => setRefs(refs.filter((r) => r !== id))}
              >
                {n?.data.url && <img src={n.data.url} alt="" />}
                <span>{n?.data.label || "节点已删除"}</span>
                <X size={12} />
              </button>
            );
          })}
        </div>
        {options.length > 0 && (
          <div className="canvas-assistant-mentions">
            {options.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  addRefs([n.id]);
                  setQuestion(
                    question.replace(/@([^@\n]*)$/, `@${n.data.label} `),
                  );
                }}
              >
                {n.data.label}
              </button>
            ))}
          </div>
        )}
        <textarea
          aria-label="画布对话内容"
          maxLength={6000}
          value={question}
          disabled={busy}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="输入 @ 引用节点，例如：把背景改为暖灰色，生成 2 张 2K 图片"
          onKeyDown={(e) => {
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
              disabled={!question.trim() || !refs.length || props.running}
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
