import ImageResultCard from './ImageResultCard';
import CanvasThumbnail from './CanvasThumbnail';
import InlineInput from './InlineInput';
import { displayInline } from '../inlineContent';
import { memo, useContext, useRef, useState } from "react";
import CanvasMaskEditor from './CanvasMaskEditor';
import { inputHandle, outputHandle, outputKind, portLimit } from '../canvasPorts';
import ModelCallDetails from "./ModelCallDetails";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import {
  ArrowUp,
  X,
  Download,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Group,
  ImagePlus,
  Layers2,
  Orbit,
  Settings2,
  Sparkles,
  TextCursorInput,
  WandSparkles,
  MousePointer2,
  ScanLine,
  FileText,
  Plus,
  Images,
  ListFilter,
  Combine,
  Check,
  LoaderCircle,
  CircleAlert,
  SlidersHorizontal,
} from "lucide-react";
import type { CanvasNodeData } from "../types";
import {
  getOperation,
  inferOperation,
  createOperationParams,
} from "../canvasOperations";
import { nodeControls } from "../canvasNodeUI";
import { isLocalImageOperation } from "../localImageOperations";
import {
  CanvasOutputSettings,
  CanvasTextTools,
  OperationFields,
  CanvasModelPicker,
  type OutputValue,
} from "./CanvasFields";
import "./CanvasNodeCard.css";
import { NodeContext } from "./CanvasNodeContext";
function CanvasNodeCard({
  id,
  data,
  selected,
}: NodeProps<Node<CanvasNodeData>>) {
  const actions = useContext(NodeContext),
    [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const importRole = useRef<string | undefined>(undefined);
  const [maskOpen, setMaskOpen] = useState(false);
  const operation = getOperation(inferOperation(data)),
    params = { ...createOperationParams(operation.id), ...data.params },
    ui = nodeControls(operation.id, params);
  const RunIcon =
    actions.runStates?.[id] === "running" ? LoaderCircle : ArrowUp;
  const OperationIcon =
    operation.id === "image-collect"
      ? Images
      : operation.id === "image-select"
        ? ListFilter
        : operation.id === "text-join"
          ? Combine
          : ui.local
            ? SlidersHorizontal
            : Sparkles;
  const runState = actions.runStates?.[id];
  const refs = (data.inputPreviews || []) as {
    id: string;
    url: string;
    label: string;
    assetId?: string;
    width?: number;
    height?: number;
  }[];
  const portIds = JSON.parse(String(data.inputPortIds || '{}')) as Record<string, string[]>;
  const maskSource = refs.find(r => (portIds[operation.id === 'migrate' ? 'target' : 'source'] || []).includes(r.id)) || refs[0];
  const patch = (values: Partial<CanvasNodeData>) =>
    actions.patch?.(id, values);
  const importInput = (
    <input
      ref={input}
      hidden
      className="nodrag"
      type="file"
      accept="image/*"
      multiple
      onChange={(event) => {
        const files = Array.from(event.target.files || []);
        if (files.length) actions.importForNode?.(id, files, importRole.current);
        importRole.current = undefined;
        event.target.value = "";
      }}
    />
  );
  if (data.kind === "group")
    return (
      <div
        className={`canvas-group ${selected ? "selected" : ""}`}
        onDoubleClick={(event) => {
          event.stopPropagation();
          actions.toggleGroup(id);
        }}
      >
        <span>
          <Group size={14} />
          {data.label}
          <em>{Number(data.imageCount) || 0} 张图片</em>
        </span>
        <button
          className="canvas-group-toggle nodrag"
          aria-label={data.collapsed ? "展开分组" : "折叠分组"}
          onClick={(event) => {
            event.stopPropagation();
            actions.toggleGroup(id);
          }}
        >
          {data.collapsed ? (
            <ChevronRight size={14} />
          ) : (
            <ChevronDown size={14} />
          )}
        </button>
        <Handle
          type="source"
          position={Position.Right}
          id="group-output"
          title="连接组内全部图片"
        />
      </div>
    );
  if (data.kind === "image" || data.kind === "result")
    return (
      <div
        className={`studio-picture ${selected ? "is-selected" : ""} ${!data.url ? "is-empty" : ""}`}
        onDoubleClick={(event) => {
          event.stopPropagation();
          data.url ? actions.edit(id) : input.current?.click();
        }}
      >
        {importInput}
        <Handle
          type="target"
          position={Position.Left}
          title="IN · 拖到空白添加上游"
        />
        {data.url ? <ImageResultCard url={data.url} name={data.label} canvasPreview sourceSize={data.width && data.height ? { width: data.width, height: data.height } : undefined} aspectRatio={(data.width || 1024) / (data.height || 1024)}
          onPreview={() => actions.configure?.(id)} onRegenerate={() => actions.regenerate?.(id)}
          onReference={() => actions.reference?.(id)} onCanvas={() => actions.focus?.(id)} busy={actions.busy} showActions={selected}/>
          : data.unavailable ? <div className="sn-empty-picture">图片已归档或移至回收站</div> : <button className="sn-empty-picture nodrag" aria-label="导入节点图片" onClick={() => input.current?.click()}><ImagePlus size={32}/><span>上传图片</span></button>}
        <Handle
          type="source"
          position={Position.Right}
          title="OUT · 拖到节点或空白"
        />
      </div>
    );
  const prompt = data.kind === "prompt";
  return <div className={`studio-operation sn-card sn-compact ${selected ? 'is-selected' : ''}`}>
    <header className="sn-heading"><span>{prompt ? <TextCursorInput size={14}/> : <OperationIcon size={14}/>}<strong>{data.label}</strong></span>
      {prompt && <button className="nodrag" title="收藏到提示词库" aria-label="收藏到提示词库" disabled={!data.prompt?.trim()} onClick={() => actions.collectPrompt?.(id)}>收藏</button>}
      {typeof data.executionMessage === 'string' && <button className="nodrag" title="任务详情" aria-label="任务详情" onClick={() => setExpanded(v => !v)}><CircleAlert size={14}/></button>}
      {!prompt && <button className="nodrag" title="编辑节点" aria-label={`${data.label}参数`} onClick={() => actions.configure?.(id)}><Settings2 size={14}/></button>}
    </header>
    <Handle type="target" position={Position.Left} title="连接上游，也可在下方直接输入"/>
    {!prompt && operation.inputs.map((role, i) => <Handle key={role.key} id={inputHandle(role.key)} type="target" position={Position.Left} style={{ top: "50%", opacity: 0, pointerEvents: "none" }} title={`${role.label} · 可连接上游${role.kind === 'text' ? '，也可在下方直接输入' : ''}`}/>)}
    {prompt ? <InlineInput className="sn-prompt sn-text-only nodrag nowheel" aria-label={`${data.label}内容`} placeholder="输入文字或提示词…" value={data.prompt || ''} onChange={e => patch({ prompt: e.target.value })}/> :
      <div className="sn-content-preview" onDoubleClick={() => actions.configure?.(id)}>
        {refs.length ? <div className="sn-preview-images">{refs.slice(0, 4).map(ref => <CanvasThumbnail key={ref.id} src={ref.url} sourceWidth={ref.width} sourceHeight={ref.height} alt={ref.label}/>)}</div> : <OperationIcon size={42}/>}
        {data.prompt ? <p>{displayInline(data.prompt)}</p> : <small>{operation.output === 'text' ? '选择后输入分析要求' : '选择后描述画面或添加参考图'}</small>}
      </div>}
    {runState === 'running' && <div className="sn-execution-message" role="status"><LoaderCircle size={16} aria-label="正在处理"/></div>}
    {expanded && <div className="sn-task-details nodrag nowheel"><p>{String(data.executionMessage || '')}</p><ModelCallDetails details={typeof data.callDetails === 'string' ? data.callDetails : undefined} prompt={typeof data.requestPrompt === 'string' ? data.requestPrompt : undefined}/></div>}
    {selected && ui.mask && maskSource && <button className="nodrag" onClick={() => setMaskOpen(true)}>绘制选区</button>}
    {maskOpen && maskSource && <CanvasMaskEditor source={maskSource.url} onClose={() => setMaskOpen(false)} onSave={selectionMask => patch({ selectionMask, selectionMaskSourceId: maskSource.id })}/>}
    {!!data.selectionMask && selected && <button className="nodrag" onClick={() => patch({ selectionMask: undefined, selectionMaskSourceId: undefined })}>清除选区</button>}
    <Handle type="source" position={Position.Right} title="旧版输出" style={{ opacity: 0, pointerEvents: 'none' }}/>
    <Handle id={outputHandle(outputKind(data))} type="source" position={Position.Right} title={`输出 · ${prompt ? '文本' : operation.output === 'text' ? '文本' : '图片'}`}/>
  </div>;
}

export default memo(CanvasNodeCard);
