import { runProjectVisualQueue } from '../projectVisualQueue';
import VisualReadingControls from './VisualReadingControls';
import { applyVisualReading, observeProjectImage, visualReadingLabel, visualConsentIdentity, mergeVisualPreview, verifyProjectVisualReadings } from '../projectVisualReading';
import { commitWorkspaceChange } from '../workspaceCommit';
import { studioCall } from '../studioServices';
import { applyDocumentReading, pendingDocumentReading, readableDocument, documentReadingLabel } from '../projectDocumentReading';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, Download, FileText, FolderPlus, Grid2X2, ImagePlus, Pencil, Search } from 'lucide-react';
import type { Asset, DocumentAsset, MaterialRole, Project, ModelConfig } from '../types';
import { activeAssets } from '../lifecycle';
import { projectFolders, linkedFolderPatch } from '../projectResources';
import { importProjectFolders } from '../projectFolderImport';
import { materialImageKind, materialSource, projectMaterialDocuments } from '../projectMaterials';
import { downloadLocalFile, rereadLocalDocument } from '../localLibrary';
import { saveOriginalImage } from '../imageDownloads';
import { useImageThumbnail } from './useImageThumbnail';
import { searchMaterials } from '../materialSearch';
import './ProjectMaterials.css';
import { materialCategories, materialCategory, type MaterialCategory } from '../materialClassification';
import { initialState } from '../data';
import AssetExportStatus, { useAssetExport } from './AssetExportStatus';

type MaterialsView = { tab: 'all' | 'images' | 'documents'; category?: MaterialCategory; query: string; page: number; images: string[]; documents: string[]; scroll: number };
const viewStates = new Map<string, MaterialsView>();

const PAGE_SIZE = 60;
const roles = [['product','产品图'],['requirements','图需文档'],['training','培训文件'],['reference','风格 / 场景参考'],['custom','自定义资料']] as const;
function MaterialPurpose({item,project,onChange}:{item:Asset|DocumentAsset;project:Project;onChange:(role?:MaterialRole)=>void}) { return <label className="material-purpose">资料用途<select aria-label={item.name+'的资料用途'} value={item.materialRole||''} onChange={e=>onChange(e.target.value as MaterialRole||undefined)}><option value="">自动 · {materialCategories.find(([id])=>id===materialCategory({...item,materialRole:undefined},project))?.[1]}</option>{roles.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>; }
function MaterialThumbnail({ asset }: { asset: Asset }) {
  const thumbnail = useImageThumbnail(asset.url, true);
  return thumbnail ? <img src={thumbnail} alt={asset.name} loading="lazy" decoding="async" /> : <span className="project-materials-thumbnail-placeholder" aria-hidden="true" />;
}

export default function ProjectMaterials({ project, getProject, onChange, onClose: closePanel, onReference, onCanvas, onEdit, onManageFolders, onCollect, referenceLabel = '用于本轮对话', busy = false, models = [] }: {
  project: Project; getProject: () => Project; onChange: (patch: Partial<Project>) => void;
  onClose: () => void; onReference: (images: Asset[], documents: DocumentAsset[]) => void;
  onCanvas: (asset: Asset) => void; onEdit: (asset: Asset) => void; onManageFolders: () => void; busy?: boolean;
  onImported?: (added: DocumentAsset[], files: File[]) => void | Promise<void>;
  onNotify?: (message: string) => void;
  referenceLabel?: string; models?: ModelConfig[];
  onCollect?: (assets: Asset[]) => void;
}) {
  const purpose = (itemId:string, materialRole?:MaterialRole) => { const current=getProject();const patch:Partial<Project>={assets:current.assets.map(item=>item.id===itemId?{...item,materialRole}:item)};for(const key of ['documents','brandDocuments','brandLogoDocuments','brandFontDocuments','researchDocuments'] as const) if(current[key]) patch[key]=current[key]!.map(item=>item.id===itemId?{...item,materialRole}:item);onChange(patch); };
  const modelsRef=useRef(models);modelsRef.current=models;
  const dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), importing = useRef(false), initial = useRef(false);
  const pendingFolders = useRef(new Set<string>()), refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const remembered = useRef(viewStates.get(project.id));
  const [tab, setTab] = useState<'all' | 'images' | 'documents'>(remembered.current?.tab || 'all');
  const [category, setCategory] = useState<MaterialCategory | undefined>(remembered.current?.category);
  const [query, setQuery] = useState(remembered.current?.query || ''), [page, setPage] = useState(remembered.current?.page || 0);
  const [selectedImages, setSelectedImages] = useState<string[]>(remembered.current?.images || []), [selectedDocuments, setSelectedDocuments] = useState<string[]>(remembered.current?.documents || []);
  const contentRef = useRef<HTMLDivElement>(null), scrollPosition = useRef(remembered.current?.scroll || 0);
  const exportContext = useMemo(() => initialState(), []);
  const exportTask = useAssetExport(exportContext);
  const [preview, setPreview] = useState<Asset | DocumentAsset>();
  const [loading, setLoading] = useState(false), [progress, setProgress] = useState(''), [error, setError] = useState('');
  const [saving, setSaving] = useState(false), [warnings, setWarnings] = useState<string[]>([]);
  const images = useMemo(() => activeAssets(project), [project.assets]);
  const documents = useMemo(() => projectMaterialDocuments(project), [project.documents, project.brandDocuments, project.brandFontDocuments, project.brandLogoDocuments, project.researchDocuments]);
  const folders = projectFolders(project);
  const [,setVisualVerificationEpoch]=useState(0);
  useEffect(()=>{let live=true;void verifyProjectVisualReadings(project).then(()=>{if(live)setVisualVerificationEpoch(value=>value+1);});return()=>{live=false;};},[project.id,project.documents,project.brandDocuments,project.brandLogoDocuments,project.brandFontDocuments,project.researchDocuments]);
  const [rereading, setRereading] = useState(false);
  const stopReading = useRef(false);
  const [visualModelId,setVisualModelId]=useState(''),[visualConfirmation,setVisualConfirmation]=useState('');
  useEffect(()=>{let live=true;setVisualModelId('');void studioCall('settings.get').then(config=>{if(live)setVisualModelId(project.coordinator?.visionModelId || config.visionModelId || '');}).catch(()=>{});return()=>{live=false;};},[project.id,project.coordinator?.visionModelId]);
  const visualModel=models.find(model=>model.id===visualModelId && project.participantModelIds?.includes(model.id) && model.capabilities.includes('vision'));
  const visualAbort=useRef<AbortController | undefined>(undefined);
  const onClose=()=>{visualAbort.current?.abort();alive.current=false;closePanel();};
  const [visualRunning,setVisualRunning]=useState(false);
  const previewRef=useRef(preview);previewRef.current=preview;
  useEffect(()=>()=>visualAbort.current?.abort(),[project.id]);
  const visualIdentity=visualConsentIdentity(project.id,preview && !('url' in preview)?preview:undefined,visualModel);
  useEffect(()=>setVisualConfirmation(''),[visualIdentity]);
  const visualConfirmed=visualConfirmation===visualIdentity;
  const setVisualConfirmed=(value:boolean)=>setVisualConfirmation(value?visualIdentity:'');
  async function readVisual(source:DocumentAsset){
    if(importing.current || loading || busy || !visualConfirmed || !visualModel)return;
    const snapshot=getProject();if(snapshot.id!==project.id || visualConsentIdentity(snapshot.id,source,visualModel)!==visualConfirmation)return;
    const consent=visualConfirmation;
    importing.current=true;setLoading(true);setVisualConfirmed(false);setError('');
    const controller=new AbortController();visualAbort.current=controller;setVisualRunning(true);
    const isCurrent=()=>{
      const current=getProject(),document=projectMaterialDocuments(current).find(d=>d.id===source.id);
      const model=modelsRef.current.find(m=>m.id===visualModel.id && current.participantModelIds?.includes(m.id) && m.capabilities.includes('vision'));
      const shown=previewRef.current;
      return alive.current && current.id===snapshot.id && shown?.id===source.id && !('url' in shown) &&
        (!current.coordinator?.visionModelId || current.coordinator.visionModelId===visualModel.id) &&
        visualConsentIdentity(current.id,document,model)===consent;
    };
    try{
      const outcome=await runProjectVisualQueue({key:JSON.stringify([snapshot.id,source.id]),projectId:snapshot.id,documentId:source.id,
        getDocument:()=>projectMaterialDocuments(getProject()).find(d=>d.id===source.id),isCurrent,signal:controller.signal,
        observe:(document,canDispatch)=>observeProjectImage(getProject(),document,modelsRef.current,visualModel.id,canDispatch),
        commit:async(document,result)=>{
          if(!isCurrent())return false;
          const patch=applyVisualReading(getProject(),document,result);if(!patch)return false;
          await commitWorkspaceChange(()=>onChange(patch));
          if(alive.current && getProject().id===snapshot.id){setProgress('已保存视觉单元 '+result.readCount+'/'+result.imageCount+'；仅代表本次覆盖范围，不是事实核验。');setPreview(current=>mergeVisualPreview(current,document,result));}
          return true;
        }});
      if(alive.current && getProject().id===snapshot.id)setProgress(outcome.reason);
    }catch(cause){if(alive.current && getProject().id===snapshot.id)setError((cause as Error).message);}
    finally{importing.current=false;if(alive.current){setLoading(false);setVisualRunning(false);}if(visualAbort.current===controller)visualAbort.current=undefined;}
  }

  const unreadCount = pendingDocumentReading(project).length;
  const term = useDeferredValue(query.trim().toLocaleLowerCase());
  const [matches, setMatches] = useState<{ items: (Asset | DocumentAsset)[]; term: string; source: (Asset | DocumentAsset)[] }>();
  const allMaterials = useMemo(() => [...images, ...documents], [images, documents]);
  const source = useMemo(() => (tab === 'images' ? images : tab === 'documents' ? documents : allMaterials).filter(item => !category || materialCategory(item, project) === category), [images, documents, allMaterials, tab, category, project.linkedFolders, project.linkedFolder]);
  const searching = !!term && (matches?.term !== term || matches.source !== source);
  useEffect(() => {
    const controller = new AbortController();
    if (term) void searchMaterials<Asset | DocumentAsset>(source, term, controller.signal).then(items => {
      if (!controller.signal.aborted) setMatches({ items, term, source });
    }).catch(() => {});
    return () => controller.abort();
  }, [source, term]);
  const shown = !term ? source : !searching ? matches!.items : [];
  const shownImages = shown.filter((item): item is Asset => 'url' in item);
  const shownDocuments = shown.filter((item): item is DocumentAsset => !('url' in item));
  const count = shown.length;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(count / PAGE_SIZE) - 1));
  const pageItems = shown.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const chosenImages = images.filter(item => selectedImages.includes(item.id));
  const chosenDocuments = documents.filter(item => selectedDocuments.includes(item.id));
  const referenceDocuments = chosenDocuments.filter(readableDocument);
  const selectionCount = chosenImages.length + chosenDocuments.length;
  useEffect(() => {
    viewStates.set(project.id, { tab, category, query, page, images: selectedImages, documents: selectedDocuments, scroll: scrollPosition.current });
    if (viewStates.size > 30) viewStates.delete(viewStates.keys().next().value!);
  }, [project.id, tab, category, query, page, selectedImages, selectedDocuments]);
  useLayoutEffect(() => { if (!preview && contentRef.current) contentRef.current.scrollTop = scrollPosition.current; }, [preview]);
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
  async function rereadDocuments(items?: DocumentAsset[]) {
    if (importing.current || loading || busy) return;
    const scope = project.id;
    const sources = items || pendingDocumentReading(getProject());
    if (!sources.length) return;
    importing.current = true; stopReading.current = false;
    setLoading(true); setRereading(true); setError(''); setWarnings([]);
    let updated = 0, failed = 0;
    const notes: string[] = [];
    try {
      for (const source of sources) {
        if (!alive.current || getProject().id !== scope || stopReading.current) break;
        setProgress('正在从已保存原件补读：' + source.name + '（' + (updated + failed + 1) + '/' + sources.length + '）');
        try {
          const result = await rereadLocalDocument(source);
          if (!alive.current || getProject().id !== scope) break;
          const patch = applyDocumentReading(getProject(), scope, source, result);
          if (!patch) { failed++; notes.push(source.name + '：来源已更新或移除，旧解析结果未覆盖当前资料。'); continue; }
          onChange(patch);
          if (preview && preview.id === source.id) setPreview(result);
          if (result.reading?.state === 'text-extracted') updated++; else failed++;
          notes.push(...(result.reading?.warnings || []).map(warning => source.name + '：' + warning));
        } catch (cause) { failed++; notes.push(source.name + '：' + (cause as Error).message); }
        if (alive.current) setWarnings([...notes]);
      }
      if (alive.current) setProgress((stopReading.current ? '已停止后续补读。' : '本轮补读结束。') + updated + ' 份文字解析成功，' + failed + ' 份仍需处理。原件保留；文字解析不代表已理解图片。');
    } finally {
      importing.current = false;
      if (alive.current) { setLoading(false); setRereading(false); if (pendingFolders.current.size) scheduleRefresh(); }
    }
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
  const firstFilter = useRef(true);
  useEffect(() => { if (firstFilter.current) { firstFilter.current = false; return; } setPage(0); scrollPosition.current = 0; if (contentRef.current) contentRef.current.scrollTop = 0; }, [query, tab, category]);
  return createPortal(<dialog ref={dialog} className="project-materials-dialog" aria-label="项目素材" onClose={onClose} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => event.stopPropagation()}>
    <header className="project-materials-header">
      <div><h2>项目素材</h2><p>资料自动分类，可直接引用、编辑或打开画布。</p></div>
      <button type="button" aria-label="返回项目" onClick={onClose}><ArrowLeft size={16} />返回项目</button>
    </header>
    {preview ? <>
      <div className="project-materials-preview-heading"><button type="button" onClick={() => setPreview(undefined)}><ArrowLeft size={16} />返回素材</button><strong>{preview.name}</strong></div>
      <div className="project-materials-preview">{'url' in preview ? <img src={preview.url} alt={preview.name} /> : <pre>{preview.content?.trim() || '此文件没有可预览的正文；原文件已保留，可下载使用。'}</pre>}</div>
      <details className="project-materials-source" open><summary>来源、版本与引用</summary><p>{materialSource(preview)}</p>{!('url' in preview) && <><p>{documentReadingLabel(preview)}</p>{preview.reading?.warnings.map((warning, index) => <p key={index}>{warning}</p>)}</>}{'url' in preview && <><p>{materialImageKind(preview)} · {preview.width} × {preview.height} · 版本 {preview.version}</p><p>当前项目：{project.name}{preview.sharedAssetId ? ' · 来自公共资产库的独立副本' : ''}</p>{project.assetFolderReferences?.filter(ref => ref.members.some(member => member.projectAssetId === preview.id)).map(ref => <p key={ref.id}>固定文件夹版本：{ref.folderName} · {new Date(ref.createdAt).toLocaleString()}</p>)}</>}</details>
      <footer className="project-materials-footer">
        {!('url' in preview) && <button type="button" disabled={loading || busy} onClick={() => void rereadDocuments([preview])}>重新解析原件</button>}
        <button type="button" disabled={saving} onClick={() => void download(preview)}><Download size={16} />保存原文件</button>
        {'url' in preview && onCollect && <button type="button" disabled={busy} onClick={() => onCollect([preview])}>收藏到公共资产库</button>}
        {'url' in preview ? <><button type="button" disabled={busy} onClick={() => { onEdit(preview); onClose(); }}><Pencil size={16} />编辑</button><button type="button" disabled={busy} onClick={() => { onCanvas(preview); onClose(); }}><Grid2X2 size={16} />在画布打开</button><button type="button" className="material-primary" disabled={busy} onClick={() => { onReference([preview], []); onClose(); }}><ImagePlus size={16} />{referenceLabel}</button></> : <button type="button" className="material-primary" disabled={busy || !readableDocument(preview)} onClick={() => { onReference([], [preview]); onClose(); }}><FileText size={16} />{referenceLabel}</button>}
      </footer>
    </> : <>
      <div className="project-materials-toolbar">
        <div className="project-materials-tabs" role="tablist" aria-label="素材类型"><button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>全部</button><button type="button" role="tab" aria-selected={tab === 'images'} onClick={() => setTab('images')}>图片 · {images.length}</button><button type="button" role="tab" aria-selected={tab === 'documents'} onClick={() => setTab('documents')}>文档 · {documents.length}</button></div>
        <label className="project-materials-search"><Search size={16} /><input aria-label="搜索项目素材" placeholder="搜索名称、来源或文档正文" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type="button" disabled={loading || busy || !unreadCount} onClick={() => void rereadDocuments()}>补读未解析资料 · {unreadCount}</button>
        <button type="button" aria-label="关联文件夹" disabled={loading || busy} onClick={() => void linkFolder()}><FolderPlus size={16} />关联文件夹</button>
      </div>
      <div className="project-materials-categories project-materials-tabs" role="tablist" aria-label="资料分类">
        <button type="button" role="tab" aria-selected={!category} onClick={() => setCategory(undefined)}>全部分类</button>
        {materialCategories.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={category === id} onClick={() => { setCategory(id); setTab('all'); }}>{label} · {allMaterials.filter(item => materialCategory(item, project) === id).length}</button>)}
      </div>
      <div className="project-materials-content" ref={contentRef} onScroll={event => { scrollPosition.current = event.currentTarget.scrollTop; const saved = viewStates.get(project.id); if (saved) saved.scroll = scrollPosition.current; }} aria-busy={searching}>
        {tab !== 'documents' && <div className="project-materials-grid">{pageItems.filter((item): item is Asset => 'url' in item).map(asset => <article key={asset.id}>
          <button type="button" className="project-materials-thumbnail" aria-label={`预览${asset.name}`} onClick={() => setPreview(asset)}><MaterialThumbnail asset={asset} /></button>
          <label className="project-materials-select"><input type="checkbox" aria-label={`选择${asset.name}`} checked={selectedImages.includes(asset.id)} onChange={() => toggle(asset.id, 'images')} /><span title={asset.name}>{asset.name}</span>{selectedImages.includes(asset.id) && <Check size={14} />}</label>
          <small title={materialSource(asset)}>{materialImageKind(asset)} · {asset.folderSource?.folderName || '当前项目'}</small>
          <MaterialPurpose project={project} item={asset} onChange={role=>purpose(asset.id,role)}/><div className="project-materials-item-actions"><button type="button" disabled={busy} onClick={() => { onReference([asset], []); onClose(); }}>引用</button><button type="button" disabled={busy} onClick={() => { onEdit(asset); onClose(); }}>编辑</button><button type="button" disabled={busy} onClick={() => { onCanvas(asset); onClose(); }}>画布</button></div>
        </article>)}</div>}{tab !== 'images' && <div className="project-materials-documents">{pageItems.filter((item): item is DocumentAsset => !('url' in item)).map(item => <article key={item.id}><input type="checkbox" aria-label={`选择${item.name}`} checked={selectedDocuments.includes(item.id)} onChange={() => toggle(item.id, 'documents')} /><FileText size={22} /><button type="button" className="project-materials-document-title" onClick={() => setPreview(item)}><strong>{item.name}</strong><small>{materialSource(item)} · {documentReadingLabel(item, project.id)}</small></button><MaterialPurpose project={project} item={item} onChange={role=>purpose(item.id,role)}/><button type="button" onClick={() => setPreview(item)}>预览</button><button type="button" disabled={saving || !item.storageKey} onClick={() => void download(item)} aria-label={`保存${item.name}原文件`}><Download size={16} /></button></article>)}</div>}
        {!count && <p className="project-materials-empty">{searching ? '正在搜索资料…' : query ? '没有找到匹配的素材。' : loading ? '正在载入关联资料…' : '关联文件夹或上传资料后，可在这里浏览和选用。'}</p>}
      </div>
      <div className="project-materials-meta"><span>{count ? `${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, count)} / ${count}` : '0 项'}</span>{count > PAGE_SIZE && <div><button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button><button type="button" disabled={(currentPage + 1) * PAGE_SIZE >= count} onClick={() => setPage(currentPage + 1)}>下一页</button></div>}
        {!!folders.length && <details><summary>关联资料 · {folders.length} 个文件夹</summary><div>{folders.map(folder => <p key={folder.id} title={folder.path}>{folder.name}</p>)}<button type="button" disabled={loading || busy} onClick={() => void synchronize()}>更新资料</button><button type="button" disabled={loading} onClick={onManageFolders}>管理关联</button></div></details>}
      </div>
      <footer className="project-materials-footer"><span>已选 {chosenImages.length} 张图片、{chosenDocuments.length} 份文档</span><button type="button" disabled={!count} onClick={() => { setSelectedImages(shownImages.map(item => item.id)); setSelectedDocuments(shownDocuments.map(item => item.id)); }}>选择当前结果</button><button type="button" disabled={!selectionCount} onClick={() => { setSelectedImages([]); setSelectedDocuments([]); }}>清空选择</button><button type="button" disabled={exportTask.exporting || !selectionCount} onClick={() => void exportTask.start([...chosenImages, ...chosenDocuments], `${project.name}-项目素材`, true)}>导出所选</button><button type="button" disabled={exportTask.exporting || !count} onClick={() => void exportTask.start(shown, `${project.name}-筛选结果`, true)}>导出当前结果</button>{onCollect && <button type="button" disabled={busy || !chosenImages.length} onClick={() => onCollect(chosenImages)}>收藏所选图片</button>}<button type="button" className="material-primary" disabled={busy || !(chosenImages.length + referenceDocuments.length)} onClick={() => { onReference(chosenImages, referenceDocuments); onClose(); }}><ImagePlus size={16} />{referenceLabel}</button></footer>
    </>}
    {rereading && <button type="button" onClick={() => { stopReading.current = true; setProgress("将在当前文件解析结束后停止，已保存的结果保留。"); }}>停止补读</button>}
    {preview && !('url' in preview) && <VisualReadingControls label={visualReadingLabel(project.id,preview)} model={visualModel ? visualModel.name+' · '+visualModel.provider : undefined} confirmed={visualConfirmed} disabled={loading || busy} running={visualRunning} onConfirm={setVisualConfirmed} onStart={()=>void readVisual(preview)} onStop={()=>{visualAbort.current?.abort();setProgress('已请求停止后续单元；在途请求可能已计费，已完成的结果会保留。');}} />}
    <AssetExportStatus task={exportTask} />
    {(loading || progress) && <p className="project-materials-status" role="status">{progress || '正在载入资料…'}</p>}
    {error && <p className="project-materials-error" role="alert">{error}</p>}
    {!!warnings.length && <details className="project-materials-source"><summary>资料提示 · {warnings.length}</summary>{warnings.map((warning, index) => <p key={index}>{warning}</p>)}</details>}
  </dialog>, document.body);
}
