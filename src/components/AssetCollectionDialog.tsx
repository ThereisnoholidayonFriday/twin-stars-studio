import { useEffect, useRef, useState } from 'react';
import type { StudioState } from '../types';
import { collectAssets } from '../assetLibrary';
import { assetFolderCategoryId, assetFolderPath } from '../assetOrganization';
import './AssetCollectionDialog.css';

export default function AssetCollectionDialog({ state, projectId, assetIds, onUpdate, onClose, onNotify }: {
  state: StudioState; projectId: string; assetIds: string[];
  onUpdate: (change: (state: StudioState) => StudioState) => void; onClose: () => void; onNotify: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState(''), [folder, setFolder] = useState(''), [tags, setTags] = useState(''), [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const project = state.projects.find(item => item.id === projectId);
  const assets = project?.assets.filter(item => assetIds.includes(item.id) && !item.deletedAt && !item.archivedAt) || [];
  return <dialog ref={dialog} className="asset-collection-dialog" onCancel={onClose} aria-label="收藏到公共资产库"><form onSubmit={event => {
    event.preventDefault();
    try {
      // Validate synchronously, then apply against the latest state through the owner's updater.
      collectAssets(state, projectId, assetIds, { categoryId: category || undefined, folderId: folder || undefined, tags: tags.split(/[,，、\n]/) });
      onUpdate(current => collectAssets(current, projectId, assetIds, { categoryId: category || undefined, folderId: folder || undefined, tags: tags.split(/[,，、\n]/) }));
      onNotify(`已收藏 ${assets.length} 张图片，来源项目和原图保留。`); onClose();
    } catch (cause) { setError((cause as Error).message); }
  }}><header><h2>收藏到公共资产库</h2><button type="button" onClick={onClose} aria-label="关闭收藏">×</button></header><p>{project?.name} · 已选 {assets.length} 张图片</p><div className="asset-collection-preview">{assets.slice(0, 8).map(asset => <img key={asset.id} src={asset.url} alt={asset.name} />)}</div>
    <label>分类<select value={category} onChange={event => { setCategory(event.target.value); setFolder(''); }}><option value="">未分类</option>{state.assetCategories?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>文件夹<select value={folder} onChange={event => setFolder(event.target.value)}><option value="">未分文件夹</option>{state.assetFolders?.filter(item => (assetFolderCategoryId(state, item.id) || '') === category).map(item => <option key={item.id} value={item.id}>{assetFolderPath(state, item.id)}</option>)}</select></label>
    <label>标签<input value={tags} onChange={event => setTags(event.target.value)} placeholder="用逗号分隔，例如：产品，主图，白色" /></label><small>保留来源项目与素材关系；重复收藏会恢复已有条目并更新整理位置。分类和文件夹可在资产库中管理。</small>{error && <p role="alert">{error}</p>}<footer><button type="button" onClick={onClose}>返回素材</button><button type="submit" disabled={!assets.length}>确认收藏 {assets.length} 张</button></footer></form></dialog>;
}
