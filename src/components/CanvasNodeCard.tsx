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
        {data.url ? (
          <img
            src={data.url}
            alt={data.label}
            draggable={false}
            decoding="async"
          />
        ) : (
          <button
            className="sn-empty-picture nodrag"
            aria-label="导入节点图片"
            onClick={() => input.current?.click()}
          >
            <ImagePlus size={32} />
            <span>上传图片</span>
          </button>
        )}
        {data.url && (
          <div
            className="studio-picture-footer nodrag nopan"
            onDoubleClick={(event) => event.stopPropagation()}
          >
            {!!data.legacyPreview && (
              <p className="studio-picture-legacy" role="status">
                旧版演示预览 · 非模型生成
                <br />
                白边和演示文字已写入旧图片
              </p>
            )}
            {data.kind === "result" && !data.legacyPreview && (
              <div className="studio-picture-result-meta">
                <span>
                  {data.producerRunning
                    ? "上次结果 · 正在生成新一批"
                    : data.outputWarning
                      ? "返回结果不符"
                      : data.stale
                        ? "历史结果 · 不计入本次生成"
                        : "生成结果"}
                </span>
                {!!data.requestedCount && (
                  <span>
                    本批 {String(data.outputIndex)}/{String(data.returnedCount)}{" "}
                    · 要求 {String(data.requestedCount)} 张
                  </span>
                )}
                {!!data.requestedOutput && (
                  <span>目标 {String(data.requestedOutput)}</span>
                )}
                {!!data.outputWarning && (
                  <span
                    className="studio-picture-output-warning nowheel"
                    role="status"
                  >
                    {String(data.outputWarning)}
                  </span>
                )}
              </div>
            )}
            <div className="studio-picture-save-row">
              <span>
                {data.width && data.height
                  ? `${data.width} × ${data.height} px`
                  : "原始图片"}
              </span>
              <button
                type="button"
                aria-label={`保存原图：${data.label}`}
                title="保存原始图片文件，不截取画布、不缩放或压缩"
                disabled={actions.savingImages?.includes(id)}
                onClick={(event) => {
                  event.stopPropagation();
                  actions.saveImage?.(id);
                }}
              >
                <Download size={13} />
                {actions.savingImages?.includes(id) ? "保存中…" : "保存原图"}
              </button>
            </div>
            {!!data.legacyPreview && (
              <button
                type="button"
                className="studio-picture-regenerate"
                disabled={actions.busy}
                title="使用原生成节点和原始参考图调用模型，费用以服务商计费为准"
                onClick={(event) => {
                  event.stopPropagation();
                  actions.regenerate?.(id);
                }}
              >
                <RefreshCw size={13} />
                从原图重新生成
              </button>
            )}
          </div>
        )}
        {data.url && selected && data.showActions !== false && (
          <div
            className="studio-picture-tools nodrag nopan"
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <button onClick={() => actions.edit(id)}>
              <Layers2 size={13} />
              编辑
            </button>
            <button onClick={() => actions.angle(id)}>
              <Orbit size={13} />
              多角度
            </button>
            <button onClick={() => actions.branch(id)}>
              <WandSparkles size={13} />
              修复
            </button>
          </div>
        )}
        <Handle
          type="source"
          position={Position.Right}
          title="OUT · 拖到节点或空白"
        />
      </div>
    );
  const prompt = data.kind === "prompt";
  const output: OutputValue = {
    sizeMode:
      data.outputSizeMode === "original"
        ? "auto"
        : data.outputSizeMode ||
          (data.sizeMode === "manual" ? "custom" : "auto"),
    ratio: data.ratio || "1:1",
    width: data.width || 2048,
    height: data.height || 2048,
    resolution: (data.resolution === "original"
      ? "2K"
      : data.resolution || "2K") as OutputValue["resolution"],
    count: data.count || Number(params.count) || 1,
  };
  const setOutput = (values: Partial<OutputValue>) =>
    patch({
      ...values,
      outputSizeMode: values.sizeMode || output.sizeMode,
      sizeMode:
        (values.sizeMode || output.sizeMode) === "custom" ? "manual" : "auto",
      ...(values.count ? { params: { ...params, count: values.count } } : {}),
    });
  return (
    <div
      className={`studio-operation sn-card ${selected ? "is-selected" : ""}`}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {importInput}
      <Handle
        type="target"
        position={Position.Left}
        title="旧版连接"
        style={{ opacity: 0, pointerEvents: 'none' }}
      />
      <header className="sn-heading">
        <span>
          {prompt ? <TextCursorInput size={14} /> : <OperationIcon size={14} />}
          <strong>{data.label}</strong>
        </span>
        {!prompt && runState && (
          <span className={`sn-run-state is-${runState}`} role="status">
            {runState === "running" ? (
              <LoaderCircle size={11} />
            ) : runState === "success" ? (
              <Check size={11} />
            ) : (
              <CircleAlert size={11} />
            )}
            {runState === "running"
              ? "运行中"
              : runState === "success"
                ? "已完成"
                : runState === "stopped"
                  ? "已停止"
                  : "失败"}
          </span>
        )}
        {!prompt &&
          (operation.params.length > 0 ||
            operation.inputs.filter((input) => input.kind === "image").length >
              1) && (
            <button
              className={`nodrag sn-icon ${expanded ? "active" : ""}`}
              aria-label={`${data.label}参数`}
              title="节点参数"
              aria-expanded={expanded}
              onClick={() => {
                setExpanded(!expanded);
                actions.configure?.(id);
              }}
            >
              <Settings2 size={14} />
            </button>
          )}
      </header>
      {runState !== "running" && typeof data.executionMessage === "string" && (
        <div
          className={`sn-execution-message ${data.executionFailed ? "is-error" : ""}`}
          role={data.executionFailed ? "alert" : "status"}
        >
          {data.executionMessage}
        </div>
      )}
      {runState !== "running" && typeof data.callDetails === "string" && (
        <ModelCallDetails
          details={data.callDetails}
          prompt={
            typeof data.requestPrompt === "string"
              ? data.requestPrompt
              : undefined
          }
        />
      )}
      {prompt && !!data.generatedByModelId && data.status && (
        <div className="sn-execution-message" role="status">
          {data.status}
        </div>
      )}
      {!prompt && <div className="sn-role-ports">
        {operation.inputs.map(role => {
          const counts = JSON.parse(String(data.inputPortCounts || '{}')) as Record<string, number>;
          const labels = JSON.parse(String(data.inputPortLabels || '{}')) as Record<string, string>;
          const count = (counts?.[role.key] || 0) + (role.kind === 'mask' && data.selectionMask ? 1 : 0);
          return <div key={role.key} className={`sn-role-port kind-${role.kind}`}>
            <Handle id={inputHandle(role.key)} type="target" position={Position.Left} title={`${role.label} · ${role.kind === 'mask' ? '黑白蒙版' : role.kind === 'image' ? '图片' : '文本'} · ${role.required ? '必需' : '可选'}`}/>
            <span><strong>{role.label}</strong><small>{role.required ? '必需' : '可选'} · {count}/{portLimit(role)}</small></span>
            <span className="sn-role-preview" title={labels?.[role.key]}>{labels?.[role.key] || (role.kind === 'mask' && data.selectionMask ? '已绘制选区' : '连接上游')}</span>
            {['image', 'mask'].includes(role.kind) && <><button className="nodrag nopan" aria-label={`上传${role.label}`} onClick={() => { importRole.current = role.key; input.current?.click(); }}><Plus size={13}/></button><button className="nodrag nopan" aria-label={`选择${role.label}`} onClick={() => actions.chooseReferences?.(id, role.key)}><MousePointer2 size={13}/></button></>}
          </div>;
        })}
        <div className="sn-output-label">输出 · {operation.output === 'text' ? '文本' : operation.output === 'plan' ? '详情方案与逐屏任务' : operation.output === 'layers' ? '可编辑图层' : operation.output === 'images' ? '图片集合' : '图片'}</div>
      </div>}
      {maskOpen && maskSource && <CanvasMaskEditor source={maskSource.url} onClose={() => setMaskOpen(false)} onSave={selectionMask => patch({ selectionMask, selectionMaskSourceId: maskSource.id })}/>}
      {!!data.selectionMask && <button className="nodrag sn-clear-mask" onClick={() => patch({ selectionMask: undefined, selectionMaskSourceId: undefined })}>清除手绘选区</button>}
      {!prompt && ['replicate', 'migrate'].includes(operation.id) && <p className="sn-task-notice">每张{operation.id === 'replicate' ? '模板' : '场景'}单独执行一次；失败后停止，不自动重试。</p>}
      {!prompt && operation.id === 'layer-separate' && <p className="sn-task-notice">主体拆层调用 1 次；语义拆层先分析再逐层提取（最多 6 层）。开启背景补全会额外生成 1 张背景。</p>}
      {prompt ? (
        <textarea
          className="sn-prompt sn-text-only nodrag nowheel"
          aria-label={`${data.label}内容`}
          placeholder="输入文字或提示词…"
          value={data.prompt || ""}
          onChange={(event) => patch({ prompt: event.target.value })}
        />
      ) : (
        <>
          {ui.references && (
            <div className="sn-reference-area">
              {refs.length ? (
                <div
                  className={`sn-reference-strip ${operation.id === "image-select" || operation.id === "image-collect" ? "sn-image-list" : ""}`}
                >
                  {refs.map((ref, index) => (
                    <div className="sn-reference-thumb" key={ref.id}>
                      <button
                        key={ref.id}
                        className="nodrag"
                        aria-label={
                          operation.id === "image-select"
                            ? `选择第 ${index + 1} 张图片`
                            : `编辑参考图片 ${index + 1}`
                        }
                        aria-pressed={
                          operation.id === "image-select"
                            ? (data.primaryReferenceId || refs[0]?.id) ===
                              ref.id
                            : undefined
                        }
                        onClick={() =>
                          operation.id === "image-select"
                            ? patch({ primaryReferenceId: ref.id })
                            : actions.edit(ref.id)
                        }
                      >
                        <img src={ref.url} alt={ref.label} />
                        {["compose", "migrate", "replicate"].includes(
                          operation.id,
                        ) && (
                          <small>
                            {operation.inputs.filter(
                              (role) => role.kind === "image",
                            )[index]?.label || "参考"}
                          </small>
                        )}
                      </button>
                      <button
                        className="sn-remove-ref nodrag nopan"
                        aria-label={`移除参考图片 ${index + 1}`}
                        title="移除引用，保留原图"
                        disabled={actions.busy}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          actions.removeReference?.(id, ref.id);
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="sn-add-ref nodrag"
                    aria-label="添加参考图片"
                    onClick={() => input.current?.click()}
                  >
                    <Plus size={17} />
                  </button>
                </div>
              ) : (
                <button
                  className="sn-upload-surface nodrag"
                  aria-label="上传参考图片"
                  onClick={() => input.current?.click()}
                >
                  <ImagePlus size={25} />
                  <span>
                    {data.waitingForInput ? "等待上游结果" : "添加参考图"}
                  </span>
                </button>
              )}
              <div className="sn-input-actions nodrag">
                <button onClick={() => input.current?.click()}>
                  <Plus size={12} />
                  上传
                </button>
                <button onClick={() => actions.chooseReferences?.(id)}>
                  <MousePointer2 size={12} />
                  画布参考
                </button>
                {ui.mask && (
                  <button
                    disabled={!refs[0]}
                    onClick={() => refs[0] && setMaskOpen(true)}
                  >
                    <ScanLine size={12} />
                    选区
                  </button>
                )}
                {ui.angle && (
                  <button disabled={!refs[0]} onClick={() => actions.angle(id)}>
                    <Orbit size={12} />
                    多角度
                  </button>
                )}
                {ui.detail && (
                  <button onClick={actions.detail}>
                    <FileText size={12} />
                    图需策划
                  </button>
                )}
              </div>
            </div>
          )}
          {ui.prompt && (
            <textarea
              className="sn-prompt nodrag nowheel"
              aria-label={`${data.label}提示词`}
              placeholder={
                operation.id === "text-join"
                  ? "追加文本（可选）…"
                  : operation.id === "angle-reference"
                    ? "补充角度要求（可选）…"
                    : operation.id === "prompt-reverse"
                      ? "输入分析重点（可选）…"
                      : operation.id === "prompt-edit"
                        ? "输入需要改写的提示词…"
                        : "描述想要的画面…"
              }
              value={data.prompt || ""}
              onChange={(event) => patch({ prompt: event.target.value })}
            />
          )}
          {(expanded || ui.primaryParams.length > 0) && (
            <div className="sn-params nodrag nopan nowheel">
              <OperationFields
                operation={operation.id}
                params={params}
                onChange={(params) => patch({ params })}
                fields={expanded ? undefined : ui.primaryParams}
              />

            </div>
          )}
        </>
      )}
      <footer
        className="sn-toolbar nodrag nopan"
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {!prompt && isLocalImageOperation(operation.id, params) && (
          <label className="sn-batch-mode" title="输入图片处理范围">
            <Images size={12} />
            <select
              aria-label="处理图片范围"
              value={data.batchMode === "first" ? "first" : "all"}
              onChange={(event) => patch({ batchMode: event.target.value })}
            >
              <option value="all">
                全部图片{refs.length ? ` · ${refs.length}` : ""}
              </option>
              <option value="first">主参考图</option>
            </select>
          </label>
        )}
        {!prompt &&
          ["image-collect", "image-select"].includes(operation.id) && (
            <span className="sn-input-count">{refs.length} 张输入</span>
          )}
        {!prompt && ui.model && (
          <CanvasModelPicker
            operation={operation.id}
            params={params}
            models={actions.models || []}
            modelId={data.modelId || ""}
            onChange={(modelId) => patch({ modelId })}
          />
        )}
        {!prompt && (
          <CanvasOutputSettings
            value={output}
            onChange={setOutput}
            showSize={ui.size}
            showResolution={ui.resolution}
            showCount={ui.count}
          />
        )}
        {(prompt || ui.text) && (
          <CanvasTextTools
            prompt={data.prompt || ""}
            language={data.language || "简体中文"}
            onLanguage={(language) => patch({ language })}
            onTranslate={(language) => actions.translate?.(id, language)}
          />
        )}
        {!prompt && (
          <button
            className="sn-run"
            disabled={actions.busy || !!data.waitingForInput}
            title={
              data.waitingForInput ? "请先运行上游节点" : operation.buttonLabel
            }
            aria-label={operation.buttonLabel}
            onClick={() => actions.run(id)}
          >
            <RunIcon
              size={16}
              className={runState === "running" ? "sn-spinning" : undefined}
            />
          </button>
        )}
      </footer>
      <Handle
        type="source"
        position={Position.Right}
        title="OUT · 拖到节点或空白"
        style={{ opacity: 0, pointerEvents: 'none' }}
      />
      <Handle id={outputHandle(outputKind(data))} type="source" position={Position.Right} title={`输出 · ${prompt ? '文本' : operation.output === 'plan' ? '方案文本' : operation.output === 'layers' ? '图层合成图' : operation.output === 'images' ? '图片集合' : operation.output === 'text' ? '文本' : '图片'}`} />
    </div>
  );
}

export default memo(CanvasNodeCard);
