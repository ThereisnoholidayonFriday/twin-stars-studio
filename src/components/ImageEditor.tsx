import { editorDimension, editorFitScale, transformedSize, pixelBounds } from '../editorGeometry';
import { useEffect, useRef, useState } from "react";
import { uniqueImageDownloadName } from "../imageDownloads";
import { encodePhotoshop } from '../photoshopExport';
import {
  Stage,
  Layer,
  Image as KonvaImage,
  Text,
  Transformer,
  Line,
  Rect,
} from "react-konva";
import type Konva from "konva";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  Check,
  ChevronDown,
  Crop,
  Eye,
  EyeOff,
  ImagePlus,
  Layers2,
  Minus,
  MousePointer2,
  Paintbrush,
  Plus,
  Redo2,
  Save,
  Trash2,
  Type,
  Undo2,
  X,
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Sparkles,
  Scissors,
  Eraser,
  SlidersHorizontal,
  Box,
  LoaderCircle,
} from "lucide-react";
import type { AngleSettings, Asset, EditorLayer, EditorProps } from "../types";
import type { PixelData } from "ag-psd";
import { requestCanvasModel, selectCanvasModel } from "../canvasModel";
import { supportsModelTask } from '../modelCapabilities';
import { angleBackReference } from "../multiAngle";
import { loadPixels, pixelCanvas } from "../canvasPixels";
import { runLocalImageOperation } from "../localImageOperations";
import {
  buildEditorPhotoshopDocument,
  assertEditorExportBudget,
  createBlankEditorLayer,
  downloadEditorBlob,
  editorActionLabels,
  editorActionRequest,
  type EditorAction,
} from "../imageEditorTools";
import MultiAngle from "./MultiAngle";
import "./ImageEditor.css";

const uid = () => crypto.randomUUID();
function useLoadedImage(src?: string) {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    if (!src) return;
    let active = true;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (active) setImage(img);
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src]);
  return image;
}
type ShapeProps = {
  layer: EditorLayer;
  editable: boolean;
  selected: boolean;
  onSelect: () => void;
  onStart: () => void;
  onUpdate: (patch: Partial<EditorLayer>) => void;
};
function ImageShape({
  layer,
  editable,
  onSelect,
  onStart,
  onUpdate,
}: ShapeProps) {
  const image = useLoadedImage(layer.src);
  return (
    <KonvaImage
      id={layer.id}
      image={image}
      x={layer.x}
      y={layer.y}
      width={layer.width}
      height={layer.height}
      rotation={layer.rotation || 0}
      visible={layer.visible}
      draggable={editable}
      onClick={onSelect}
      onTap={onSelect}
      onDragStart={onStart}
      onDragEnd={(e) => onUpdate({ x: e.target.x(), y: e.target.y() })}
      onTransformEnd={(e) => {
        const node = e.target;
        onUpdate({
          x: node.x(),
          y: node.y(),
          width: transformedSize(layer.width || 1, node.scaleX(), 8),
          height: transformedSize(layer.height || 1, node.scaleY(), 8),
          rotation: node.rotation(),
        });
        node.scaleX(1);
        node.scaleY(1);
      }}
    />
  );
}
type EditSnapshot = { layers: EditorLayer[]; width: number; height: number };

export default function ImageEditor({
  asset,
  destination = "project",
  models = [],
  preferredModelId,
  initialPrompt = '',
  onSave,
  onClose,
  onNotify,
}: EditorProps) {
  const [layers, setLayers] = useState<EditorLayer[]>(() =>
    asset.layers?.length
      ? structuredClone(asset.layers)
      : [
          {
            id: uid(),
            type: "image",
            name: "原始图片",
            x: 0,
            y: 0,
            width: asset.width,
            height: asset.height,
            src: asset.url,
            visible: true,
          },
        ],
  );
  const [artSize, setArtSize] = useState({
    width: editorDimension(asset.width),
    height: editorDimension(asset.height),
  });
  const [tool, setTool] = useState<"select" | "text" | "mask" | "crop">(
    "select",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [brushSize, setBrushSize] = useState(
    Math.max(10, Math.round(asset.width / 28)),
  );
  const [containerSize, setContainerSize] = useState({
    width: 720,
    height: 600,
  });
  const [zoomFactor, setZoomFactor] = useState(1);
  const [undoStack, setUndoStack] = useState<EditSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditSnapshot[]>([]);
  const [cropRatio, setCropRatio] = useState("1:1");
  const [saving, setSaving] = useState(false);
  const [action, setAction] = useState<EditorAction | null>(initialPrompt ? 'quick' : null);
  const [editPrompt, setEditPrompt] = useState(initialPrompt);
  const [oldText, setOldText] = useState("");
  const [newText, setNewText] = useState("");
  const [color, setColor] = useState({
    brightness: 100,
    contrast: 100,
    saturation: 100,
  });
  const [semantic, setSemantic] = useState(false);
  const [extractText, setExtractText] = useState(false);
  const [repairOcclusion, setRepairOcclusion] = useState(false);
  const [modelId, setModelId] = useState(preferredModelId || "");
  const [job, setJob] = useState("");
  const [jobError, setJobError] = useState("");
  const [exportFormat, setExportFormat] = useState<"png" | "psd" | "psb">(
    "png",
  );
  const [angleAsset, setAngleAsset] = useState<Asset | null>(null);
  const [closePrompt, setClosePrompt] = useState(false);
  const jobRef = useRef<AbortController | null>(null);
  const liveRef = useRef(true);
  const saveGuardRef = useRef(false);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const artContainer = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const drawingRef = useRef<string | null>(null);
  const layersRef = useRef(layers);
  layersRef.current = layers;
  useEffect(() => {
    liveRef.current = true;
    return () => {
      liveRef.current = false;
      jobRef.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (closePrompt)
      document
        .querySelector<HTMLButtonElement>(".editor-close-confirm button")
        ?.focus();
  }, [closePrompt]);
  const selected = layers.find((l) => l.id === selectedId);
  const scale = editorFitScale(artSize.width, artSize.height, containerSize.width, containerSize.height, zoomFactor);
  const stageWidth = artSize.width * scale;
  const stageHeight = artSize.height * scale;
  const ratio =
    cropRatio === "4:5"
      ? 0.8
      : cropRatio === "16:9"
        ? 16 / 9
        : cropRatio === "3:2"
          ? 1.5
          : 1;
  const cropWidth = Math.min(artSize.width, artSize.height * ratio);
  const cropHeight = cropWidth / ratio;
  const crop = {
    x: (artSize.width - cropWidth) / 2,
    y: (artSize.height - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
  };
  useEffect(() => {
    const el = artContainer.current;
    if (!el) return;
    let frame = 0;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      cancelAnimationFrame(frame);
      if (rect.width > 0 && rect.height > 0) frame = requestAnimationFrame(() => {
        frame = 0;
        setContainerSize(previous => previous.width === rect.width && previous.height === rect.height ? previous : { width: rect.width, height: rect.height });
      });
    });
    observer.observe(el);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    const stage = stageRef.current;
    const transformer = transformerRef.current;
    if (!stage || !transformer) return;
    const shape = selectedId ? stage.findOne(`#${selectedId}`) : null;
    transformer.nodes(
      shape &&
        tool === "select" &&
        selected?.type !== "mask" &&
        selected?.visible
        ? [shape]
        : [],
    );
    transformer.getLayer()?.batchDraw();
  }, [selectedId, tool, layers, selected?.type, selected?.visible]);
  const record = () => {
    setUndoStack((s) => [
      ...s.slice(-39),
      { layers: structuredClone(layersRef.current), ...artSize },
    ]);
    setRedoStack([]);
  };
  const updateLayer = (id: string, patch: Partial<EditorLayer>) =>
    setLayers((s) => s.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const undo = () => {
    const snapshot = undoStack.at(-1);
    if (!snapshot) return;
    setRedoStack((s) => [...s, { layers, ...artSize }]);
    setLayers(snapshot.layers);
    setArtSize({ width: snapshot.width, height: snapshot.height });
    setUndoStack((s) => s.slice(0, -1));
  };
  const redo = () => {
    const snapshot = redoStack.at(-1);
    if (!snapshot) return;
    setUndoStack((s) => [...s, { layers, ...artSize }]);
    setLayers(snapshot.layers);
    setArtSize({ width: snapshot.width, height: snapshot.height });
    setRedoStack((s) => s.slice(0, -1));
  };
  const deleteLayer = () => {
    if (jobRef.current) return;
    if (!selected) return;
    record();
    setLayers((s) => s.filter((l) => l.id !== selectedId));
    setSelectedId(null);
  };
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (closePrompt) {
        if (
          (e.ctrlKey || e.metaKey) &&
          ["s", "z"].includes(e.key.toLowerCase())
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          setClosePrompt(false);
        }
        return;
      }
      if (angleAsset) return;
      if (jobRef.current) {
        if (
          (e.ctrlKey || e.metaKey) &&
          ["s", "z"].includes(e.key.toLowerCase())
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      const saveShortcut =
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "s" || e.code === "KeyS");
      if (saveShortcut) {
        // Handle editor save before the Studio window listener can save old state.
        e.stopImmediatePropagation();
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        if (!e.repeat) save();
        return;
      }
      if (e.isComposing || e.keyCode === 229) return;
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteLayer();
      } else if (
        selected &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      ) {
        e.preventDefault();
        record();
        const step = e.shiftKey ? 10 : 1;
        updateLayer(selected.id, {
          x:
            selected.x +
            (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0),
          y:
            selected.y +
            (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0),
        });
      } else if (e.key === "Escape") {
        setTool("select");
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  });
  const addText = () => {
    record();
    const id = uid();
    const fontSize = Math.max(24, Math.round(artSize.width / 16));
    setLayers((s) => [
      ...s,
      {
        id,
        type: "text",
        name: "新文字",
        text: "让灵感，成为作品。",
        x: artSize.width * 0.1,
        y: artSize.height * 0.1,
        width: artSize.width * 0.8,
        fontSize,
        fill: "#24272b",
        visible: true,
      },
    ]);
    setSelectedId(id);
    setTool("select");
    setAction(null);
  };
  const addBlank = () => {
    record();
    const layer = createBlankEditorLayer(artSize.width, artSize.height);
    setLayers((current) => [...current, layer]);
    setSelectedId(layer.id);
    setTool("select");
    setAction(null);
  };
  const addImage = async (file?: File) => {
    if (!file || jobRef.current) return;
    if (!file.type.startsWith("image/")) {
      onNotify("请选择图片文件。");
      return;
    }
    try {
      const src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const size = await new Promise<{ width: number; height: number }>(
        (resolve, reject) => {
          const image = new window.Image();
          image.onload = () =>
            resolve({ width: image.naturalWidth, height: image.naturalHeight });
          image.onerror = reject;
          image.src = src;
        },
      );
      if (!liveRef.current || jobRef.current) return;
      record();
      const fit = Math.min(
        (artSize.width * 0.65) / size.width,
        (artSize.height * 0.65) / size.height,
        1,
      );
      const id = uid();
      setLayers((s) => [
        ...s,
        {
          id,
          type: "image",
          name: file.name,
          x: (artSize.width - size.width * fit) / 2,
          y: (artSize.height - size.height * fit) / 2,
          width: size.width * fit,
          height: size.height * fit,
          src,
          visible: true,
        },
      ]);
      setSelectedId(id);
      setTool("select");
    } catch {
      onNotify("图片读取失败，请尝试 PNG 或 JPG。");
    }
  };
  const moveOrder = (direction: 1 | -1) => {
    const index = layers.findIndex((l) => l.id === selectedId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= layers.length) return;
    record();
    const result = [...layers];
    [result[index], result[next]] = [result[next], result[index]];
    setLayers(result);
  };
  const align = (alignment: "left" | "center" | "right") => {
    if (!selected) return;
    record();
    const width = selected.width || 0;
    updateLayer(selected.id, {
      x:
        alignment === "left"
          ? 0
          : alignment === "center"
            ? (artSize.width - width) / 2
            : artSize.width - width,
    });
  };
  const applyCrop = () => {
    record();
    setLayers((s) =>
      s.map((l) => ({ ...l, x: l.x - crop.x, y: l.y - crop.y })),
    );
    setArtSize({
      width: Math.round(crop.width),
      height: Math.round(crop.height),
    });
    setTool("select");
    setSelectedId(null);
    onNotify("已裁切画布，原图和图层仍保留；可撤销恢复。");
  };
  const startDraw = (
    event: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => {
    if (jobRef.current) return;
    if (tool !== "mask") {
      if (event.target === event.target.getStage()) setSelectedId(null);
      return;
    }
    const pos = stageRef.current?.getPointerPosition();
    if (!pos) return;
    record();
    const id = uid();
    drawingRef.current = id;
    setSelectedId(null);
    setLayers((s) => [
      ...s,
      {
        id,
        type: "mask",
        name: `修复遮罩 ${s.filter((l) => l.type === "mask").length + 1}`,
        x: 0,
        y: 0,
        points: [pos.x / scale, pos.y / scale],
        strokeWidth: brushSize,
        fill: "#7799ea",
        visible: true,
      },
    ]);
  };
  const draw = () => {
    if (!drawingRef.current) return;
    const pos = stageRef.current?.getPointerPosition();
    if (!pos) return;
    setLayers((s) =>
      s.map((l) =>
        l.id === drawingRef.current
          ? {
              ...l,
              points: [...(l.points || []), pos.x / scale, pos.y / scale],
            }
          : l,
      ),
    );
  };
  const endDraw = () => {
    drawingRef.current = null;
  };
  const getPNG = () => {
    const stage = stageRef.current;
    if (!stage) throw new Error("画布未准备好");
    const transformer = transformerRef.current;
    if (
      stage
        .find("Image")
        .some((node) => node.visible() && !(node as Konva.Image).image())
    )
      throw new Error("图片尚未加载完成");
    const hidden = stage.find(".editor-mask,.editor-crop");
    const previous = hidden.map((n) => n.visible());
    hidden.forEach((n) => n.hide());
    transformer?.hide();
    stage.draw();
    try {
      return stage.toDataURL({ pixelRatio: 1 / scale, mimeType: "image/png" });
    } finally {
      hidden.forEach((n, i) => n.visible(previous[i]));
      transformer?.show();
      stage.draw();
    }
  };
  const currentAsset = (): Asset => ({ ...asset, url: getPNG(), ...artSize });
  const openAction = (next: EditorAction) => {
    if (next === "text" && selected?.type === "text") {
      setAction(null);
      setTool("select");
      return;
    }
    setAction(next);
    setJobError("");
    setTool(next === "erase" ? "mask" : "select");
    if (next === "erase") setSelectedId(null);
  };
  const maskPNG = () => {
    const masks = layers.filter(
      (layer) => layer.type === "mask" && layer.visible && layer.points?.length,
    );
    if (!masks.length) throw new Error("请先涂抹需要消除的区域。");
    const { canvas, context } = pixelCanvas(artSize.width, artSize.height);
    context.fillStyle = "#000";
    context.fillRect(0, 0, artSize.width, artSize.height);
    context.strokeStyle = "#fff";
    context.fillStyle = "#fff";
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const layer of masks) {
      const points = layer.points!;
      context.lineWidth = layer.strokeWidth || brushSize;
      context.beginPath();
      context.arc(
        points[0] + layer.x,
        points[1] + layer.y,
        context.lineWidth / 2,
        0,
        Math.PI * 2,
      );
      context.fill();
      context.beginPath();
      context.moveTo(points[0] + layer.x, points[1] + layer.y);
      for (let i = 2; i < points.length; i += 2)
        context.lineTo(points[i] + layer.x, points[i + 1] + layer.y);
      context.stroke();
    }
    return canvas.toDataURL("image/png");
  };
  const replaceComposition = (
    next: EditorLayer[],
    width = artSize.width,
    height = artSize.height,
  ) => {
    record();
    // Keep the source editable and undoable, but don't show it behind a transparent cutout.
    setLayers((current) => [
      ...current.map((layer) => ({ ...layer, visible: false })),
      ...next,
    ]);
    setArtSize({ width, height });
    setSelectedId(next.find((layer) => layer.visible)?.id || null);
    setTool("select");
    setAction(null);
  };
  const runAction = async (
    requested: EditorAction | "angle",
    angle?: AngleSettings,
    sourceOverride?: Asset,
  ) => {
    if (jobRef.current) return;
    const controller = new AbortController();
    jobRef.current = controller;
    const label =
      requested === "angle" ? "多角度" : editorActionLabels[requested];
    setJob(`${label}处理中`);
    setJobError("");
    try {
      const source = sourceOverride || currentAsset();
      if (requested === "color") {
        const [output] = await runLocalImageOperation({
          operation: "color-adjust",
          source,
          params: color,
        });
        controller.signal.throwIfAborted();
        replaceComposition(
          [
            {
              id: uid(),
              type: "image",
              name: "调色结果",
              src: output.url,
              x: 0,
              y: 0,
              width: output.width,
              height: output.height,
              visible: true,
            },
          ],
          output.width,
          output.height,
        );
      } else {
        const request =
          requested === "angle"
            ? {
                operation: "angle" as const,
                prompt: "按指定主体或摄像机参数生成新视角。",
                params: { ...angle },
              }
            : editorActionRequest(requested, {
                prompt: editPrompt,
                oldText,
                newText,
                semantic,
                extractText,
                repairOcclusion,
              });
        const model = modelId
          ? models.find((candidate) => candidate.id === modelId)
          : selectCanvasModel(models, request.operation, request.params);
        if (!model)
          throw new Error("请先在 API 设置中配置支持图片编辑的图像模型。");
        const planner = models.find(
          (candidate) =>
            candidate.status !== "demo" &&
            supportsModelTask(candidate, 'vision') &&
            candidate.baseUrl &&
            candidate.modelId,
        );
        const mask =
          requested === "erase"
            ? [{ url: maskPNG(), name: "消除选区", role: "mask" }]
            : [];
        const result = await requestCanvasModel(
          {
            ...request,
            model,
            plannerModel: planner,
            references: [
              { url: source.url, name: source.name, role: "source" },
              ...mask,
              ...angleBackReference(angle),
            ],
            size: { width: source.width, height: source.height },
          },
          controller.signal,
        );
        controller.signal.throwIfAborted();
        if (!result.ok) throw new Error(result.error || "未返回有效结果。");
        if (result.layers?.length)
          replaceComposition(result.layers, source.width, source.height);
        else {
          if (result.images.length !== 1)
            throw new Error("模型未返回一张有效图片。");
          const output = await loadPixels(result.images[0]);
          controller.signal.throwIfAborted();
          replaceComposition(
            [
              {
                id: uid(),
                type: "image",
                name: `${label}结果`,
                src: result.images[0],
                x: 0,
                y: 0,
                width: output.width,
                height: output.height,
                visible: true,
              },
            ],
            output.width,
            output.height,
          );
        }
      }
      if (liveRef.current)
        onNotify(`${label}完成，原图层已保留，可撤销或显示。`);
    } catch (error) {
      if (liveRef.current)
        setJobError(
          controller.signal.aborted
            ? "已取消处理，原图层保留。"
            : (error as Error).message,
        );
    } finally {
      jobRef.current = null;
      if (liveRef.current) setJob("");
    }
  };
  const exportPhotoshop = async (format: "psd" | "psb") => {
    if (jobRef.current) return;
    const controller = new AbortController();
    jobRef.current = controller;
    setJob(`正在导出 ${format.toUpperCase()}`);
    setJobError("");
    try {
      const stage = stageRef.current!;
      if (!stage) throw new Error("画布未准备好。");
      controller.signal.throwIfAborted();
      const pixels = new Map<string, PixelData>();
      const bounds = new Map(layers.filter(layer => layer.type !== "blank").map(layer => {
        const node = stage.findOne(`#${layer.id}`);
        if (!node) throw new Error(`图层「${layer.name}」尚未载入`);
        return [layer.id, pixelBounds(node.getClientRect({ relativeTo: stage }))];
      }));
      assertEditorExportBudget(artSize.width, artSize.height, layers, bounds);
      const saved = stage
        .find("Image,Text,Line,Rect,Transformer")
        .map((node) => ({ node, visible: node.visible() }));
      const capture = () => {
        const canvas = stage.toCanvas({ pixelRatio: 1 / scale });
        const context = canvas.getContext("2d");
        if (!context) throw new Error("无法读取图层像素。");
        return context.getImageData(0, 0, canvas.width, canvas.height);
      };
      let composite: PixelData;
      try {
        for (const { node } of saved)
          if (
            node.hasName("editor-mask") ||
            node.hasName("editor-crop") ||
            node.getClassName() === "Transformer"
          )
            node.hide();
        stage.draw();
        composite = capture();
        saved.forEach(({ node }) => node.hide());
        for (const layer of layers) {
          controller.signal.throwIfAborted();
          if (layer.type === "blank") continue;
          saved.forEach(({ node }) => node.hide());
          const node = stage.findOne(`#${layer.id}`);
          if (
            !node ||
            (node.getClassName() === "Image" && !(node as Konva.Image).image())
          )
            throw new Error(`图层「${layer.name}」尚未载入。`);
          node.show();
          stage.draw();
          const box = bounds.get(layer.id)!;
          const canvas = node.toCanvas({ x: box.left * scale, y: box.top * scale, width: box.width * scale, height: box.height * scale, pixelRatio: 1 / scale });
          const context = canvas.getContext("2d");
          if (!context) throw new Error("无法读取图层像素");
          pixels.set(layer.id, context.getImageData(0, 0, canvas.width, canvas.height));
          canvas.width = 0; canvas.height = 0;
          node.hide();
          saved.forEach(({ node, visible }) => node.visible(visible));
          stage.draw();
          setJob(`正在提取图层 ${pixels.size}/${layers.filter(item => item.type !== 'blank').length}`);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      } finally {
        saved.forEach(({ node, visible }) => node.visible(visible));
        stage.draw();
      }
      const exportLayers = layers.map((layer) =>
        layer.type === "text"
          ? {
              ...layer,
              height: stage.findOne(`#${layer.id}`)?.height() || layer.height,
            }
          : layer,
      );
      const document = buildEditorPhotoshopDocument(
        exportLayers,
        pixels,
        composite!,
        bounds,
      );
      controller.signal.throwIfAborted();
      setJob(`正在后台编码 ${format.toUpperCase()}，可随时取消`);
      const buffer = await encodePhotoshop(document, format === 'psb', controller.signal);
      controller.signal.throwIfAborted();
      downloadEditorBlob(
        new Blob([buffer], { type: "image/vnd.adobe.photoshop" }),
        `${uniqueImageDownloadName(`${asset.name.replace(/\.[^.]+$/, "")}-图层`)}.${format}`,
      );
      onNotify(
        `${format.toUpperCase()} 已导出，保留独立图层、隐藏原图及可编辑文字。`,
      );
    } catch (error) {
      if (liveRef.current)
        setJobError(controller.signal.aborted ? '已取消源文件导出，项目未改变。' : (error as Error).message || "源文件导出失败。");
    } finally {
      jobRef.current = null;
      if (liveRef.current) setJob("");
    }
  };
  const download = () => {
    if (exportFormat !== "png") {
      void exportPhotoshop(exportFormat);
      return;
    }
    try {
      const url = getPNG();
      const a = document.createElement("a");
      a.href = url;
      a.download = `${uniqueImageDownloadName(`${asset.name.replace(/\.[^.]+$/, "")}-编辑`)}.png`;
      a.click();
      onNotify("PNG 已导出，遮罩单独保存在图层中。");
    } catch {
      onNotify("导出失败，图片尚未载入或存在跨域资源。请稍后重试。");
    }
  };
  const save = () => {
    // A ref closes the gap before React commits the disabled state or unmounts.
    if (saveGuardRef.current || jobRef.current) return;
    saveGuardRef.current = true;
    setSaving(true);
    try {
      const url = getPNG();
      onSave({
        ...asset,
        id: uid(),
        name: `${asset.name.replace(/ · v\d+$/, "")} · v${asset.version + 1}`,
        url,
        ...artSize,
        parentId: asset.id,
        version: asset.version + 1,
        status: "pending",
        origin: "canvas",
        layers: structuredClone(layers),
        createdAt: new Date().toISOString(),
      });
      return true;
    } catch {
      saveGuardRef.current = false;
      setSaving(false);
      onNotify("保存失败，请确认图片已加载完成后重试。");
      return false;
    }
  };
  const discardAndClose = () => {
    jobRef.current?.abort();
    onClose();
  };
  const requestClose = () => {
    if (undoStack.length) setClosePrompt(true);
    else discardAndClose();
  };
  const importTextOnly = !layers.some(
    (l) => !["mask", "blank"].includes(l.type) && l.visible,
  );

  return (
    <div
      className="editor-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="图片图层编辑器"
    >
      <div className="editor-shell" inert={closePrompt}>
        <header className="editor-header">
          <div>
            <button
              className="editor-back"
              onClick={requestClose}
              title="返回"
              aria-label="返回上一页"
            >
              <ArrowLeft size={17} />
            </button>
            <span className="editor-brand-icon">
              <Layers2 size={18} />
            </span>
            <div>
              <strong>图片编辑器</strong>
              <span>
                {asset.name}{" "}
                <span className="editor-version">v{asset.version}</span>
              </span>
            </div>
          </div>
          <div className="editor-header-actions">
            <span className="editor-version-note">保存为新版本 · 原图保留</span>
            <select
              className="editor-export-format"
              aria-label="导出格式"
              disabled={!!job}
              value={exportFormat}
              onChange={(event) =>
                setExportFormat(event.target.value as typeof exportFormat)
              }
            >
              <option value="png">PNG</option>
              <option value="psd">PSD · 图层</option>
              <option value="psb">PSB · 图层</option>
            </select>
            <button
              className="editor-download"
              disabled={!!job}
              onClick={download}
            >
              <ArrowDownToLine size={15} />
              导出
            </button>
            <button
              className="editor-save"
              disabled={saving || !!job}
              onClick={save}
            >
              <Save size={15} />
              保存新版本
            </button>
            <button
              className="editor-close"
              aria-label="关闭图片编辑器"
              onClick={requestClose}
            >
              <X size={19} />
            </button>
          </div>
        </header>
        {job && (
          <div className="editor-job" role="status">
            <LoaderCircle size={15} className="editor-spin" />
            <span>{job}</span>
            <button onClick={() => jobRef.current?.abort()}>取消处理</button>
          </div>
        )}
        {jobError && (
          <div className="editor-job-error" role="alert">
            {jobError}
            <button aria-label="关闭提示" onClick={() => setJobError("")}>
              <X size={14} />
            </button>
          </div>
        )}
        <fieldset className="editor-main" disabled={!!job}>
          <nav className="editor-tools" aria-label="图片编辑工具">
            <button
              title="选择与变换"
              className={tool === "select" ? "active" : ""}
              onClick={() => {
                setTool("select");
                setAction(null);
              }}
            >
              <MousePointer2 size={19} />
              <span>选择</span>
            </button>
            <button onClick={addText}>
              <Type size={21} />
              <span>文字</span>
            </button>
            <button onClick={() => fileInput.current?.click()}>
              <ImagePlus size={19} />
              <span>图片</span>
            </button>
            <div />
            <button
              className={tool === "mask" ? "active" : ""}
              onClick={() => {
                setTool("mask");
                setAction(null);
                setSelectedId(null);
              }}
            >
              <Paintbrush size={19} />
              <span>遮罩</span>
            </button>
            <button
              className={tool === "crop" ? "active" : ""}
              onClick={() => {
                setTool("crop");
                setAction(null);
                setSelectedId(null);
              }}
            >
              <Crop size={19} />
              <span>裁切</span>
            </button>
          </nav>
          <div className="editor-stage-column">
            <div className="editor-stage-toolbar">
              <span>
                {artSize.width} × {artSize.height} px <span>· RGB</span>
              </span>
              <div>
                <button
                  disabled={!undoStack.length}
                  onClick={undo}
                  title="撤销 Ctrl+Z"
                >
                  <Undo2 size={16} />
                </button>
                <button
                  disabled={!redoStack.length}
                  onClick={redo}
                  title="重做 Ctrl+Shift+Z"
                >
                  <Redo2 size={16} />
                </button>
              </div>
            </div>
            <div className="editor-quick-tools" aria-label="快捷编辑工具">
              {(
                [
                  ["quick", Sparkles],
                  ["upscale", ImagePlus],
                  ["cutout", Scissors],
                  ["split", Layers2],
                  ["color", SlidersHorizontal],
                  ["text", Type],
                  ["erase", Eraser],
                ] as const
              ).map(([id, Icon]) => (
                <button
                  key={id}
                  className={action === id ? "active" : ""}
                  onClick={() => openAction(id)}
                >
                  <Icon size={15} />
                  <span>{editorActionLabels[id]}</span>
                </button>
              ))}
              <button
                onClick={() => {
                  try {
                    setAngleAsset(currentAsset());
                  } catch (error) {
                    setJobError((error as Error).message);
                  }
                }}
              >
                <Box size={15} />
                <span>多角度</span>
              </button>
            </div>
            <div
              className={`editor-art-container tool-${tool}`}
              ref={artContainer}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void addImage(e.dataTransfer.files[0]);
              }}
            >
              <div
                className="editor-artboard"
                style={{ width: stageWidth, height: stageHeight }}
              >
                <Stage
                  width={stageWidth}
                  height={stageHeight}
                  scaleX={scale}
                  scaleY={scale}
                  ref={stageRef}
                  onMouseDown={startDraw}
                  onTouchStart={startDraw}
                  onMouseMove={draw}
                  onTouchMove={draw}
                  onMouseUp={endDraw}
                  onTouchEnd={endDraw}
                  onMouseLeave={endDraw}
                >
                  <Layer>
                    {layers.map((layer) =>
                      layer.type === "blank" ? (
                        <Rect
                          key={layer.id}
                          id={layer.id}
                          x={layer.x}
                          y={layer.y}
                          width={layer.width}
                          height={layer.height}
                          visible={layer.visible}
                          listening={false}
                        />
                      ) : layer.type === "image" ? (
                        <ImageShape
                          key={layer.id}
                          layer={layer}
                          selected={selectedId === layer.id}
                          editable={tool === "select" && !job}
                          onSelect={() => {
                            if (tool === "select") setSelectedId(layer.id);
                          }}
                          onStart={record}
                          onUpdate={(patch) => updateLayer(layer.id, patch)}
                        />
                      ) : layer.type === "text" ? (
                        <Text
                          key={layer.id}
                          id={layer.id}
                          x={layer.x}
                          y={layer.y}
                          text={layer.text}
                          fontSize={layer.fontSize}
                          fontFamily="Arial, Microsoft YaHei, sans-serif"
                          fill={layer.fill}
                          width={layer.width}
                          rotation={layer.rotation || 0}
                          visible={layer.visible}
                          draggable={tool === "select" && !job}
                          onClick={() => {
                            if (tool === "select") setSelectedId(layer.id);
                          }}
                          onTap={() => {
                            if (tool === "select") setSelectedId(layer.id);
                          }}
                          onDblClick={() => setSelectedId(layer.id)}
                          onDragStart={record}
                          onDragEnd={(e) =>
                            updateLayer(layer.id, {
                              x: e.target.x(),
                              y: e.target.y(),
                            })
                          }
                          onTransformEnd={(e) => {
                            const n = e.target;
                            updateLayer(layer.id, {
                              x: n.x(),
                              y: n.y(),
                              width: transformedSize(layer.width || 100, n.scaleX(), 20),
                              fontSize: transformedSize(layer.fontSize || 32, n.scaleY(), 4),
                              rotation: n.rotation(),
                            });
                            n.scaleX(1);
                            n.scaleY(1);
                          }}
                        />
                      ) : (
                        <Line
                          key={layer.id}
                          id={layer.id}
                          name="editor-mask"
                          x={layer.x}
                          y={layer.y}
                          points={layer.points}
                          stroke={layer.fill || "#7799ea"}
                          strokeWidth={layer.strokeWidth || brushSize}
                          lineCap="round"
                          lineJoin="round"
                          opacity={0.55}
                          visible={layer.visible}
                          listening={false}
                        />
                      ),
                    )}
                    <Transformer
                      ref={transformerRef}
                      borderStroke="#426ede"
                      anchorStroke="#426ede"
                      anchorFill="#fff"
                      anchorSize={7}
                      borderStrokeWidth={1.3}
                      rotateEnabled={true}
                      flipEnabled={false}
                      onTransformStart={record}
                      boundBoxFunc={(oldBox, newBox) =>
                        !Object.values(newBox).every(Number.isFinite) || newBox.width < 8 * scale ||
                        newBox.height < 8 * scale
                          ? oldBox
                          : newBox
                      }
                    />
                    {tool === "crop" && (
                      <>
                        <Rect
                          name="editor-crop"
                          x={0}
                          y={0}
                          width={artSize.width}
                          height={crop.y}
                          fill="#141824"
                          opacity={0.58}
                          listening={false}
                        />
                        <Rect
                          name="editor-crop"
                          x={0}
                          y={crop.y + crop.height}
                          width={artSize.width}
                          height={artSize.height - crop.y - crop.height}
                          fill="#141824"
                          opacity={0.58}
                          listening={false}
                        />
                        <Rect
                          name="editor-crop"
                          x={0}
                          y={crop.y}
                          width={crop.x}
                          height={crop.height}
                          fill="#141824"
                          opacity={0.58}
                          listening={false}
                        />
                        <Rect
                          name="editor-crop"
                          x={crop.x + crop.width}
                          y={crop.y}
                          width={artSize.width - crop.x - crop.width}
                          height={crop.height}
                          fill="#141824"
                          opacity={0.58}
                          listening={false}
                        />
                        <Rect
                          name="editor-crop"
                          {...crop}
                          stroke="#ffffff"
                          strokeWidth={1 / scale}
                          dash={[6 / scale, 4 / scale]}
                          listening={false}
                        />
                        {[1, 2].map((i) => (
                          <Line
                            key={i}
                            name="editor-crop"
                            points={[
                              crop.x + (crop.width * i) / 3,
                              crop.y,
                              crop.x + (crop.width * i) / 3,
                              crop.y + crop.height,
                            ]}
                            stroke="#ffffff"
                            strokeWidth={0.5 / scale}
                            opacity={0.5}
                            listening={false}
                          />
                        ))}
                      </>
                    )}
                  </Layer>
                </Stage>
              </div>
              {importTextOnly && (
                <span className="editor-empty-label">
                  添加图片或文字，开始你的设计
                </span>
              )}
            </div>
            <div className="editor-stage-bottom">
              <span>
                {tool === "mask"
                  ? "拖动画笔绘制修复范围 · 遮罩不写入导出的图片"
                  : tool === "crop"
                    ? "选择比例后应用裁切 · 可通过撤销恢复"
                    : "拖动图层调整位置 · 拖动边框缩放 · Delete 删除"}
              </span>
              <div>
                <button
                  onClick={() => setZoomFactor((v) => Math.max(0.25, v - 0.25))}
                >
                  <Minus size={13} />
                </button>
                <button onClick={() => setZoomFactor(1)}>
                  {Math.round(scale * 100)}%
                </button>
                <button
                  onClick={() => setZoomFactor((v) => Math.min(3, v + 0.25))}
                >
                  <Plus size={13} />
                </button>
              </div>
            </div>
          </div>
          <aside className="editor-inspector">
            <div className="editor-panel-heading">
              <SettingsLabel />
              <span>属性</span>
            </div>
            {action && (
              <div className="editor-properties editor-action-properties">
                <div className="editor-property-title">
                  <Sparkles size={16} />
                  {editorActionLabels[action]}
                </div>
                <p className="editor-action-scope">
                  处理范围：当前可见画面
                  {action === "erase" ? "中的涂抹选区" : "（全部可见图层）"}
                </p>
                {action !== "color" && (
                  <label>
                    图像模型
                    <select
                      value={modelId}
                      onChange={(event) => setModelId(event.target.value)}
                    >
                      <option value="">自动选择可用模型</option>
                      {models
                        .filter(
                          (model) =>
                            model.status !== "demo" &&
                            supportsModelTask(model, 'edit'),
                        )
                        .map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {action === "quick" && (
                  <label>
                    修改要求
                    <textarea
                      rows={4}
                      value={editPrompt}
                      onChange={(event) => setEditPrompt(event.target.value)}
                      placeholder="描述要修改的内容，例如将背景改为暖灰色，保留产品和文字"
                    />
                  </label>
                )}
                {action === "text" && (
                  <>
                    <label>
                      图中的原文字
                      <input
                        value={oldText}
                        onChange={(event) => setOldText(event.target.value)}
                        placeholder="逐字填写要替换的文字"
                      />
                    </label>
                    <label>
                      替换为
                      <textarea
                        rows={3}
                        value={newText}
                        onChange={(event) => setNewText(event.target.value)}
                      />
                    </label>
                    <p className="editor-help">
                      已分离的文字图层可直接选中修改；图片内文字通过所选模型替换。
                    </p>
                  </>
                )}
                {action === "color" && (
                  <>
                    {(["brightness", "contrast", "saturation"] as const).map(
                      (key) => (
                        <label key={key}>
                          {
                            {
                              brightness: "亮度",
                              contrast: "对比度",
                              saturation: "饱和度",
                            }[key]
                          }
                          <span>{color[key]}%</span>
                          <input
                            type="range"
                            min={0}
                            max={200}
                            value={color[key]}
                            onChange={(event) =>
                              setColor((current) => ({
                                ...current,
                                [key]: Number(event.target.value),
                              }))
                            }
                          />
                        </label>
                      ),
                    )}
                    <button
                      className="editor-secondary"
                      onClick={() =>
                        setColor({
                          brightness: 100,
                          contrast: 100,
                          saturation: 100,
                        })
                      }
                    >
                      重置调色
                    </button>
                    <p className="editor-help">
                      本地调整当前画面，不消耗模型调用。
                    </p>
                  </>
                )}
                {action === "split" && (
                  <>
                    <label className="editor-checkbox">
                      <input
                        type="checkbox"
                        checked={semantic}
                        onChange={(event) => setSemantic(event.target.checked)}
                      />
                      按独立对象拆层
                    </label>
                    <label className="editor-checkbox">
                      <input
                        type="checkbox"
                        checked={extractText}
                        onChange={(event) =>
                          setExtractText(event.target.checked)
                        }
                      />
                      提取可编辑文字
                    </label>
                    <label className="editor-checkbox">
                      <input
                        type="checkbox"
                        checked={repairOcclusion}
                        onChange={(event) =>
                          setRepairOcclusion(event.target.checked)
                        }
                      />
                      补全被遮挡背景
                    </label>
                    <p className="editor-help">
                      默认拆为前景与背景。独立对象和文字提取需要支持看图的文本模型；每个对象分别生成蒙版，可能产生多次模型调用。
                    </p>
                  </>
                )}
                {action === "cutout" && (
                  <p className="editor-help">
                    生成主体蒙版，提取原图像素并保留透明背景。
                  </p>
                )}
                {action === "upscale" && (
                  <p className="editor-help">
                    调用图像模型增强细节，再输出 2 倍像素尺寸。
                  </p>
                )}
                {action === "erase" && (
                  <p className="editor-help">
                    在画面上涂抹需要移除的内容，再执行消除。选区以外保留原始像素。
                  </p>
                )}
                <button
                  className="editor-primary"
                  onClick={() => void runAction(action)}
                >
                  <Check size={14} />
                  {action === "color"
                    ? "应用调色"
                    : `执行${editorActionLabels[action]}`}
                </button>
                <button
                  className="editor-secondary"
                  onClick={() => {
                    setAction(null);
                    setTool("select");
                  }}
                >
                  返回图层
                </button>
              </div>
            )}
            {action && action !== "erase" ? null : tool === "mask" ? (
              <div className="editor-properties">
                <div className="editor-property-title">
                  <Paintbrush size={16} />
                  修复遮罩
                </div>
                <p className="editor-help">
                  涂抹需要修复的区域。选择「智能消除」即可在当前编辑器内处理。
                </p>
                <label>
                  画笔大小 <span>{brushSize} px</span>
                  <input
                    type="range"
                    min="4"
                    max={Math.max(80, artSize.width / 4)}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                  />
                </label>
                <div className="editor-mask-preview">
                  <span
                    style={{
                      width: Math.min(brushSize * scale, 70),
                      height: Math.min(brushSize * scale, 70),
                    }}
                  />
                </div>
                <button
                  className="editor-secondary"
                  onClick={() => {
                    record();
                    setLayers((s) => s.filter((l) => l.type !== "mask"));
                  }}
                >
                  清空遮罩
                </button>
              </div>
            ) : tool === "crop" ? (
              <div className="editor-properties">
                <div className="editor-property-title">
                  <Crop size={16} />
                  裁切画布
                </div>
                <label>
                  目标比例
                  <select
                    value={cropRatio}
                    onChange={(e) => setCropRatio(e.target.value)}
                  >
                    <option>1:1</option>
                    <option>4:5</option>
                    <option>16:9</option>
                    <option>3:2</option>
                  </select>
                </label>
                <p className="editor-help">
                  裁切后 {Math.round(crop.width)} × {Math.round(crop.height)}{" "}
                  px。居中裁切保留图层，可通过撤销恢复。
                </p>
                <button className="editor-primary" onClick={applyCrop}>
                  <Check size={14} />
                  应用裁切
                </button>
                <button
                  className="editor-secondary"
                  onClick={() => setTool("select")}
                >
                  取消
                </button>
              </div>
            ) : selected ? (
              <div className="editor-properties">
                <div className="editor-property-title">
                  {selected.type === "text" ? (
                    <Type size={16} />
                  ) : (
                    <ImagePlus size={16} />
                  )}{" "}
                  {selected.type === "text"
                    ? "文字图层"
                    : selected.type === "mask"
                      ? "遮罩图层"
                      : selected.type === "blank"
                        ? "空白图层"
                        : "图片图层"}
                </div>
                <label>
                  图层名称
                  <input
                    value={selected.name}
                    onFocus={record}
                    onChange={(e) =>
                      updateLayer(selected.id, { name: e.target.value })
                    }
                  />
                </label>
                {selected.type === "text" && (
                  <>
                    <label>
                      文本内容
                      <textarea
                        rows={3}
                        value={selected.text || ""}
                        onFocus={record}
                        onChange={(e) =>
                          updateLayer(selected.id, { text: e.target.value })
                        }
                      />
                    </label>
                    <div className="editor-two-fields">
                      <label>
                        字号
                        <input
                          type="number"
                          min="4"
                          max="1000"
                          value={Math.round(selected.fontSize || 32)}
                          onFocus={record}
                          onChange={(e) =>
                            updateLayer(selected.id, {
                              fontSize: Math.max(4, Number(e.target.value)),
                            })
                          }
                        />
                      </label>
                      <label>
                        文字颜色
                        <div className="editor-color-field">
                          <input
                            type="color"
                            value={selected.fill || "#24272b"}
                            onFocus={record}
                            onChange={(e) =>
                              updateLayer(selected.id, { fill: e.target.value })
                            }
                          />
                          <span>{selected.fill}</span>
                        </div>
                      </label>
                    </div>
                  </>
                )}
                <div className="editor-two-fields">
                  <label>
                    X 位置
                    <input
                      type="number"
                      value={Math.round(selected.x)}
                      onFocus={record}
                      onChange={(e) =>
                        updateLayer(selected.id, { x: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    Y 位置
                    <input
                      type="number"
                      value={Math.round(selected.y)}
                      onFocus={record}
                      onChange={(e) =>
                        updateLayer(selected.id, { y: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
                {selected.type === "image" && (
                  <div className="editor-two-fields">
                    <label>
                      宽度
                      <input
                        type="number"
                        min="1"
                        value={Math.round(selected.width || 0)}
                        onFocus={record}
                        onChange={(e) =>
                          updateLayer(selected.id, {
                            width: Math.max(1, Number(e.target.value)),
                          })
                        }
                      />
                    </label>
                    <label>
                      高度
                      <input
                        type="number"
                        min="1"
                        value={Math.round(selected.height || 0)}
                        onFocus={record}
                        onChange={(e) =>
                          updateLayer(selected.id, {
                            height: Math.max(1, Number(e.target.value)),
                          })
                        }
                      />
                    </label>
                  </div>
                )}
                <label>画布对齐</label>
                <div className="editor-align">
                  <button title="左对齐" onClick={() => align("left")}>
                    <AlignLeft size={16} />
                  </button>
                  <button title="水平居中" onClick={() => align("center")}>
                    <AlignCenter size={16} />
                  </button>
                  <button title="右对齐" onClick={() => align("right")}>
                    <AlignRight size={16} />
                  </button>
                </div>
                <div className="editor-layer-order">
                  <button onClick={() => moveOrder(1)}>
                    <ArrowUp size={13} />
                    上移一层
                  </button>
                  <button onClick={() => moveOrder(-1)}>
                    <ArrowDown size={13} />
                    下移一层
                  </button>
                </div>
                <button className="editor-delete" onClick={deleteLayer}>
                  <Trash2 size={13} />
                  删除图层
                </button>
              </div>
            ) : (
              <div className="editor-no-selection">
                <MousePointer2 size={23} />
                <h4>选择一个图层</h4>
                <p>
                  调整位置、大小和文字样式。
                  <br />
                  也可以从左侧添加新内容。
                </p>
              </div>
            )}
            <div className="editor-layers-section">
              <div className="editor-panel-heading">
                <Layers2 size={14} />
                <span>图层</span>
                <span className="editor-layer-count">{layers.length}</span>
                <button
                  title="新建空白图层"
                  aria-label="新建空白图层"
                  onClick={addBlank}
                >
                  <Plus size={15} />
                </button>
              </div>
              <div className="editor-layer-list">
                {[...layers].reverse().map((layer) => (
                  <div
                    key={layer.id}
                    className={`editor-layer-item ${selectedId === layer.id ? "selected" : ""}`}
                  >
                    <button
                      className="editor-layer-select"
                      onClick={() => {
                        setSelectedId(layer.id);
                        setTool("select");
                        setAction(null);
                      }}
                    >
                      <span className="editor-layer-thumb">
                        {layer.type === "image" ? (
                          <img src={layer.src} alt="" />
                        ) : layer.type === "text" ? (
                          <Type size={17} />
                        ) : layer.type === "blank" ? (
                          <Layers2 size={16} />
                        ) : (
                          <Paintbrush size={16} />
                        )}
                      </span>
                      <span>
                        <strong>{layer.name}</strong>
                        <small>
                          {layer.type === "mask"
                            ? "遮罩 · 导出时隐藏"
                            : layer.type === "text"
                              ? "可编辑文本"
                              : layer.type === "blank"
                                ? "空白 · 透明"
                                : "图片"}
                        </small>
                      </span>
                    </button>
                    <button
                      className="editor-visibility"
                      title={layer.visible ? "隐藏图层" : "显示图层"}
                      onClick={() => {
                        record();
                        updateLayer(layer.id, { visible: !layer.visible });
                      }}
                    >
                      {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div className="editor-save-note">
              <span />
              {destination === "shared"
                ? `保存为资产库新版本 v${asset.version + 1}，原图及项目副本保留。`
                : `保存后作为 v${asset.version + 1} 返回项目，审核状态重置为待检查。`}
            </div>
          </aside>
        </fieldset>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void addImage(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {angleAsset && (
        <MultiAngle
          asset={angleAsset}
          onClose={() => setAngleAsset(null)}
          onApply={(settings, source) => {
            setAngleAsset(null);
            void runAction("angle", settings, source || angleAsset);
          }}
        />
      )}
      {closePrompt && (
        <div className="editor-close-confirm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="editor-close-title"
          >
            <h3 id="editor-close-title">保存本次编辑？</h3>
            <p>当前图层和处理结果尚未保存。保存后会生成一个新版本。</p>
            {job && <p>图片仍在处理中，继续编辑可等待处理完成。</p>}
            <div>
              <button onClick={() => setClosePrompt(false)}>继续编辑</button>
              <button onClick={discardAndClose}>放弃更改</button>
              <button
                className="editor-save"
                disabled={!!job || saving}
                onClick={() => {
                  if (save()) onClose();
                }}
              >
                保存新版本
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function SettingsLabel() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2 4h12M2 8h12M2 12h12M5 2v4M11 6v4M6 10v4"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}
