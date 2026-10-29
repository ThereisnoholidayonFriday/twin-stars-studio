import { createContext, useContext, useRef, useState } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import {
  ArrowUp,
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
} from "lucide-react";
import type { CanvasNodeData, ModelConfig } from "../types";
import {
  getOperation,
  inferOperation,
  createOperationParams,
} from "../canvasOperations";
import { nodeControls } from "../canvasNodeUI";
import {
  CanvasOutputSettings,
  CanvasTextTools,
  OperationFields,
  CanvasModelPicker,
  type OutputValue,
} from "./CanvasFields";
import "./CanvasNodeCard.css";
export const NodeContext = createContext<{
  edit: (id: string) => void;
  run: (id: string) => void;
  toggleGroup: (id: string) => void;
  angle: (id: string) => void;
  branch: (id: string) => void;
  configure?: (id: string) => void;
  patch?: (id: string, data: Partial<CanvasNodeData>) => void;
  importForNode?: (id: string, files: File[]) => void;
  chooseReferences?: (id: string) => void;
  translate?: (id: string, language: string) => void;
  detail?: () => void;
  models?: ModelConfig[];
  busy?: boolean;
}>({
  edit: () => {},
  run: () => {},
  toggleGroup: () => {},
  angle: () => {},
  branch: () => {},
});
export default function CanvasNodeCard({
  id,
  data,
  selected,
}: NodeProps<Node<CanvasNodeData>>) {
  const actions = useContext(NodeContext),
    [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const operation = getOperation(inferOperation(data)),
    params = { ...createOperationParams(operation.id), ...data.params },
    ui = nodeControls(operation.id, params);
  const refs = (data.inputPreviews || []) as {
    id: string;
    url: string;
    label: string;
    assetId?: string;
  }[];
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
        if (files.length) actions.importForNode?.(id, files);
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
          <img src={data.url} alt={data.label} draggable={false} />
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
        title="IN · 拖到空白添加上游"
      />
      <header className="sn-heading">
        <span>
          {prompt ? <TextCursorInput size={14} /> : <Sparkles size={14} />}
          <strong>{data.label}</strong>
        </span>
        {!prompt && (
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
                <div className="sn-reference-strip">
                  {refs.slice(0, 4).map((ref, index) => (
                    <button
                      key={ref.id}
                      className="nodrag"
                      aria-label={`编辑参考图片 ${index + 1}`}
                      onClick={() => actions.edit(ref.id)}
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
                    onClick={() => refs[0] && actions.edit(refs[0].id)}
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
                operation.id === "prompt-reverse"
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
              {expanded &&
                operation.inputs.filter((role) => role.kind === "image")
                  .length > 1 &&
                operation.inputs
                  .filter((role) => role.kind === "image")
                  .map((role, index) => (
                    <label className="cf-param sn-role" key={role.key}>
                      <span>{role.label}</span>
                      <select
                        aria-label={`${role.label}参考`}
                        value={String(params[`${role.key}AssetId`] || "")}
                        onChange={(event) =>
                          patch({
                            params: {
                              ...params,
                              [`${role.key}AssetId`]: event.target.value,
                            },
                          })
                        }
                      >
                        <option value="">
                          {refs[index]?.label || "选择参考"}
                        </option>
                        {refs.map((ref) => (
                          <option key={ref.id} value={ref.assetId}>
                            {ref.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
            </div>
          )}
        </>
      )}
      <footer
        className="sn-toolbar nodrag nopan"
        onDoubleClick={(event) => event.stopPropagation()}
      >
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
            <ArrowUp size={16} />
          </button>
        )}
      </footer>
      <Handle
        type="source"
        position={Position.Right}
        title="OUT · 拖到节点或空白"
      />
    </div>
  );
}
