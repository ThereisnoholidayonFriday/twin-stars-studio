import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, Download, FileText, FolderPlus, Grid2X2, ImagePlus, Pencil, Search, X } from 'lucide-react';
import type { Asset, DocumentAsset, Project } from '../types';
import { activeAssets } from '../lifecycle';
import { projectFolders, linkedFolderPatch } from '../projectResources';
import { importProjectFolders } from '../projectFolderImport';
import { materialImageKind, materialSource, projectMaterialDocuments } from '../projectMaterials';
import { downloadLocalFile } from '../localLibrary';
import { saveOriginalImage } from '../imageDownloads';
import { useImageThumbnail } from './useImageThumbnail';
import { searchMaterials } from '../materialSearch';
import './ProjectMaterials.css';

const PAGE_SIZE = 60;
function MaterialThumbnail({ asset }: { asset: Asset }) {
  const thumbnail = useImageThumbnail(asset.url, true);
  return thumbnail ? <img src={thumbnail} alt={asset.name} loading="lazy" decoding="async" /> : <span className="project-materials-thumbnail-placeholder" aria-hidden="true" />;
}

export default function ProjectMaterials({ project, getProject, onChange, onClose, onReference, onCanvas, onEdit, onManageFolders, busy = false }: {
  project: Project; getProject: () => Project; onChange: (patch: Partial<Project>) => void;
  onClose: () => void; onReference: (images: Asset[], documents: DocumentAsset[]) => void;
  onCanvas: (asset: Asset) => void; onEdit: (asset: Asset) => void; onManageFolders: () => void; busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), importing = useRef(false), initial = useRef(false);
  const pendingFolders = useRef(new Set<string>()), refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [tab, setTab] = useState<'images' | 'documents'>('images');
  const [query, setQuery] = useState(''), [page, setPage] = useState(0);
  const [selectedImages, setSelectedImages] = useState<string[]>([]), [selectedDocuments, setSelectedDocuments] = useState<string[]>([]);
  const [preview, setPreview] = useState<Asset | DocumentAsset>();
  const [loading, setLoading] = useState(false), [progress, setProgress] = useState(''), [error, setError] = useState('');
  const [saving, setSaving] = useState(false), [warnings, setWarnings] = useState<string[]>([]);
  const images = useMemo(() => activeAssets(project), [project.assets]);
  const documents = useMemo(() => projectMaterialDocuments(project), [project.documents, project.brandDocuments, project.brandFontDocuments, project.brandLogoDocuments, project.researchDocuments]);
  const folders = projectFolders(project);
  const term = useDeferredValue(query.trim().toLocaleLowerCase());
  const [matches, setMatches] = useState<{ items: (Asset | DocumentAsset)[]; term: string; source: (Asset | DocumentAsset)[] }>();
  const source = tab === 'images' ? images : documents;
  const searching = !!term && (matches?.term !== term || matches.source !== source);
  useEffect(() => {
    const controller = new AbortController();
    if (term) void searchMaterials<Asset | DocumentAsset>(source, term, controller.signal).then(items => {
      if (!controller.signal.aborted) setMatches({ items, term, source });
    }).catch(() => {});
    return () => controller.abort();
  }, [source, term]);
  const shownImages = !term ? images : !searching && tab === 'images' ? matches!.items as Asset[] : [];
  const shownDocuments = !term ? documents : !searching && tab === 'documents' ? matches!.items as DocumentAsset[] : [];
  const count = tab === 'images' ? shownImages.length : shownDocuments.length;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(count / PAGE_SIZE) - 1));
  const chosenImages = images.filter(item => selectedImages.includes(item.id));
  const chosenDocuments = documents.filter(item => selectedDocuments.includes(item.id) && item.content?.trim());
  const selectionCount = chosenImages.length + chosenDocuments.length;
  const toggle = (id: string, kind: 'images' | 'documents') => {
    (kind === 'images' ? setSelectedImages : setSelectedDocuments)(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  };
  function scheduleRefresh(folderId?: string) {
    if (folderId) pendingFolders.current.add(folderId);
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = undefined;
      if (!alive.current || importing.current || !pendingFolders.current.size) return;
      const ids = [...pendingFolders.current]; pendingFolders.current.clear();
      void synchronize(ids, true);
    }, 150);
  }
  async function synchronize(folderIds?: string[], cachedOnly = false) {
    if (importing.current) { if (cachedOnly) for (const id of folderIds || []) pendingFolders.current.add(id); return; }
    importing.current = true; setLoading(true); setError('');
    const scope = project.id;
    try {
      const result = await importProjectFolders(getProject, patch => { if (getProject().id === scope) onChange(patch); }, message => { if (alive.current) setProgress(message); }, folderIds, { cachedOnly });
      if (alive.current) { setWarnings(result.report.warnings); setProgress(result.report.failed ? '部分资料尚未载入，已保存的内容可直接使用。' : result.report.pending ? '后台正在读取资料，已保存的素材可先选用。' : result.report.files ? '资料已就绪' : ''); }
    } catch (cause) { if (alive.current) setError((cause as Error).message); }
    finally { importing.current = false; if (alive.current) { setLoading(false); if (pendingFolders.current.size) scheduleRefresh(); } }
  }
  async function linkFolder() {
    if (loading || busy) return;
    setError('');
    try {
      const result = await window.studioDesktop?.folder?.choose(undefined, project.id);
      if (!result) throw new Error('请使用桌面安装版关联文件夹。');
      if (!result.ok) { if (!result.cancelled) throw new Error(result.error); return; }
      if (!result.folder || getProject().id !== project.id) return;
      const patch = linkedFolderPatch(getProject(), result.folder);
      onChange(patch);
      await synchronize([result.folder.id]);
    } catch (cause) { if (alive.current) setError((cause as Error).message); }
  }
  async function download(item: Asset | DocumentAsset) {
    if (saving) return;
    setSaving(true); setError('');
    try {
      if ('url' in item) await saveOriginalImage(item.url, item.name);
      else if (item.storageKey) await downloadLocalFile(item.storageKey, item.name);
      else throw new Error('原文件尚未保存，请更新关联资料后重试。');
    } catch (cause) { if (alive.current) setError((cause as Error).message); }
    finally { if (alive.current) setSaving(false); }
  }
  useEffect(() => {
    alive.current = true; dialog.current?.showModal();
    const unsubscribe = window.studioDesktop?.services?.onEvent(event => {
      if (alive.current && event.service === 'materials' && projectFolders(getProject()).some(folder => folder.id === event.id)) scheduleRefresh(event.id);
    });
    if (!initial.current) {
      initial.current = true;
      if (projectFolders(getProject()).length && window.studioDesktop?.services) void synchronize(undefined, true);
    }
    return () => { alive.current = false; unsubscribe?.(); if (refreshTimer.current) clearTimeout(refreshTimer.current); pendingFolders.current.clear(); };
  }, []);
  useEffect(() => { setPage(0); }, [query, tab]);
  return createPortal(<dialog ref={dialog} className="project-materials-dialog" aria-label="项目素材" onClose={onClose} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => event.stopPropagation()}>
    <header className="project-materials-header">
      <div><h2>项目素材</h2><p>选择已有图片和资料，直接引用、编辑或打开画布。</p></div>
      <button type="button" aria-label="关闭项目素材" onClick={onClose}><X size={20} /></button>
    </header>
    {preview ? <>
      <div className="project-materials-preview-heading"><button type="button" onClick={() => setPreview(undefined)}><ArrowLeft size={16} />返回素材</button><strong>{preview.name}</strong></div>
      <div className="project-materials-preview">{'url' in preview ? <img src={preview.url} alt={preview.name} /> : <pre>{preview.content?.trim() || '此文件没有可预览的正文；原文件已保留，可下载使用。'}</pre>}</div>
      <details className="project-materials-source"><summary>来源与文件信息</summary><p>{materialSource(preview)}</p>{'url' in preview && <p>{materialImageKind(preview)} · {preview.width} × {preview.height} · 版本 {preview.version}</p>}</details>
      <footer className="project-materials-footer">
        <button type="button" disabled={saving} onClick={() => void download(preview)}><Download size={16} />保存原文件</button>
        {'url' in preview ? <><button type="button" disabled={busy} onClick={() => { onEdit(preview); onClose(); }}><Pencil size={16} />编辑</button><button type="button" disabled={busy} onClick={() => { onCanvas(preview); onClose(); }}><Grid2X2 size={16} />在画布打开</button><button type="button" className="material-primary" disabled={busy} onClick={() => { onReference([preview], []); onClose(); }}><ImagePlus size={16} />用于本轮对话</button></> : <button type="button" className="material-primary" disabled={busy || !preview.content?.trim()} onClick={() => { onReference([], [preview]); onClose(); }}><FileText size={16} />用于本轮对话</button>}
      </footer>
    </> : <>
      <div className="project-materials-toolbar">
        <div className="project-materials-tabs" role="tablist" aria-label="素材类型"><button type="button" role="tab" aria-selected={tab === 'images'} onClick={() => setTab('images')}>图片 · {images.length}</button><button type="button" role="tab" aria-selected={tab === 'documents'} onClick={() => setTab('documents')}>文档 · {documents.length}</button></div>
        <label className="project-materials-search"><Search size={16} /><input aria-label="搜索项目素材" placeholder="搜索名称、来源或文档正文" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type="button" aria-label="关联文件夹" disabled={loading || busy} onClick={() => void linkFolder()}><FolderPlus size={16} />关联文件夹</button>
      </div>
      <div className="project-materials-content" aria-busy={searching}>
        {tab === 'images' ? <div className="project-materials-grid">{shownImages.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(asset => <article key={asset.id}>
          <button type="button" className="project-materials-thumbnail" aria-label={`预览${asset.name}`} onClick={() => setPreview(asset)}><MaterialThumbnail asset={asset} /></button>
          <label className="project-materials-select"><input type="checkbox" aria-label={`选择${asset.name}`} checked={selectedImages.includes(asset.id)} onChange={() => toggle(asset.id, 'images')} /><span title={asset.name}>{asset.name}</span>{selectedImages.includes(asset.id) && <Check size={14} />}</label>
          <small title={materialSource(asset)}>{materialImageKind(asset)} · {asset.folderSource?.folderName || '当前项目'}</small>
          <div className="project-materials-item-actions"><button type="button" disabled={busy} onClick={() => { onReference([asset], []); onClose(); }}>引用</button><button type="button" disabled={busy} onClick={() => { onEdit(asset); onClose(); }}>编辑</button><button type="button" disabled={busy} onClick={() => { onCanvas(asset); onClose(); }}>画布</button></div>
        </article>)}</div> : <div className="project-materials-documents">{shownDocuments.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(item => <article key={item.id}><input type="checkbox" aria-label={`选择${item.name}`} disabled={!item.content?.trim()} checked={selectedDocuments.includes(item.id)} onChange={() => toggle(item.id, 'documents')} /><FileText size={22} /><button type="button" className="project-materials-document-title" onClick={() => setPreview(item)}><strong>{item.name}</strong><small>{materialSource(item)}</small></button><button type="button" onClick={() => setPreview(item)}>预览</button><button type="button" disabled={saving || !item.storageKey} onClick={() => void download(item)} aria-label={`保存${item.name}原文件`}><Download size={16} /></button></article>)}</div>}
        {!count && <p className="project-materials-empty">{searching ? '正在搜索资料…' : query ? '没有找到匹配的素材。' : loading ? '正在载入关联资料…' : '关联文件夹或上传资料后，可在这里浏览和选用。'}</p>}
      </div>
      <div className="project-materials-meta"><span>{count ? `${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, count)} / ${count}` : '0 项'}</span>{count > PAGE_SIZE && <div><button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button><button type="button" disabled={(currentPage + 1) * PAGE_SIZE >= count} onClick={() => setPage(currentPage + 1)}>下一页</button></div>}
        {!!folders.length && <details><summary>关联资料 · {folders.length} 个文件夹</summary><div>{folders.map(folder => <p key={folder.id} title={folder.path}>{folder.name}</p>)}<button type="button" disabled={loading || busy} onClick={() => void synchronize()}>更新资料</button><button type="button" disabled={loading} onClick={onManageFolders}>管理关联</button></div></details>}
      </div>
      <footer className="project-materials-footer"><span>已选 {chosenImages.length} 张图片、{chosenDocuments.length} 份文档</span><button type="button" disabled={!selectionCount} onClick={() => { setSelectedImages([]); setSelectedDocuments([]); }}>清空选择</button><button type="button" className="material-primary" disabled={busy || !selectionCount} onClick={() => { onReference(chosenImages, chosenDocuments); onClose(); }}><ImagePlus size={16} />用于本轮对话</button></footer>
    </>}
    {(loading || progress) && <p className="project-materials-status" role="status">{progress || '正在载入资料…'}</p>}
    {error && <p className="project-materials-error" role="alert">{error}</p>}
    {!!warnings.length && <details className="project-materials-source"><summary>资料提示 · {warnings.length}</summary>{warnings.map((warning, index) => <p key={index}>{warning}</p>)}</details>}
  </dialog>, document.body);
}
