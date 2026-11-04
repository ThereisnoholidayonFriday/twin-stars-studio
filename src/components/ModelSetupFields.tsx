import { useState } from "react";
import { Eye, EyeOff, ShieldCheck, SlidersHorizontal } from "lucide-react";
import type { ModelConfig } from "../types";
import ModelConnection, { ModelProtocolFields } from "./ModelConnection";
import type { ModelResult } from "../modelApi";
import "./ModelSetupFields.css";

const capabilities = [
  ["text", "文本对话"],
  ["vision", "看图分析"],
  ["image", "生成图片"],
  ["edit", "编辑图片"],
  ["mask", "局部重绘"],
];
export default function ModelSetupFields({
  model,
  token,
  localKeys,
  onChange,
  onToken,
  onResult,
}: {
  model: ModelConfig;
  token: string;
  localKeys: boolean;
  onChange: (model: ModelConfig) => void;
  onToken: (token: string) => void;
  onResult: (model: ModelConfig, token: string, result: ModelResult) => void;
}) {
  const [reveal, setReveal] = useState(false);
  const image = model.category === "image";
  return (
    <div className="api-setup">
      <div className="api-category" role="group" aria-label="模型用途">
        {(
          [
            ["reasoning", "对话与分析"],
            ["image", "生成与编辑"],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            key={value}
            aria-pressed={model.category === value}
            onClick={() =>
              onChange({
                ...model,
                category: value,
                capabilities: value === "image" ? ["image"] : ["text"],
                ...(value === "image" &&
                ["anthropic", "responses"].includes(model.protocol || "")
                  ? { protocol: "openai" }
                  : {}),
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      <section className="api-fields" aria-label="连接信息">
        <label>
          接口地址 <span>Base URL</span>
          <input
            aria-label="接口地址"
            type="url"
            required
            value={model.baseUrl}
            placeholder="https://api.example.com/v1"
            onChange={(e) => {
              if (e.target.value.trim() !== model.baseUrl.trim()) onToken("");
              onChange({ ...model, baseUrl: e.target.value });
            }}
          />
        </label>
        <label>
          API Key
          <div className="api-secret">
            <input
              aria-label="API Key"
              type={reveal ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => onToken(e.target.value)}
              placeholder="粘贴密钥，本机免认证接口可留空"
            />
            <button
              type="button"
              className="icon-button"
              aria-label={reveal ? "隐藏密钥" : "显示密钥"}
              onClick={() => setReveal(!reveal)}
            >
              {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>
        <div className="settings-form-grid">
          <label>
            模型 ID
            <input
              aria-label="模型 ID"
              required
              value={model.modelId}
              placeholder="服务商提供的模型标识"
              onChange={(e) => onChange({ ...model, modelId: e.target.value })}
            />
          </label>
          <label>
            显示名称 <span>可选</span>
            <input
              aria-label="显示名称"
              value={model.name}
              placeholder="默认使用模型 ID"
              onChange={(e) => onChange({ ...model, name: e.target.value })}
            />
          </label>
        </div>
        <p className="api-key-note">
          <ShieldCheck size={14} />
          {localKeys
            ? "密钥仅加密保存在这台电脑，不随项目导出。"
            : "网页仅在当前会话使用密钥；桌面版支持加密保存。"}
        </p>
      </section>
      <details className="api-advanced">
        <summary>
          <SlidersHorizontal size={16} />
          <span>高级设置</span>
          <small>
            {model.protocol === "gemini"
              ? "Gemini 原生"
              : model.protocol === "anthropic"
                ? "Claude Messages"
                : model.protocol === "responses"
                  ? "Responses"
                  : "OpenAI 兼容"}{" "}
            · 不限时
          </small>
        </summary>
        <div className="api-advanced-body">
          <ModelProtocolFields model={model} onChange={onChange} />
          <fieldset className="settings-capabilities">
            <legend>
              模型能力 <span>按服务商实际支持选择</span>
            </legend>
            {capabilities
              .filter(([id]) =>
                image
                  ? ["image", "edit", "mask"].includes(id)
                  : ["text", "vision"].includes(id),
              )
              .map(([id, label]) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={model.capabilities.includes(id)}
                    onChange={() =>
                      onChange({
                        ...model,
                        capabilities: model.capabilities.includes(id)
                          ? model.capabilities.filter((c) => c !== id)
                          : [...model.capabilities, id],
                      })
                    }
                  />
                  {label}
                </label>
              ))}
          </fieldset>
          <div className="settings-form-grid">
            <label>
              服务名称
              <input
                value={model.provider}
                onChange={(e) =>
                  onChange({ ...model, provider: e.target.value })
                }
              />
            </label>
            <label>
              并发任务数
              <input
                type="number"
                min={1}
                max={16}
                value={model.concurrency}
                onChange={(e) =>
                  onChange({
                    ...model,
                    concurrency: Math.max(
                      1,
                      Math.min(16, Math.floor(Number(e.target.value) || 1)),
                    ),
                  })
                }
              />
            </label>
          </div>
        </div>
      </details>
      <ModelConnection
        model={model}
        token={token}
        onChange={onChange}
        onResult={onResult}
      />
    </div>
  );
}
