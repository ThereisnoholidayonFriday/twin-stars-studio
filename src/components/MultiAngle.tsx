import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import {
  ArrowRight,
  Box,
  Camera,
  Check,
  Grip,
  Info,
  MoveHorizontal,
  Rotate3d,
  RotateCcw,
  X,
  ZoomIn,
} from "lucide-react";
import type { AngleSettings, Asset } from "../types";
import "./MultiAngle.css";

type MultiAngleProps = {
  asset: Asset;
  initialSettings?: AngleSettings;
  onApply: (settings: AngleSettings) => void;
  onClose: () => void;
};

const defaults: AngleSettings = {
  mode: "subject",
  rotation: 45,
  tilt: -30,
  zoom: 100,
};
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(value)));
const signed = (value: number) => `${value > 0 ? "+" : ""}${value}°`;

export default function MultiAngle({
  asset,
  initialSettings,
  onApply,
  onClose,
}: MultiAngleProps) {
  const [settings, setSettings] = useState<AngleSettings>({
    ...defaults,
    ...initialSettings,
  });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    x: number;
    y: number;
    rotation: number;
    tilt: number;
  } | null>(null);
  const closeRef = useRef(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  closeRef.current = onClose;
  useEffect(() => {
    setSettings({ ...defaults, ...initialSettings });
  }, [
    asset.id,
    initialSettings?.mode,
    initialSettings?.rotation,
    initialSettings?.tilt,
    initialSettings?.zoom,
  ]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab") return;
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input,[tabindex="0"]',
      );
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("keydown", keydown);
      previous?.focus();
    };
  }, []);

  function setParameter(key: "rotation" | "tilt" | "zoom", value: number) {
    const range =
      key === "rotation" ? [-180, 180] : key === "tilt" ? [-60, 60] : [50, 200];
    setSettings((current) => ({
      ...current,
      [key]: clamp(value, range[0], range[1]),
    }));
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      rotation: settings.rotation,
      tilt: settings.tilt,
    };
    setDragging(true);
  }

  function updateDrag(event: PointerEvent<HTMLDivElement>) {
    const start = dragRef.current;
    if (!start) return;
    setSettings((current) => ({
      ...current,
      rotation: clamp(
        start.rotation + (event.clientX - start.x) * 0.65,
        -180,
        180,
      ),
      tilt: clamp(start.tilt - (event.clientY - start.y) * 0.4, -60, 60),
    }));
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  const radians = (settings.rotation * Math.PI) / 180;
  const tiltRadians = (settings.tilt * Math.PI) / 180;
  const cameraX = 220 + Math.sin(radians) * 155;
  const cameraY = 226 + Math.cos(radians) * 49 - Math.sin(tiltRadians) * 80;
  const radius = 32 - (settings.zoom - 50) * 0.065;
  const subjectTransform = `translate(-50%, -50%) rotateX(${-settings.tilt}deg) rotateY(${settings.rotation}deg) scale(${settings.zoom / 100})`;

  return (
    <div
      className="ma-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="ma-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ma-title"
        tabIndex={-1}
      >
        <header className="ma-header">
          <div className="ma-title-icon">
            <Rotate3d size={21} strokeWidth={1.6} />
          </div>
          <div>
            <h2 id="ma-title">多角度</h2>
            <p>从新的视角，继续创作</p>
          </div>
          <button
            className="ma-icon-button"
            onClick={onClose}
            aria-label="关闭多角度面板"
          >
            <X size={20} />
          </button>
        </header>
        <div className="ma-body">
          <section className="ma-visual-column" aria-label="视角预览">
            <div className="ma-preview-heading">
              <span>ANGLE PREVIEW</span>
              <span>
                <i />
                参数示意
              </span>
            </div>
            <div
              className={`ma-stage ${settings.mode === "camera" ? "ma-camera-mode" : "ma-subject-mode"} ${dragging ? "is-dragging" : ""}`}
              onPointerDown={beginDrag}
              onPointerMove={updateDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onLostPointerCapture={() => {
                dragRef.current = null;
                setDragging(false);
              }}
              role="slider"
              tabIndex={0}
              aria-label="拖动调整视角，也可用方向键调整"
              aria-valuemin={-180}
              aria-valuemax={180}
              aria-valuenow={settings.rotation}
              aria-valuetext={`旋转 ${settings.rotation} 度，倾斜 ${settings.tilt} 度，缩放 ${settings.zoom}%`}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  setParameter(
                    "rotation",
                    settings.rotation + (event.key === "ArrowRight" ? 5 : -5),
                  );
                }
                if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                  event.preventDefault();
                  setParameter(
                    "tilt",
                    settings.tilt + (event.key === "ArrowUp" ? 5 : -5),
                  );
                }
              }}
            >
              <div className="ma-stage-grid" />
              <div className="ma-stage-axis axis-x">
                <span>X</span>
              </div>
              <div className="ma-stage-axis axis-y">
                <span>Y</span>
              </div>
              {settings.mode === "subject" ? (
                <>
                  <div
                    className="ma-subject-shadow"
                    style={{
                      transform: `translateX(-50%) scale(${Math.min(settings.zoom / 100, 1.5)})`,
                    }}
                  />
                  <div
                    className="ma-orientation-cube"
                    style={{ transform: subjectTransform }}
                  >
                    <div className="ma-cube-back" />
                    <div className="ma-cube-top" />
                    <div className="ma-cube-side" />
                    <div className="ma-subject-card">
                      <img
                        src={asset.url}
                        alt="原始图片的平面视角示意"
                        draggable={false}
                      />
                      <div className="ma-card-corner top-left" />
                      <div className="ma-card-corner top-right" />
                      <div className="ma-card-corner bottom-left" />
                      <div className="ma-card-corner bottom-right" />
                    </div>
                  </div>
                  <span className="ma-front-label">原始参考 · 平面示意</span>
                </>
              ) : (
                <>
                  <svg
                    className="ma-camera-orbit"
                    viewBox="0 0 440 350"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="ma-orbit-line">
                        <stop stopColor="#72767d" stopOpacity=".2" />
                        <stop
                          offset=".5"
                          stopColor="#d7d9df"
                          stopOpacity=".65"
                        />
                        <stop offset="1" stopColor="#72767d" stopOpacity=".2" />
                      </linearGradient>
                    </defs>
                    <ellipse
                      cx="220"
                      cy="226"
                      rx="156"
                      ry="49"
                      fill="none"
                      stroke="url(#ma-orbit-line)"
                      strokeWidth="1"
                    />
                    <ellipse
                      cx="220"
                      cy="226"
                      rx="110"
                      ry="34"
                      fill="none"
                      stroke="#8a8d96"
                      strokeOpacity=".2"
                      strokeDasharray="3 5"
                    />
                    <path
                      d="M 220 80 Q 290 170 220 275 Q 150 170 220 80"
                      fill="none"
                      stroke="#9b9ea6"
                      strokeOpacity=".22"
                      strokeDasharray="3 5"
                    />
                    <line
                      x1={cameraX}
                      y1={cameraY}
                      x2={220 - radius}
                      y2="150"
                      stroke="#d4d7df"
                      strokeOpacity=".42"
                      strokeWidth=".8"
                    />
                    <line
                      x1={cameraX}
                      y1={cameraY}
                      x2={220 + radius}
                      y2="150"
                      stroke="#d4d7df"
                      strokeOpacity=".42"
                      strokeWidth=".8"
                    />
                    <polygon
                      points={`${cameraX},${cameraY} ${220 - radius},150 ${220 + radius},150`}
                      fill="#c5c8d1"
                      fillOpacity=".035"
                    />
                    <circle cx="220" cy="226" r="3" fill="#b5b9c2" />
                    <line
                      x1="220"
                      y1="150"
                      x2="220"
                      y2="226"
                      stroke="#a2a6b1"
                      strokeOpacity=".25"
                      strokeDasharray="3 4"
                    />
                    <g transform={`translate(${cameraX}, ${cameraY})`}>
                      <circle
                        r="19"
                        fill="#303238"
                        stroke="#969aa4"
                        strokeWidth="1"
                      />
                      <rect
                        x="-9"
                        y="-5"
                        width="14"
                        height="10"
                        rx="2"
                        fill="none"
                        stroke="#e2e4e9"
                        strokeWidth="1.3"
                      />
                      <path
                        d="M 5 -2 L 10 -5 L 10 5 L 5 2 Z"
                        fill="none"
                        stroke="#e2e4e9"
                        strokeWidth="1.3"
                      />
                    </g>
                  </svg>
                  <div
                    className="ma-camera-subject"
                    style={{
                      transform: `translate(-50%, -50%) scale(${0.8 + settings.zoom / 500}) rotateX(${-settings.tilt * 0.2}deg)`,
                    }}
                  >
                    <img
                      src={asset.url}
                      alt="摄像机轨道中心的原始参考"
                      draggable={false}
                    />
                    <span>SUBJECT</span>
                  </div>
                  <span className="ma-front-label">
                    相机轨道 · 拖动调整机位
                  </span>
                </>
              )}
              <div className="ma-coordinate-label">
                <span>
                  {settings.mode === "subject" ? "SUBJECT" : "CAMERA"}
                </span>
                <strong>
                  {signed(settings.rotation)} <i>/</i> {signed(settings.tilt)}
                </strong>
              </div>
            </div>
            <div className="ma-preview-footer">
              <Grip size={14} />
              <span>拖动调整旋转与倾斜</span>
              <span>{settings.zoom}%</span>
            </div>
            <div className="ma-source">
              <img src={asset.url} alt={asset.name} />
              <div>
                <strong>{asset.name}</strong>
                <span>
                  原始参考 · v{asset.version} · {asset.width} × {asset.height}
                </span>
              </div>
              <Check size={15} />
            </div>
          </section>
          <section className="ma-controls" aria-label="多角度参数">
            <div className="ma-tabs" role="tablist" aria-label="控制对象">
              <button
                role="tab"
                aria-selected={settings.mode === "subject"}
                className={settings.mode === "subject" ? "active" : ""}
                onClick={() =>
                  setSettings((current) => ({ ...current, mode: "subject" }))
                }
              >
                <Box size={15} />
                主体
              </button>
              <button
                role="tab"
                aria-selected={settings.mode === "camera"}
                className={settings.mode === "camera" ? "active" : ""}
                onClick={() =>
                  setSettings((current) => ({ ...current, mode: "camera" }))
                }
              >
                <Camera size={15} />
                摄像头
              </button>
            </div>
            <div className="ma-control-intro">
              <h3>
                {settings.mode === "subject"
                  ? "旋转主体，探索另一面"
                  : "移动机位，重新组织画面"}
              </h3>
              <p>
                {settings.mode === "subject"
                  ? "设定主体的朝向、倾角与画面占比。"
                  : "围绕主体设定相机位置与取景距离。"}
              </p>
            </div>
            {[
              {
                key: "rotation" as const,
                label: "旋转",
                unit: "°",
                min: -180,
                max: 180,
                icon: <Rotate3d size={16} />,
                start: "−180°",
                middle: "0°",
                end: "+180°",
              },
              {
                key: "tilt" as const,
                label: "倾斜",
                unit: "°",
                min: -60,
                max: 60,
                icon: <MoveHorizontal size={16} className="ma-tilt-icon" />,
                start: "−60°",
                middle: "0°",
                end: "+60°",
              },
              {
                key: "zoom" as const,
                label: "缩放",
                unit: "%",
                min: 50,
                max: 200,
                icon: <ZoomIn size={16} />,
                start: "50%",
                middle: "125%",
                end: "200%",
              },
            ].map((control) => (
              <div className="ma-control" key={control.key}>
                <div className="ma-control-label">
                  <label htmlFor={`ma-${control.key}`}>
                    {control.icon}
                    {control.label}
                  </label>
                  <div className="ma-value-input">
                    <input
                      type="number"
                      aria-label={`${control.label}数值`}
                      value={settings[control.key]}
                      min={control.min}
                      max={control.max}
                      onChange={(event) =>
                        setParameter(control.key, Number(event.target.value))
                      }
                    />
                    <span>{control.unit}</span>
                  </div>
                </div>
                <input
                  id={`ma-${control.key}`}
                  className="ma-range"
                  type="range"
                  min={control.min}
                  max={control.max}
                  step="1"
                  value={settings[control.key]}
                  onChange={(event) =>
                    setParameter(control.key, Number(event.target.value))
                  }
                  style={
                    {
                      "--range-fill": `${((settings[control.key] - control.min) / (control.max - control.min)) * 100}%`,
                    } as CSSProperties
                  }
                />
                <div className="ma-scale">
                  <span>{control.start}</span>
                  <span>{control.middle}</span>
                  <span>{control.end}</span>
                </div>
              </div>
            ))}
            <button
              className="ma-reset"
              onClick={() => setSettings({ ...defaults, mode: settings.mode })}
            >
              <RotateCcw size={14} />
              重置当前参数
            </button>
            <div className="ma-note">
              <Info size={15} />
              <p>
                <strong>视角参数预览 · 非真实新视角</strong>
                <span>
                  预览仅变换原始平面参考。创建节点会保留原图和参数，尚未调用模型，也不会推断不可见结构。
                </span>
              </p>
            </div>
          </section>
        </div>
        <footer className="ma-footer">
          <span>原始图片保持不变</span>
          <div>
            <button className="ma-cancel" onClick={onClose}>
              取消
            </button>
            <button
              className="ma-apply"
              onClick={() => onApply({ ...settings })}
            >
              创建多角度节点
              <ArrowRight size={15} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
