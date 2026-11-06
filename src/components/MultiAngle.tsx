import { useRef, useState, useEffect, type PointerEvent, type CSSProperties } from "react";
import { Camera, X, RotateCcw, Upload, ArrowLeft, LoaderCircle } from "lucide-react";
import type { AngleSettings, Asset } from "../types";
import { importImage } from "../utils";
import { defaultAngle, clampAngle } from "../multiAngle";
import "./MultiAngle.css";

type Props = {
  asset: Asset;
  initialSettings?: AngleSettings;
  onApply: (settings: AngleSettings, source?: Asset, runImmediately?: boolean) => void | Promise<void>;
  onClose: () => void;
};
export default function MultiAngle({ asset, initialSettings, onApply, onClose }: Props) {
  const [source, setSource] = useState(asset);
  const [settings, setSettings] = useState<AngleSettings>({ ...defaultAngle, ...initialSettings, framing: initialSettings?.framing || "original" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ x: number; y: number; rotation: number; tilt: number } | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const patch = (value: Partial<AngleSettings>) => setSettings(s => ({ ...s, ...value }));
  const upload = async (file: File | undefined, back = false) => {
    if (!file) return;
    setLoading(true); setError("");
    try {
      const image = await importImage(file);
      if (back) patch({ backReference: image }); else setSource(image);
    } catch (err) { setError((err as Error).message); } finally { setLoading(false); }
  };
  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, rotation: settings.rotation, tilt: settings.tilt };
    setDragging(true);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start) patch({
      rotation: clampAngle(start.rotation + (event.clientX - start.x) * .8, -180, 180),
      tilt: clampAngle(start.tilt - (event.clientY - start.y) * .5, -60, 60),
    });
  };
  const stop = () => { drag.current = null; setDragging(false); };
  const reset = () => setSettings({ ...defaultAngle, mode: settings.mode, framing: "original", backReference: settings.backReference });
  const apply = async () => {
    if (applying || loading) return;
    setApplying(true); setError("");
    try { await onApply(settings, source, true); } catch (err) { setError((err as Error).message); }
    finally { setApplying(false); }
  };
  const radians = settings.rotation * Math.PI / 180, elevation = settings.tilt * Math.PI / 180;
  const cameraX = 120 + Math.sin(radians) * 84, cameraY = 110 + Math.cos(radians) * 30 - Math.sin(elevation) * 68;
  const rangeStyle = (value: number, min: number, max: number) => ({ "--range-fill": `${(value - min) / (max - min) * 100}%` }) as CSSProperties;
  return (
    <dialog ref={dialog} className="ma-dialog ma-reference-layout" onCancel={onClose} aria-label="多角度">
      <section className="ma-source-panel">
        <div className="ma-source-heading"><button onClick={onClose} aria-label="返回图片"><ArrowLeft size={15} />返回图片</button><span>{source.width} × {source.height}</span></div>
        <div className="ma-source-preview"><img src={source.url} alt={source.name} /></div>
        <label className="ma-source-upload"><Upload size={14} /><span>更换参考图片</span>
          <input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={loading || applying} onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </section>
      <section className="ma-control-panel">
        <header className="ma-header"><h2>多角度</h2>
          <button onClick={reset} title="重置角度" aria-label="重置角度" disabled={applying}><RotateCcw size={15} /></button>
          <button onClick={onClose} title="关闭" aria-label="关闭多角度面板"><X size={16} /></button>
        </header>
        <div className="ma-compact-body">
          <div className="ma-tabs" role="tablist" aria-label="控制对象">{(["subject", "camera"] as const).map(mode => (
            <button role="tab" key={mode} aria-selected={settings.mode === mode} className={settings.mode === mode ? "active" : ""} onClick={() => patch({ mode })}>{mode === "subject" ? "主体" : "摄像头"}</button>
          ))}</div>
          <div className={`ma-orbit-pad ${settings.mode} ${dragging ? "is-dragging" : ""}`}
            onPointerDown={begin} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
            role="slider" tabIndex={0} aria-label="拖动调整视角，也可用方向键调整" aria-valuemin={-180} aria-valuemax={180}
            aria-valuenow={settings.rotation} aria-valuetext={`旋转 ${settings.rotation} 度，倾斜 ${settings.tilt} 度`}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
              event.preventDefault();
              patch(event.key === "ArrowLeft" || event.key === "ArrowRight"
                ? { rotation: clampAngle(settings.rotation + (event.key === "ArrowRight" ? 5 : -5), -180, 180) }
                : { tilt: clampAngle(settings.tilt + (event.key === "ArrowUp" ? 5 : -5), -60, 60) });
            }}>
            {settings.mode === "subject" ? <div className="ma-subject-scene">
              <div className="ma-subject-cube" style={{ transform: `rotateX(${-20 - settings.tilt * .6}deg) rotateY(${-35 + settings.rotation}deg) scale(${.8 + settings.zoom / 500})` }}>
                <div className="ma-cube-back"><img src={source.url} alt="主体角度示意" draggable={false} /></div>
                <div className="ma-cube-side"><span>↓</span></div><div className="ma-cube-floor"><span>↔</span></div>
              </div>
            </div> : <>
              <svg className="ma-orbit-sphere" viewBox="0 0 240 220" aria-hidden="true">
                <circle cx="120" cy="110" r="84" />
                {[22, 45, 66].map(radius => <ellipse key={radius} cx="120" cy="110" rx={radius} ry="84" />)}
                {[24, 48, 69].map(radius => <ellipse key={radius} cx="120" cy="110" rx="84" ry={radius} />)}
                {[-45, 45].map(angle => <ellipse key={angle} cx="120" cy="110" rx="43" ry="84" transform={`rotate(${angle} 120 110)`} />)}
                <line x1={cameraX} y1={cameraY} x2="120" y2="110" strokeDasharray="3 4" />
              </svg>
              <img className="ma-orbit-subject" src={source.url} alt="摄像头环绕主体示意" draggable={false} style={{ transform: `translate(-50%,-50%) scale(${settings.zoom / 100})` }} />
              <span className="ma-camera-marker" style={{ left: `${cameraX / 240 * 100}%`, top: `${cameraY / 220 * 100}%` }}><Camera size={20} /></span>
            </>}
            <small className="ma-preview-note">拖动调整 · 角度示意</small>
          </div>
          {(["rotation", "tilt"] as const).map(key => {
            const min = key === "rotation" ? -180 : -60, max = -min, label = key === "rotation" ? "旋转" : "倾斜";
            return <label className="ma-simple-control" key={key}><span>{label}
              <input aria-label={`${label}数值`} type="number" min={min} max={max} value={settings[key]} onChange={e => patch({ [key]: clampAngle(Number(e.target.value), min, max) })} /></span>
              <input className="ma-range" aria-label={`${label}滑块`} type="range" min={min} max={max} value={settings[key]} style={rangeStyle(settings[key], min, max)} onChange={e => patch({ [key]: Number(e.target.value) })} />
            </label>;
          })}
          <label className="ma-simple-control"><span>缩放<output>{settings.zoom === 100 ? "中等" : `${settings.zoom < 100 ? "远景" : "近景"} · ${settings.zoom}%`}</output></span>
            <input className="ma-range" aria-label="缩放" type="range" min={50} max={200} value={settings.zoom} style={rangeStyle(settings.zoom, 50, 200)} onChange={e => patch({ zoom: Number(e.target.value), framing: "original" })} />
          </label>
          <details className="ma-advanced"><summary>更多设定</summary>
            <label className="ma-pose-lock"><input type="checkbox" checked={settings.lockPose !== false} onChange={e => patch({ lockPose: e.target.checked })} />锁定人物当前动作</label>
            <label className="ma-framing">景别<select aria-label="景别" value={settings.framing || "original"} onChange={e => patch({ framing: e.target.value as AngleSettings["framing"] })}>
              <option value="original">跟随缩放</option><option value="close">近景</option><option value="medium">中景</option><option value="wide">远景</option>
            </select></label>
            <div className="ma-back-reference"><span>背面参考图（可选）</span>
              {settings.backReference && <div><img src={settings.backReference.url} alt="产品背面参考" /><button onClick={() => patch({ backReference: undefined })}>移除</button></div>}
              <label className="ma-upload-button"><Upload size={13} />{settings.backReference ? "更换背面参考" : "上传背面参考"}
                <input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={loading || applying} onChange={e => { void upload(e.target.files?.[0], true); e.target.value = ""; }} />
              </label>
            </div>
          </details>
          {error && <p className="ma-error" role="alert">{error}</p>}
        </div>
        <footer className="ma-footer"><button className="ma-cancel" onClick={onClose}>取消</button>
          <button className="ma-apply" disabled={loading || applying} onClick={() => void apply()}>{applying && <LoaderCircle className="spin" size={14} />}{loading ? "读取中…" : applying ? "处理中…" : "立即使用"}</button>
          <small>使用已配置的图片模型生成新视角</small>
        </footer>
      </section>
    </dialog>
  );
}
