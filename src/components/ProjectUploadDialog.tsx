import { useEffect, useRef } from 'react';
import { FileText, FolderOpen, Image, Images, X } from 'lucide-react';
import type { MaterialRole, Project } from '../types';

const roles: [MaterialRole, string, string][] = [
  ['product', '产品图', '识别产品外形、结构与细节'],
  ['requirements', '图需文档', '图片数量、尺寸与准确文案'],
  ['training', '培训文件', '产品知识与制作要求'],
  ['reference', '参考图', '构图、风格与场景参考'],
  ['custom', '自定义资料', '其他补充资料（可选）'],
];

export default function ProjectUploadDialog({ project, busy, onUpload, onFolder, onMaterials, onAssetFolders, onClose }: {
  project: Project; busy: boolean; onUpload: (role: MaterialRole) => void;
  onFolder: () => void; onMaterials: () => void; onAssetFolders?: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { dialog.current?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={dialog} className="project-upload-dialog" aria-labelledby="project-upload-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <header><div><h2 id="project-upload-title">上传 / 关联</h2><p>添加到「{project.name}」，准备好后在对话中提交任务。</p></div><button className="icon-button" aria-label="关闭上传与关联" onClick={onClose}><X size={20}/></button></header>
    <div className="project-upload-roles">{roles.map(([role, label, description]) => <button key={role} disabled={busy} onClick={() => onUpload(role)}>
      {role === 'product' || role === 'reference' ? <Image size={20}/> : <FileText size={20}/>}
      <span><strong>{label}</strong><small>{description}</small></span><span aria-hidden="true">＋</span>
    </button>)}</div>
    <div className="project-upload-sources">
      <button disabled={busy} onClick={() => { onClose(); onFolder(); }}><FolderOpen size={18}/><span>关联本地文件夹<small>使用已有资料路径</small></span></button>
      <button onClick={() => { onClose(); onMaterials(); }}><Images size={18}/><span>选用项目素材<small>查看、预览与引用已有文件</small></span></button>
      {onAssetFolders && <button onClick={() => { onClose(); onAssetFolders(); }}><FolderOpen size={18}/><span>从资产库关联<small>复用公共资产文件夹</small></span></button>}
    </div>
    <footer>上传与关联只添加资料，不会发起模型调用。</footer>
  </dialog>;
}
