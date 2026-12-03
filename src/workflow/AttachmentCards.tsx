import { useEffect, useState } from "react";
import { FileText, FileSpreadsheet, FileArchive, Type } from "lucide-react";
import { api } from "./api";
import type { FileResult, LibraryItem, Project, ProjectFile } from "./types";
import "./attachment-cards.css";

export type PendingFile = { name: string; data: string; group?: string };
const extension = (name: string) =>
  name.split(".").pop()?.toUpperCase() || "FILE";
function sizeLabel(size: number) {
  return size >= 1048576
    ? `${(size / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(size / 1024))} KB`;
}

/** Displays actual source pixels or extracted text, never a fabricated document preview. */
export function AttachmentCard({
  file,
  project,
  item,
  pending,
  onOpen,
  onRemove,
  onDownload,
  compact = false,
}: {
  file?: ProjectFile;
  project?: Project;
  item?: Pick<LibraryItem, "id" | "version">;
  pending?: PendingFile;
  onOpen?: () => void;
  onRemove?: () => void;
  onDownload?: () => void;
  compact?: boolean;
}) {
  const [result, setResult] = useState<Partial<FileResult>>();
  const [error, setError] = useState("");
  const name = (file?.label || file?.name || pending?.name || "文件")
    .split(/[\\/]/)
    .pop()!;
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>();
  const ext = extension(name);
  const source = project?.sources.find((s) => s.fileId === file?.id);
  const version = file?.versions.at(-1);
  const size =
    version?.size ?? (pending ? Math.floor((pending.data.length * 3) / 4) : 0);
  const Icon = /^(XLSX?|CSV|TSV)$/.test(ext)
    ? FileSpreadsheet
    : /^(ZIP|RAR|7Z)$/.test(ext)
      ? FileArchive
      : /^(TTF|OTF|TTC|WOFF2?)$/.test(ext)
        ? Type
        : FileText;
  useEffect(() => {
    let live = true;
    setResult(undefined);
    setError("");
    const read = async () => {
      if (pending) {
        if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(pending.name))
          return {
            source: `data:image/${ext === "JPG" ? "jpeg" : ext.toLowerCase()};base64,${pending.data}`,
          };
        if (/\.(txt|md|csv|json|tsv)$/i.test(pending.name))
          return {
            content: new TextDecoder()
              .decode(
                Uint8Array.from(atob(pending.data), (c) => c.charCodeAt(0)),
              )
              .slice(0, 600),
          };
        return {};
      }
      if (!file) return {};
      if (project) {
        const previewId = file.mime.startsWith("image/")
          ? file.id
          : source?.extractedId || file.id;
        const value = await api.call<FileResult>("file.read", {
          projectId: project.id,
          fileId: previewId,
        });
        if (source?.extractedId && value.content) {
          try {
            const extracted = JSON.parse(value.content);
            if (typeof extracted.content === "string")
              value.content = extracted.content;
          } catch {
            /* Plain working text is already readable. */
          }
        }
        return { ...value, width: file.width, height: file.height };
      }
      return api.call<FileResult>("library.read", {
        id: item?.id,
        version: item?.version,
        fileId: file.id,
      });
    };
    void read()
      .then((r) => {
        if (live) setResult(r);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [
    file?.id,
    version?.id,
    project?.id,
    source?.extractedId,
    item?.id,
    item?.version,
    pending,
  ]);
  const preview = (
    <>
      <div
        className={
          "attachment-preview " + (result?.source ? "has-image" : "is-document")
        }
      >
        {result?.source ? (
          <img
            src={result.source}
            alt={name}
            loading="lazy"
            onLoad={(e) =>
              setDimensions({
                width: e.currentTarget.naturalWidth,
                height: e.currentTarget.naturalHeight,
              })
            }
          />
        ) : (
          <>
            <span className="attachment-format">
              <Icon size={18} />
              {ext}
            </span>
            <p>
              {error ||
                result?.content?.slice(0, 350) ||
                (result ? "原始文件已保留" : "正在读取…")}
            </p>
          </>
        )}
      </div>
      <strong title={name}>{name}</strong>
      <small>
        {ext} · {sizeLabel(size)}
        {result?.width || dimensions?.width
          ? ` · ${result?.width || dimensions?.width} × ${result?.height || dimensions?.height}`
          : ""}
      </small>
      <small className={source?.error || error ? "error" : "attachment-status"}>
        {pending
          ? "待保存"
          : source?.error
            ? "读取失败 · 可查看原件"
            : source?.status === "ready"
              ? "已读取"
              : source
                ? "等待读取"
                : `已保存 · v${file?.versions.length || 1}`}
      </small>
    </>
  );
  return (
    <article
      className={"attachment-card " + (compact ? "compact-document" : "")}
    >
      {onOpen ? (
        <button
          type="button"
          className="attachment-open"
          aria-label={`查看文件 ${name}`}
          onClick={onOpen}
        >
          {preview}
        </button>
      ) : (
        <div className="attachment-open">{preview}</div>
      )}
      {(onRemove || onDownload) && (
        <footer>
          {onDownload && (
            <button type="button" onClick={onDownload}>
              下载原件
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              aria-label={`移除文件 ${name}`}
              onClick={onRemove}
            >
              移除
            </button>
          )}
        </footer>
      )}
    </article>
  );
}
