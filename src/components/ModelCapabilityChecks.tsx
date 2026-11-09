import { useEffect, useRef, useState } from 'react';
import type { ModelConfig } from '../types';
import { modelCapabilities, modelCapabilityIdentity, modelCapabilityStatus, recordCapabilityVerification, type ModelCapability } from '../modelCapabilities';
import { capabilityProbeOutcome, probeModelCapability } from '../modelCapabilityProbe';
import type { ModelResult } from '../modelApi';
import { ModelTestResult } from './ModelConnection';
import './ModelSetupFields.css';

export const capabilityLabels: { id: ModelCapability; label: string }[] = [
  { id: 'text', label: '文本对话' }, { id: 'vision', label: '图片理解' }, { id: 'image', label: '图片生成' }, { id: 'edit', label: '图片编辑' }, { id: 'mask', label: '局部重绘' },
];
export const capabilityStatusLabels = { unverified: '未验证', verified: '已验证', failed: '不支持' };
export function CapabilityStatus({ model, capability }: { model: ModelConfig; capability: ModelCapability }) {
  const status = modelCapabilityStatus(model, capability);
  const check = status !== 'unverified' ? model.capabilityVerification?.checks[capability] : undefined;
  return <span className="api-capability-status" data-status={status} title={check ? `${new Date(check.checkedAt).toLocaleString('zh-CN')}${check.message ? ` · ${check.message}` : ''}` : '尚无当前配置的实际调用验证记录'}>{capabilityStatusLabels[status]}</span>;
}

export function CapabilityChecks({ model, token, onChange }: { model: ModelConfig; token: string; onChange: (model: ModelConfig) => void }) {
  const [selected, setSelected] = useState<ModelCapability>('text');
  const [image, setImage] = useState(''), [mask, setMask] = useState('');
  const [busy, setBusy] = useState(false), [result, setResult] = useState<ModelResult | null>(null), [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null), revision = useRef(0);
  const latestModel = useRef(model); latestModel.current = model;
  const identity = modelCapabilityIdentity(model), declared = modelCapabilities(model);
  useEffect(() => { if (!declared.includes(selected)) setSelected(declared[0] || 'text'); }, [declared.join('|'), selected]);
  useEffect(() => {
    revision.current++; controller.current?.abort(); setBusy(false); setResult(null); setError('');
    return () => { revision.current++; controller.current?.abort(); };
  }, [identity, token, selected, declared.join('|')]);
  async function upload(file: File | undefined, kind: 'image' | 'mask') {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) { setError('请选择不超过 8 MB 的 PNG、JPG 或 WebP 图片。'); return; }
    try {
      const value = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('读取图片失败')); reader.readAsDataURL(file); });
      if (kind === 'image') setImage(value); else setMask(value);
      setError('');
    } catch (cause) { setError((cause as Error).message); }
  }
  async function run() {
    if (busy) return;
    const current = ++revision.current, abort = new AbortController(); controller.current = abort;
    setBusy(true); setError(''); setResult(null);
    try {
      const next = await probeModelCapability(model, selected, token, abort.signal, image, mask);
      if (current !== revision.current || abort.signal.aborted) return;
      setResult(next);
      const outcome = capabilityProbeOutcome(selected, next);
      if (outcome !== 'unverified') onChange(recordCapabilityVerification(latestModel.current, selected, { ok: outcome === 'verified', checkedAt: next.checkedAt, error: outcome === 'failed' ? next.error : undefined }));
      else setError('本次未能确认能力，验证状态保持不变。请查看具体响应。');
    } catch (cause) { if (current === revision.current && !abort.signal.aborted) setError((cause as Error).message); }
    finally { if (current === revision.current) setBusy(false); }
  }
  return <details className="api-advanced api-capability-checks">
    <summary>逐项验证能力 <small>手动调用，可能计费</small></summary>
    <div className="api-advanced-body">
      <p>连接测试只检查连通性。下方每次只验证一项，发送一次真实模型请求；不会自动批量测试。已验证表示返回了对应内容，请自行检查实际效果。</p>
      <div className="api-capability-results">{declared.map(capability => <div key={capability}><span>{capabilityLabels.find(item => item.id === capability)?.label}</span><CapabilityStatus model={model} capability={capability} /></div>)}</div>
      <label>验证能力<select aria-label="验证能力" value={selected} disabled={busy} onChange={event => setSelected(event.target.value as ModelCapability)}>{declared.map(capability => <option key={capability} value={capability}>{capabilityLabels.find(item => item.id === capability)?.label}</option>)}</select></label>
      {['vision', 'edit', 'mask'].includes(selected) && <label>测试图片<input aria-label="能力测试图片" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void upload(event.target.files?.[0], 'image')} />{image && <img className="api-probe-preview" src={image} alt="能力测试图片预览" />}</label>}
      {selected === 'mask' && <label>黑白选区蒙版<input aria-label="能力测试蒙版" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void upload(event.target.files?.[0], 'mask')} /><small>白色区域修改，黑色区域保留；与测试图片同尺寸。</small>{mask && <img className="api-probe-preview" src={mask} alt="能力测试蒙版预览" />}</label>}
      <div className="model-connection-actions"><button type="button" className="secondary" disabled={busy || !declared.length || !model.baseUrl.trim() || !model.modelId.trim()} onClick={() => void run()}>{busy ? '正在验证…' : '调用一次并验证'}</button>{busy && <button type="button" onClick={() => { revision.current++; controller.current?.abort(); setBusy(false); setError('已停止等待，未更新能力状态；服务端可能仍在处理。'); }}>停止等待</button>}</div>
      {error && <p role="alert">{error}</p>}{result && <ModelTestResult result={result} />}
    </div>
  </details>;
}
