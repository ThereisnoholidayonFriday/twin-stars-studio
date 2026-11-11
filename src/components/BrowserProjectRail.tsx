import { ChevronRight, Folder, Images, Plus, Settings2, X } from 'lucide-react';
import type { Asset, ModelConfig, Project } from '../types';
import { projectFolders } from '../projectResources';
import ProjectMembers from './ProjectMembers';

export default function BrowserProjectRail({ project, models, references, busy, onChange, onModels, onMaterials, onFolders, onUpload, onPreview, onOptions, onBrand, onClose, mode = 'workbench' }: {
  project: Project; models: ModelConfig[]; references: Asset[]; busy: boolean;
  onChange: (patch: Partial<Project>) => void; onModels: () => void; onMaterials: () => void;
  onFolders: () => void; onUpload: () => void; onPreview: (asset: Asset) => void;
  onOptions: () => void; onBrand?: () => void; onClose: () => void;
  mode?: 'workbench' | 'canvas';
}) {
  const folders = projectFolders(project);
  return <aside className="browser-project-rail" aria-label="项目资料">
    <header><h2>项目资料</h2><button className="icon-button" aria-label="收起项目资料" onClick={onClose}><X size={17}/></button></header>
    <section><h3>关联文件夹</h3>
      {folders.length ? folders.map(folder => <button className="browser-rail-row" key={folder.id} onClick={onFolders}>
        <Folder size={19}/><span><strong>{folder.name || folder.path.split(/[\\/]/).pop()}</strong><small>已关联 · 查看资料</small></span><ChevronRight size={16}/>
      </button>) : <button className="browser-rail-row" onClick={onUpload}><Folder size={19}/><span><strong>添加项目资料</strong><small>上传文件或关联文件夹</small></span><ChevronRight size={16}/></button>}
    </section>
    <section><h3>{mode === 'canvas' ? '画布参考' : '本次参考'}</h3>
      {references.length ? references.map(asset => <button className="browser-rail-row" key={asset.id} onClick={() => onPreview(asset)}>
        <img src={asset.url} alt=""/><span><strong>{asset.name}</strong><small>{asset.width} × {asset.height}</small></span>
      </button>) : <p className="browser-rail-empty">{mode === 'canvas' ? '从项目素材中添加画布参考图。' : '从项目素材中选择本次对话的参考。'}</p>}
      <button className="browser-rail-link" onClick={onMaterials}><Plus size={18}/>添加参考</button>
    </section>
    <section className="browser-rail-members"><h2>项目成员</h2>
      <ProjectMembers project={project} models={models} disabled={busy} hideResources onChange={onChange} onSettings={onModels}/>
    </section>
    <section><h3>品牌规范</h3><button className="browser-rail-row" onClick={onBrand}>
      <span className="browser-rail-monogram">{project.brand?.slice(0,1) || 'B'}</span><span><strong>{project.brand || '关联品牌规范'}</strong><small>{project.brand ? '查看品牌要求' : '整理品牌资料与视觉规范'}</small></span><ChevronRight size={16}/>
    </button></section>
    <footer><button className="browser-rail-link" onClick={onOptions}><Settings2 size={18}/>{mode === 'canvas' ? '画布设置' : '项目设置'}</button><button className="browser-rail-link" onClick={onMaterials}><Images size={18}/>全部项目素材</button></footer>
  </aside>;
}
