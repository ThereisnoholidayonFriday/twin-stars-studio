import { useRef, useState, useEffect, type PointerEvent } from "react";
import { Camera, Box, X, RotateCcw, Upload } from "lucide-react";
import type { AngleSettings, Asset } from "../types";
import { importImage } from "../utils";
import { defaultAngle, clampAngle } from "../multiAngle";
import "./MultiAngle.css";

type Props = {
  asset: Asset;
  initialSettings?: AngleSettings;
  onApply: (
    settings: AngleSettings,
    source?: Asset,
    runImmediately?: boolean,
  ) => void;
  onClose: () => void;
};
export default function MultiAngle({
  asset,
  initialSettings,
  onApply,
  onClose,
}: Props) {
  const [source, setSource] = useState(asset),
    [settings, setSettings] = useState<AngleSettings>({
      ...defaultAngle,
      ...initialSettings,
      framing: initialSettings
        ? initialSettings.framing || "original"
        : defaultAngle.framing,
    }),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [dragging, setDragging] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    drag = useRef<{
      x: number;
      y: number;
      rotation: number;
      tilt: number;
    } | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const patch = (value: Partial<AngleSettings>) =>
    setSettings((s) => ({ ...s, ...value }));
  const upload = async (file: File | undefined, back = false) => {
    if (!file) return;
    setLoading(true);
    setError("");
    try {
      const image = await importImage(file);
      if (back) patch({ backReference: image });
      else setSource(image);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const begin = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      rotation: settings.rotation,
      tilt: settings.tilt,
    };
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d)
      patch({
        rotation: clampAngle(d.rotation + (e.clientX - d.x) * 0.8, -180, 180),
        tilt: clampAngle(d.tilt - (e.clientY - d.y) * 0.5, -60, 60),
      });
  };
  const stop = () => {
    drag.current = null;
    setDragging(false);
  };
  const radians = (settings.rotation * Math.PI) / 180,
    tilt = (settings.tilt * Math.PI) / 180;
  const cx = 180 + Math.sin(radians) * 125,
    cy = 125 + Math.cos(radians) * 34 - Math.sin(tilt) * 75;
  const extreme =
    Math.abs(settings.rotation) >= 120 || Math.abs(settings.tilt) >= 45;
  return (
    <dialog
      ref={dialog}
      className="ma-dialog ma-compact"
      onCancel={onClose}
      aria-label="多角度"
    >
      <header className="ma-header">
        <div>
          <small>MULTI-ANGLE</small>
          <h2>多角度</h2>
        </div>
        <button
          className="ma-icon-button"
          onClick={onClose}
          aria-label="关闭多角度面板"
        >
          <X size={18} />
        </button>
      </header>
      <div className="ma-compact-body">
        <label className="ma-source-upload">
          <img src={source.url} alt="原始参考图" />
          <span>
            <b>{source.name}</b>
            <small>
              更换原图 · {source.width} × {source.height}
            </small>
          </span>
          <Upload size={17} />
          <input
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={loading}
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <div className="ma-tabs" role="tablist" aria-label="控制对象">
          {(["subject", "camera"] as const).map((mode) => (
            <button
              role="tab"
              key={mode}
              aria-selected={settings.mode === mode}
              className={settings.mode === mode ? "active" : ""}
              onClick={() => patch({ mode })}
            >
              {mode === "subject" ? <Box size={15} /> : <Camera size={15} />}{" "}
              {mode === "subject" ? "主体" : "摄像机"}
            </button>
          ))}
        </div>
        <div
          className={`ma-orbit-pad ${dragging ? "is-dragging" : ""}`}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={stop}
          onPointerCancel={stop}
          onLostPointerCapture={stop}
          role="slider"
          tabIndex={0}
          aria-label="拖动调整视角，也可用方向键调整"
          aria-valuemin={-180}
          aria-valuemax={180}
          aria-valuenow={settings.rotation}
          aria-valuetext={`水平旋转 ${settings.rotation} 度，倾斜 ${settings.tilt} 度`}
          onKeyDown={(e) => {
            if (
              ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                e.key,
              )
            ) {
              e.preventDefault();
              patch(
                e.key === "ArrowLeft" || e.key === "ArrowRight"
                  ? {
                      rotation: clampAngle(
                        settings.rotation + (e.key === "ArrowRight" ? 5 : -5),
                        -180,
                        180,
                      ),
                    }
                  : {
                      tilt: clampAngle(
                        settings.tilt + (e.key === "ArrowUp" ? 5 : -5),
                        -60,
                        60,
                      ),
                    },
              );
            }
          }}
        >
          <svg viewBox="0 0 360 240" aria-hidden="true">
            <ellipse cx="180" cy="118" rx="133" ry="93" />
            <ellipse cx="180" cy="118" rx="133" ry="37" strokeDasharray="4 5" />
            <ellipse cx="180" cy="118" rx="58" ry="93" />
            <line x1={cx} y1={cy} x2="180" y2="118" strokeDasharray="3 4" />
            {settings.mode === "camera" && (
              <g transform={`translate(${cx},${cy})`}>
                <circle r="22" fill="#edf0f8" />
                <path
                  d="M-10 -7H5V7H-10ZM5 -3L13 -8V8L5 3Z"
                  fill="#252b38"
                  stroke="none"
                />
              </g>
            )}
          </svg>
          <div
            className="ma-orbit-subject"
            style={{
              transform: `translate(-50%,-50%) ${settings.mode === "subject" ? `rotateY(${settings.rotation}deg) rotateX(${-settings.tilt}deg)` : ""}`,
            }}
          >
            <img src={source.url} alt="主体角度示意" draggable={false} />
          </div>
          <span>
            {settings.mode === "camera" ? "拖动摄像机" : "拖动主体"} · 参数示意
          </span>
        </div>
        {(["rotation", "tilt"] as const).map((key) => (
          <label className="ma-simple-control" key={key}>
            <span>
              {key === "rotation" ? "旋转" : "倾斜"}
              <input
                aria-label={key === "rotation" ? "旋转数值" : "倾斜数值"}
                type="number"
                min={key === "rotation" ? -180 : -60}
                max={key === "rotation" ? 180 : 60}
                value={settings[key]}
                onChange={(e) =>
                  patch({
                    [key]: clampAngle(
                      Number(e.target.value),
                      key === "rotation" ? -180 : -60,
                      key === "rotation" ? 180 : 60,
                    ),
                  })
                }
              />
              <small>°</small>
            </span>
            <input
              aria-label={key === "rotation" ? "旋转滑块" : "倾斜滑块"}
              type="range"
              min={key === "rotation" ? -180 : -60}
              max={key === "rotation" ? 180 : 60}
              value={settings[key]}
              onChange={(e) => patch({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
        <label className="ma-simple-control">
          景别
          <select
            aria-label="景别"
            value={settings.framing || "original"}
            onChange={(e) =>
              patch({ framing: e.target.value as AngleSettings["framing"] })
            }
          >
            <option value="close">近景</option>
            <option value="medium">中景</option>
            <option value="wide">远景</option>
            <option value="original">原景别 / 自定义缩放</option>
          </select>
        </label>
        {settings.framing === "original" && (
          <label className="ma-simple-control">
            缩放 {settings.zoom}%
            <input
              aria-label="缩放"
              type="range"
              min={50}
              max={200}
              value={settings.zoom}
              onChange={(e) => patch({ zoom: Number(e.target.value) })}
            />
          </label>
        )}
        <label className="ma-pose-lock">
          <input
            type="checkbox"
            checked={settings.lockPose !== false}
            onChange={(e) => patch({ lockPose: e.target.checked })}
          />
          <span>
            <b>锁定人物当前动作</b>
            <small>只改变视角投影，不重新摆姿势。</small>
          </span>
        </label>
        <section className="ma-back-reference">
          <b>背面参考图（可选）</b>
          <small>接近背面视角时，用同一产品的背面图补充结构。</small>
          {settings.backReference && (
            <div>
              <img src={settings.backReference.url} alt="产品背面参考" />
              <span>{settings.backReference.name}</span>
              <button onClick={() => patch({ backReference: undefined })}>
                移除
              </button>
            </div>
          )}
          <label className="ma-upload-button">
            ＋ {settings.backReference ? "更换" : "上传"}产品背面图
            <input
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={loading}
              onChange={(e) => {
                void upload(e.target.files?.[0], true);
                e.target.value = "";
              }}
            />
          </label>
        </section>
        {extreme && (
          <p className="ma-extreme">
            大角度会涉及原图不可见区域，建议补充背面参考，并核对生成后的结构。
          </p>
        )}
        <button
          className="ma-reset"
          onClick={() =>
            setSettings({
              ...defaultAngle,
              mode: settings.mode,
              backReference: settings.backReference,
            })
          }
        >
          <RotateCcw size={13} />
          重置角度
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="ma-footer">
        <button
          className="ma-cancel"
          disabled={loading}
          onClick={() => onApply(settings, source)}
        >
          仅保存参数
        </button>
        <button
          className="ma-apply"
          disabled={loading}
          onClick={() => onApply(settings, source, true)}
        >
          {loading ? "读取图片中…" : "应用并生成 →"}
        </button>
        <small>使用当前项目的图片模型，原始图片保留。</small>
      </footer>
    </dialog>
  );
}
