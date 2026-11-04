import { useEffect, useRef, useState } from "react";
import type { ModelConfig } from "../types";
import RequestElapsed from "./RequestElapsed";
import ModelCallDetails from "./ModelCallDetails";
import { useProjectActivity } from "../projectActivity";
import {
  formatLatency,
  modelFingerprint,
  modelIsImage,
  usesApilioBanana,
  modelRequest,
  protocolLabels,
  type ModelResult,
} from "../modelApi";

export function ModelTestResult({ result }: { result: ModelResult }) {
  return (
    <div
      className={`model-test-result ${result.ok ? "is-success" : "is-error"}`}
      role="status"
    >
      <strong>
        {result.ok ? "测试成功" : "测试失败"} ·{" "}
        {formatLatency(result.elapsedMs)}
        {result.httpStatus ? ` · HTTP ${result.httpStatus}` : ""}
      </strong>
      <span>
        {result.error ||
          (result.models
            ? `获取到 ${result.models.length} 个模型；尚未验证模型调用能力。`
            : result.images
              ? "图片接口已返回结果。"
              : "模型已返回有效正文。")}
      </span>
      {result.outputTokens !== undefined && (
        <small>
          输出 {result.outputTokens} tokens · 总耗时平均{" "}
          {result.elapsedMs > 0
            ? (result.outputTokens / (result.elapsedMs / 1000)).toFixed(1)
            : "—"}{" "}
          tokens/s（含等待时间）
        </small>
      )}
      <small>
        测试时间 {new Date(result.checkedAt).toLocaleTimeString("zh-CN")}
      </small>
      {result.text && <pre>{result.text}</pre>}
      <ModelCallDetails
        details={[result.requestDetails, result.providerDetail]
          .filter(Boolean)
          .join("\n\n")}
        prompt={result.requestPrompt}
      />
      {result.partialText && (
        <details>
          <summary>查看已返回的部分回答（未完成）</summary>
          <pre>{result.partialText}</pre>
        </details>
      )}
      {result.images?.map((src, i) => (
        <img
          key={i}
          src={src}
          alt="接口测试生成的图片"
          referrerPolicy="no-referrer"
        />
      ))}
    </div>
  );
}
export default function ModelConnection({
  model,
  token,
  onChange,
  onResult,
}: {
  model: ModelConfig;
  token: string;
  onChange: (model: ModelConfig) => void;
  onResult: (model: ModelConfig, token: string, result: ModelResult) => void;
}) {
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState<ModelResult | null>(null),
    [models, setModels] = useState<{ id: string; name: string }[]>([]),
    [search, setSearch] = useState("");
  const [startedAt, setStartedAt] = useState(0);
  useProjectActivity(`model-test:${model.id}`, busy);
  const abort = useRef<AbortController | null>(null),
    revision = useRef(0);
  const fingerprint = modelFingerprint(model, token);
  useEffect(() => {
    revision.current++;
    abort.current?.abort();
    setBusy(false);
    setResult(null);
    return () => {
      revision.current++;
      abort.current?.abort();
    };
  }, [fingerprint]);
  useEffect(() => {
    setModels([]);
    setSearch("");
  }, [model.baseUrl, model.protocol, model.modelsPath, token]);
  async function run(action: "models" | "test" | "image") {
    if (abort.current && busy) return;
    const current = ++revision.current;
    abort.current = new AbortController();
    setBusy(true);
    setStartedAt(Date.now());
    setResult(null);
    const next = await modelRequest(model, action, {
      token,
      signal: abort.current.signal,
      prompt: "A simple blue circle on a plain white background.",
    });
    if (current !== revision.current) return;
    setResult(next);
    setBusy(false);
    if (next.ok && next.models) setModels(next.models);
    if (action !== "models") onResult(model, token, next);
  }
  const image = modelIsImage(model);
  return (
    <section className="model-connection" aria-label="模型接口测试">
      <div className="model-connection-actions">
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => run("models")}
        >
          获取可用模型
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => run(image ? "image" : "test")}
        >
          {image ? "测试生图 · 1 张" : "测试连接"}
        </button>
        {busy && (
          <button
            type="button"
            className="settings-text-button"
            onClick={() => {
              revision.current++;
              abort.current?.abort();
              setBusy(false);
              setResult({
                ok: false,
                error: "已取消等待；服务端可能仍在处理，请核对后再重试",
                elapsedMs: 0,
                checkedAt: new Date().toISOString(),
              });
            }}
          >
            取消等待
          </button>
        )}
      </div>
      {busy && <RequestElapsed startedAt={startedAt} />}
      <p className="settings-muted-small">
        {busy
          ? "正在请求模型服务…"
          : image
            ? "图片测试会真实生成 1 张图片，可能产生费用。"
            : "连接测试会发送一条简短消息，可能产生少量费用。"}{" "}
        列表获取失败时仍可手动填写模型 ID。
      </p>
      {models.length > 0 && (
        <div className="model-discovery">
          <label>
            搜索模型
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索名称或模型 ID"
            />
          </label>
          <label>
            从服务端列表选择
            <select
              value={
                models.some((m) => m.id === model.modelId) ? model.modelId : ""
              }
              onChange={(e) => {
                if (e.target.value)
                  onChange({
                    ...model,
                    modelId: e.target.value,
                    name: model.name || e.target.value,
                  });
              }}
            >
              <option value="">选择模型（{models.length} 个）</option>
              {models
                .filter(
                  (m) =>
                    m.id === model.modelId ||
                    `${m.id} ${m.name}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                )
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                    {m.name !== m.id ? ` · ${m.name}` : ""}
                  </option>
                ))}
            </select>
          </label>
          <small>列表可见不代表支持所有能力，请按服务商说明勾选。</small>
        </div>
      )}
      {result && <ModelTestResult result={result} />}
    </section>
  );
}

export function ModelProtocolFields({
  model,
  onChange,
}: {
  model: ModelConfig;
  onChange: (m: ModelConfig) => void;
}) {
  const protocol = model.protocol || "openai";
  const defaults = {
    openai: "/chat/completions",
    responses: "/responses",
    anthropic: "/messages",
    gemini: "/models/{model}:generateContent",
  };
  return (
    <>
      <label>
        接口协议
        <select
          value={protocol}
          onChange={(e) =>
            onChange({
              ...model,
              protocol: e.target.value as ModelConfig["protocol"],
              imageAdapter:
                e.target.value === "openai" ? model.imageAdapter : "standard",
              chatPath: "",
              imagePath: "",
              imageEditPath: "",
            })
          }
        >
          {Object.entries(protocolLabels).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {modelIsImage(model) && (
        <label>
          图片服务适配
          <select
            aria-label="图片服务适配"
            value={model.imageAdapter || "standard"}
            onChange={(e) =>
              onChange({
                ...model,
                imageAdapter: e.target.value as ModelConfig["imageAdapter"],
                ...(e.target.value !== "standard"
                  ? { protocol: "openai", timeoutSeconds: 300 }
                  : {}),
              })
            }
          >
            <option value="standard">标准协议（使用上方协议）</option>
            <option value="evolink-gemini">
              EvoLink · Banana / Gemini 图像
            </option>
            <option value="evolink-gpt">EvoLink · GPT Image</option>
            <option value="apilio-banana">Apilio · Banana 图像</option>
          </select>
          {usesApilioBanana(model) && (
            <small>
              Apilio 的 Banana 图片请求自动适配比例、清晰度和多张参考图。 Banana
              2.1 会按所选 1K／2K／4K 使用对应模型版本；其他模型保留原模型 ID。
            </small>
          )}
          {model.imageAdapter?.startsWith("evolink-") && (
            <small>
              使用官方 api.evolink.ai 地址及该服务的实际模型
              ID。本地参考图会上传到 EvoLink
              临时存储；提交一次任务后轮询结果，不自动重提生图请求。
            </small>
          )}
        </label>
      )}
      <div className="settings-form-grid">
        <label>
          请求等待
          <input value="不限时，支持手动停止" readOnly />
          <small>
            持续显示已用时间；切换页面不中断调用。服务商仍可能自行返回超时。
          </small>
        </label>
        {!modelIsImage(model) && (
          <label>
            回答长度上限 <span>tokens</span>
            <input
              type="number"
              min={16}
              max={32768}
              value={model.maxOutputTokens ?? 8192}
              onChange={(e) =>
                onChange({ ...model, maxOutputTokens: Number(e.target.value) })
              }
            />
            <small>
              默认 8192。长回答可适当调高；实际范围与费用取决于服务商。
            </small>
          </label>
        )}
      </div>
      <details className="model-advanced">
        <summary>高级接口路径（相对于 Base URL）</summary>
        <label>
          模型列表路径
          <input
            value={model.modelsPath || ""}
            placeholder="/models"
            onChange={(e) => onChange({ ...model, modelsPath: e.target.value })}
          />
        </label>
        <label>
          文本请求路径
          <input
            value={model.chatPath || ""}
            placeholder={defaults[protocol]}
            onChange={(e) => onChange({ ...model, chatPath: e.target.value })}
          />
        </label>
        <label>
          图片生成路径
          <input
            value={model.imagePath || ""}
            placeholder={
              protocol === "gemini" ? defaults.gemini : "/images/generations"
            }
            onChange={(e) => onChange({ ...model, imagePath: e.target.value })}
          />
        </label>
        {protocol === "openai" && (
          <label>
            图片编辑路径
            <input
              value={model.imageEditPath || ""}
              placeholder="/images/edits"
              onChange={(e) =>
                onChange({ ...model, imageEditPath: e.target.value })
              }
            />
          </label>
        )}
        <small>
          留空使用默认值。可填写 https://服务地址/v1
          或完整请求地址；自定义路径不要重复 /v1。
        </small>
      </details>
    </>
  );
}
