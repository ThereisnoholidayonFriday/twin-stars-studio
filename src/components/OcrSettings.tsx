import { useEffect, useState } from 'react';
import { studioCall } from '../studioServices';

export default function OcrSettings() {
  const [configured, setConfigured] = useState(false), [key, setKey] = useState('');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const desktop = !!window.studioDesktop?.services;
  useEffect(() => {
    let alive = true;
    if (desktop) void studioCall<{ configured: boolean }>('ocr.status').then(result => {
      if (alive) setConfigured(result.configured);
    }).catch(error => { if (alive) setMessage(error.message); });
    return () => { alive = false; };
  }, [desktop]);
  async function save(remove = false) {
    setBusy(true); setMessage('');
    try {
      const result = await studioCall<{ configured: boolean }>(remove ? 'ocr.remove' : 'ocr.save', remove ? undefined : { key });
      setConfigured(result.configured); setKey('');
      setMessage(remove ? result.configured ? '本机保存的密钥已移除，当前使用环境变量配置。' : 'GLM OCR 密钥已移除。' : 'GLM OCR 密钥已加密保存。');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <details className="settings-ocr" aria-label="GLM OCR 文字识别">
    <summary>默认资料识别 · GLM OCR · {configured ? '已配置' : '待配置'}</summary>
    <h2>文字识别 · GLM OCR</h2>
    <p>{configured ? '密钥已配置' : '待配置密钥'} · 读取资料、PDF 页面和图片时默认使用 GLM OCR，也用于成图文案检查。原图保留供视觉模型核对结构和材质。</p>
    <p>识别时将图片或页面发送至智谱，需要联网，费用由智谱账户承担。密钥加密保存在本机，不随项目导出。</p>
    <label className="api-model-search">GLM OCR API Key
      <input type="password" autoComplete="off" value={key} disabled={!desktop || busy}
        placeholder={configured ? '输入新密钥以替换' : '粘贴智谱 API Key'} onChange={event => setKey(event.target.value)} />
    </label>
    <button className="button secondary" disabled={!desktop || busy || !key.trim()} onClick={() => void save()}>保存 OCR 密钥</button>
    {configured && <button className="button secondary" disabled={busy} onClick={() => void save(true)}>移除 OCR 密钥</button>}
    {!desktop && <p>请使用 Windows 桌面版配置文字识别。</p>}
    {message && <p role="status">{message}</p>}
  </details>;
}
