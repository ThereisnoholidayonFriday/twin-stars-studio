import { useScopedUploads, PendingUploadNotice } from './useScopedUploads';
import { localUploadScope } from '../scopedUpload';
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Check,
  Trash2,
  Undo2,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import type { DocumentAsset } from "../types";
import {
  collectDirectoryFiles,
  downloadLocalFile,
  getSavedDirectory,
  pickLocalDirectory,
  readSavedDirectory,
  supportsDirectoryPicker,
  type LibraryFileInput,
} from "../localLibrary";
import "./LocalFiles.css";

export type LocalFilesProps = {
  children?: ReactNode;
  documents: DocumentAsset[];
  sourcePath?: string;
  scopeKey?: string;
  onDocumentsChange: (documents: DocumentAsset[]) => void;
  onPathChange?: (path: string) => void;
  onRegister?: (current: DocumentAsset[], document: DocumentAsset) => DocumentAsset[];
  onImported?: (added: DocumentAsset[], files: File[]) => void | Promise<void>;
  onNotify: (message: string) => void;
  title?: string;
  description?: string;
  accept?: string;
  compact?: boolean;
  uploadLabel?: string;
};
export default function LocalFiles({
  children,
  documents,
  sourcePath = "",
  scopeKey = "library",
  onDocumentsChange,
  onPathChange,
  onImported,
  onRegister,
  onNotify,
  title = "本地资料",
  description = "选择文件或文件夹，把原始文件保存在当前电脑。",
  accept,
  compact = false,
  uploadLabel = "添加文件",
}: LocalFilesProps) {
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<{
    doc: DocumentAsset;
    index: number;
    scope: string;
  } | null>(null);
  const [directoryName, setDirectoryName] = useState("");
  const [feedback, setFeedback] = useState("");
  const [preview, setPreview] = useState<DocumentAsset | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const latest = useRef({ documents, onDocumentsChange, onImported, scopeKey });
  latest.current = { documents, onDocumentsChange, onImported, scopeKey };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setDirectoryName("");
    getSavedDirectory(scopeKey)
      .then((handle) => {
        if (active) setDirectoryName(handle?.name || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [scopeKey]);
  const uploadTask = useScopedUploads({ scope: localUploadScope(scopeKey), documents, change: onDocumentsChange, register: onRegister, onParsed: (doc,file) => latest.current.onImported?.([doc],[file]) });
  const announce = (message: string) => {
    if (mounted.current) setFeedback(message);
    onNotify(message);
  };
  async function importFiles(
    files: (File | LibraryFileInput)[],
    warnings: string[] = [],
  ) {
    const targetScope = scopeKey;
    const accepted = files.filter((input) => {
      const file = "file" in input ? input.file : input;
      if (!accept) return true;
      const matches = accept.split(",").some((entry) => {
        const rule = entry.trim().toLowerCase();
        return rule.startsWith(".")
          ? file.name.toLowerCase().endsWith(rule)
          : rule.endsWith("/*")
            ? file.type.startsWith(rule.slice(0, -1))
            : file.type === rule;
      });
      if (!matches)
        warnings.push(`${file.name} 未导入：不属于此栏支持的文件格式。`);
      return matches;
    });
    const result = await uploadTask.upload(accepted);
    if (!mounted.current || latest.current.scopeKey !== targetScope) return;
    announce('已保存 '+result.documents.length+' 份原件，'+result.completed+' 份完成登记与解析状态提交；本地解析不代表 AI 已理解图片。'+[...warnings,...result.warnings].join('；'));
  }
  async function upload(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    try {
      await importFiles(files);
    } catch (error) {
      announce(
        error instanceof Error ? error.message : "本地保存失败，请重试。",
      );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function directory(reuse: boolean) {
    if (busy) return;
    if (!reuse && !supportsDirectoryPicker()) {
      folderInput.current?.click();
      return;
    }
    setBusy(true);
    try {
      const result = reuse
        ? { handle: await readSavedDirectory(scopeKey), remembered: true }
        : await pickLocalDirectory(scopeKey);
      if (mounted.current) setDirectoryName(result.handle.name);
      const collected = await collectDirectoryFiles(result.handle);
      await importFiles(collected.files, [
        ...collected.warnings,
        ...(result.remembered
          ? []
          : ["此浏览器未能记住目录授权，下次需重新选择文件夹。"]),
      ]);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        announce(error instanceof Error ? error.message : "文件夹读取失败。");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <section
      className={`lf-library ${compact ? "is-compact" : ""}`}
      aria-label={title}
    >
      <header className="lf-heading">
        <span className="lf-heading-icon">
          <HardDrive size={18} />
        </span>
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <span>{documents.length} 份</span>
      </header>
      <PendingUploadNotice task={uploadTask} onNotify={onNotify}/>
      {children}
      {onPathChange && (
        <label className="lf-path">
          <span>
            电脑文件夹路径 <small>来源记录</small>
          </span>
          <input
            value={sourcePath}
            onChange={(event) => onPathChange(event.target.value)}
            placeholder="例如 D:\\设计资料\\产品A"
          />
          <small>
            路径用于记录位置。首次读取请点“选择文件夹”并选择对应目录，浏览器不能仅凭路径访问磁盘。
          </small>
        </label>
      )}
      <div className="lf-actions">
        <button disabled={busy} onClick={() => input.current?.click()}>
          <Plus size={14} />
          {uploadLabel}
        </button>
        <button disabled={busy} onClick={() => directory(false)}>
          <FolderOpen size={14} />
          {supportsDirectoryPicker() ? "选择文件夹" : "上传文件夹"}
        </button>
        {directoryName && (
          <button disabled={busy} onClick={() => directory(true)}>
            <RefreshCw size={13} />
            重新读取
          </button>
        )}
        {busy && (
          <span>
            <Loader2 size={14} className="lf-spin" />
            保存原文件…
          </span>
        )}
      </div>
      {directoryName && (
        <p className="lf-directory">
          <Check size={12} />
          已选择目录：{directoryName}
          <span>权限失效时需重新授权；重新读取会保留旧版本。</span>
        </p>
      )}
      <input
        ref={input}
        hidden
        type="file"
        multiple
        accept={accept}
        aria-label={uploadLabel === "添加文件" ? "添加本地资料文件" : uploadLabel}
        onChange={(event) => {
          upload(Array.from(event.target.files || []));
          event.target.value = "";
        }}
      />
      <input
        ref={folderInput}
        hidden
        type="file"
        multiple
        {...{ webkitdirectory: "", directory: "" }}
        aria-label="上传本地文件夹"
        onChange={(event) => {
          upload(Array.from(event.target.files || []));
          event.target.value = "";
        }}
      />
      {feedback && (
        <p className="lf-feedback" role="status">
          {feedback}
        </p>
      )}
      {removed && removed.scope === scopeKey && (
        <div className="management-actions">
          <span className="lifecycle-note">已移除 {removed.doc.name}</span>
          <button
            className="button secondary"
            onClick={() => {
              const current = latest.current;
              if (current.scopeKey !== removed.scope) return;
              if (!current.documents.some((doc) => doc.id === removed.doc.id)) {
                const restored = [...current.documents];
                restored.splice(
                  Math.min(removed.index, restored.length),
                  0,
                  removed.doc,
                );
                current.onDocumentsChange(restored);
              }
              setRemoved(null);
              announce("资料已恢复。");
            }}
          >
            <Undo2 size={13} />
            撤销移除
          </button>
        </div>
      )}
      {!!documents.length && (
        <div className="lf-files">
          {documents.map((doc) => (
            <div className="lf-file" key={doc.id}>
              <FileText size={17} />
              <button className="lf-file-name" onClick={() => setPreview(doc)}>
                <strong>{doc.name}</strong>
                <span>
                  {doc.relativePath && `${doc.relativePath} · `}
                  {(doc.size / 1024).toFixed(1)} KB ·{" "}
                  {doc.storageKey
                    ? "原文件已保存"
                    : doc.status === "demo"
                      ? "演示资料"
                      : "旧记录 · 无本机原文件"}
                </span>
              </button>
              <button
                disabled={!doc.storageKey}
                title={
                  doc.storageKey ? "下载原文件" : "旧记录没有原文件，请重新导入"
                }
                aria-label={`下载 ${doc.name}`}
                onClick={() =>
                  doc.storageKey &&
                  downloadLocalFile(doc.storageKey, doc.name).catch((error) =>
                    announce(error.message),
                  )
                }
              >
                <Download size={14} />
              </button>
              <button
                disabled={busy}
                title="删除资料记录（保留电脑上的源文件）"
                aria-label={`移除 ${doc.name}`}
                onClick={() => {
                  const current = latest.current;
                  setRemoved({
                    doc,
                    index: current.documents.findIndex(
                      (item) => item.id === doc.id,
                    ),
                    scope: scopeKey,
                  });
                  current.onDocumentsChange(
                    current.documents.filter((item) => item.id !== doc.id),
                  );
                  if (preview?.id === doc.id) setPreview(null);
                  announce(
                    "资料记录已移除，可在当前页面撤销。电脑上的源文件保留。",
                  );
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="lf-storage-note">
        原文件保存在当前浏览器的本机资料库，不上传云端。Excel / Word / PPT（xlsx、docx、pptx）单文件 ≤ 256 MB，其他文件 ≤ 50 MB；每次 ≤
        250 份 / 512 MB；清理站点数据会移除本地副本。
      </p>
      {preview && (
        <div className="lf-preview-backdrop" onClick={() => setPreview(null)}>
          <section
            className="lf-preview"
            role="dialog"
            aria-modal="true"
            aria-label={preview.name}
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <h3>{preview.name}</h3>
                <p>
                  {preview.storageKey
                    ? "原文件已保存到本机"
                    : "此记录未保存原文件"}
                </p>
              </div>
              <button
                aria-label="关闭资料预览"
                onClick={() => setPreview(null)}
              >
                <X size={18} />
              </button>
            </header>
            {preview.content !== undefined ? (
              <pre>{preview.content}</pre>
            ) : (
              <div className="lf-preview-empty">
                <FileText size={30} />
                <p>此格式尚未解析文字内容。</p>
                <span>可下载原文件，用电脑中的对应软件打开。</span>
              </div>
            )}
            <footer>
              <button
                disabled={!preview.storageKey}
                onClick={() =>
                  preview.storageKey &&
                  downloadLocalFile(preview.storageKey, preview.name).catch(
                    (error) => announce(error.message),
                  )
                }
              >
                <Download size={14} />
                下载原文件
              </button>
              <button onClick={() => setPreview(null)}>关闭</button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}
