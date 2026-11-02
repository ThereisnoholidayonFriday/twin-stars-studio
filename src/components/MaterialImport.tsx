import { useRef, useState } from "react";
import type { LocalMaterialFile } from "../desktopUpdates";
import type { Asset, DocumentAsset } from "../types";
import { saveLocalFile } from "../localLibrary";
import "./MaterialImport.css";
export type MaterialSelection = {
  session: string;
  name: string;
  files: LocalMaterialFile[];
  warnings: string[];
};
export default function MaterialImport({
  selection,
  onClose,
  onImport,
}: {
  selection: MaterialSelection;
  onClose: () => void;
  onImport: (
    documents: DocumentAsset[],
    assets: Asset[],
    warnings: string[],
  ) => void;
}) {
  const [selected, setSelected] = useState(() =>
    selection.files.filter((file) => file.supported).map((file) => file.id),
  );
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [error, setError] = useState("");
  const stopRequested = useRef(false);
  const [stopping, setStopping] = useState(false);
  const chosen = selection.files.filter((file) => selected.includes(file.id));
  const bytes = chosen.reduce((sum, file) => sum + file.size, 0);
  async function importFiles() {
    const bridge = window.studioDesktop?.materials;
    if (!bridge || !chosen.length || busy) return;
    stopRequested.current = false;
    setStopping(false);
    setBusy(true);
    setError("");
    const documents: DocumentAsset[] = [],
      assets: Asset[] = [],
      warnings = [...selection.warnings];
    try {
      for (const [index, file] of chosen.entries()) {
        if (stopRequested.current) {
          warnings.push(
            `已停止导入，保留已完成的 ${documents.length} 个文件；其余文件尚未导入。`,
          );
          break;
        }
        setProgress(`${index + 1}/${chosen.length} · ${file.relativePath}`);
        try {
          const result = await bridge.read(selection.session, file.id);
          if (!result.ok || result.original === undefined)
            throw new Error(result.error || "读取失败");
          const data = Uint8Array.from(atob(result.original), (character) =>
            character.charCodeAt(0),
          );
          const original = new File([data], file.name, {
            type: "application/octet-stream",
          });
          const stored = await saveLocalFile(original, {
            relativePath: file.relativePath,
          });
          documents.push({
            id: crypto.randomUUID(),
            name: file.name,
            relativePath: file.relativePath,
            size: file.size,
            type: original.type,
            storageKey: stored.storageKey,
            content: result.content,
            status: result.content?.trim() ? "parsed" : "attached",
          });
          for (const image of result.images || [])
            assets.push({
              id: crypto.randomUUID(),
              name:
                image.name === file.name
                  ? file.relativePath
                  : `${file.relativePath} / ${image.name.split(" / ").slice(1).join(" / ")}`,
              url: image.source,
              width: image.width,
              height: image.height,
              version: 1,
              status: "source",
              origin: "import",
              createdAt: new Date().toISOString(),
            });
          warnings.push(
            ...(result.warnings || []).map(
              (warning) => `${file.relativePath}：${warning}`,
            ),
          );
        } catch (cause) {
          warnings.push(
            `${file.relativePath}：${cause instanceof Error ? cause.message : "导入失败"}`,
          );
          if (
            cause instanceof DOMException &&
            cause.name === "QuotaExceededError"
          ) {
            warnings.push(
              "本机存储空间不足，已停止后续导入；已完成的文件会保留。",
            );
            break;
          }
        }
      }
      if (!documents.length) {
        setError(warnings.join("\n") || "未导入任何文件。");
        return;
      }
      onImport(documents, assets, warnings);
    } finally {
      setBusy(false);
      setStopping(false);
    }
  }
  return (
    <div className="material-backdrop">
      <section
        className="material-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="导入本地资料"
      >
        <header>
          <div>
            <h2>导入本地资料</h2>
            <p>
              {selection.name} · {selection.files.length} 个文件
            </p>
          </div>
          <button
            disabled={stopping}
            onClick={() => {
              if (busy) {
                stopRequested.current = true;
                setStopping(true);
              } else onClose();
            }}
          >
            {busy ? (stopping ? "正在停止…" : "停止导入") : "取消"}
          </button>
        </header>
        <p>
          先保存到本机并预览引用，点击发送才交给所选模型。Excel / PPT / Word
          提取文字与内嵌图片；字体读取名称和字重。图片使用最长边 2048 px
          的阅读副本，原文件保留。
        </p>
        <div className="material-actions">
          <button
            disabled={busy}
            onClick={() =>
              setSelected(
                selection.files
                  .filter((file) => file.supported)
                  .map((file) => file.id),
              )
            }
          >
            全选可读取文件
          </button>
          <button disabled={busy} onClick={() => setSelected([])}>
            清空选择
          </button>
          <span>
            已选 {chosen.length} 个 · {(bytes / 1024 / 1024).toFixed(1)} MB ·
            总量不限
          </span>
        </div>
        <div className="material-files">
          {selection.files.map((file) => (
            <label key={file.id}>
              <input
                type="checkbox"
                disabled={busy || !file.supported}
                checked={selected.includes(file.id)}
                onChange={(event) =>
                  setSelected((ids) =>
                    event.target.checked
                      ? [...ids, file.id]
                      : ids.filter((id) => id !== file.id),
                  )
                }
              />
              <span>
                {file.relativePath}
                <small>
                  {file.reason || `${(file.size / 1024 / 1024).toFixed(2)} MB`}
                </small>
              </span>
            </label>
          ))}
        </div>
        {error && <pre role="alert">{error}</pre>}
        {!!selection.warnings.length && <p>{selection.warnings.join("；")}</p>}
        <footer>
          <span aria-live="polite">
            {busy
              ? `本机读取中：${progress}`
              : "支持 PNG / JPG / WebP / TIFF / XLSX / PPTX / DOCX / 文本 / OTF / TTF"}
          </span>
          <button
            disabled={busy || !chosen.length}
            onClick={() => void importFiles()}
          >
            {busy ? "读取中…" : "导入并引用"}
          </button>
        </footer>
      </section>
    </div>
  );
}
