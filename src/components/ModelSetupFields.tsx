import { useState } from "react";
import { Eye, EyeOff, ShieldCheck, SlidersHorizontal } from "lucide-react";
import type { ModelConfig } from "../types";
import ModelConnection, { ModelProtocolFields } from "./ModelConnection";
import type { ModelResult } from "../modelApi";
import { modelCapabilities } from "../modelCapabilities";
import { capabilityLabels, CapabilityChecks } from "./ModelCapabilityChecks";
import "./ModelSetupFields.css";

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

  return (
    <div className="api-setup">
      <fieldset className="api-capabilities">
        <legend>模型能力 <span>可多选</span></legend>
        <p>按服务商说明选择能力，同一模型可同时用于对话、看图、生成和编辑。</p>
        <div>{capabilityLabels.map(({ id, label }) => <label key={id}>
          <input type="checkbox" checked={modelCapabilities(model).includes(id)} disabled={modelCapabilities(model).length === 1 && modelCapabilities(model).includes(id)} onChange={event => {
            const capabilities = event.target.checked ? [...modelCapabilities(model), id] : modelCapabilities(model).filter(value => value !== id);
            onChange({ ...model, capabilities, category: capabilities.includes('text') ? 'reasoning' : capabilities.some(value => ['image', 'edit', 'mask'].includes(value)) ? 'image' : 'reasoning' });
          }} />{label}
        </label>)}</div>
      </fieldset>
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
              onChange({
                ...model,
                baseUrl: e.target.value,
                capabilityVerification: undefined,
                chatPath: "",
                modelsPath: "",
                imagePath: "",
                imageEditPath: "",
              });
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
              onChange={(e) =>
                onChange({
                  ...model,
                  modelId: e.target.value,
                })
              }
            />
          </label>
          <label>
            昵称 <span>可选</span>
            <input
              aria-label="昵称"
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
          <span>特殊接口路径</span>
        </summary>
        <div className="api-advanced-body">
          <ModelProtocolFields model={model} onChange={onChange} />
        </div>
      </details>
      <ModelConnection
        model={model}
        token={token}
        onChange={onChange}
        onResult={onResult}
      />
      <CapabilityChecks model={model} token={token} onChange={onChange} />
    </div>
  );
}
