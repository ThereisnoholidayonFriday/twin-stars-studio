import type { StudioState } from '../types';
import { folderReferenceImpact } from '../assetFolderVersions';

export default function AssetFolderVersionDetails({ state, projectId, folderId, onUpdateVersion }: { state: StudioState; projectId: string; folderId: string; onUpdateVersion?: (folderId: string) => void }) {
  const project = state.projects.find(item => item.id === projectId);
  if (!project) return <p className="lifecycle-note">选择当前项目后可查看固定版本与更新影响。</p>;
  const impact = folderReferenceImpact(state, project, folderId), reference = impact.reference;
  const history = project.assetFolderReferences?.filter(item => item.folderId === folderId) || [];
  return <div className="asset-folder-version">
    <p>{reference ? `${project.name} · 固定版本 ${history.length} · ${reference.members.length} 张 · ${new Date(reference.createdAt).toLocaleString()}` : `${project.name} · 尚未固定文件夹版本，首次关联会保存当前成员与版本。`}</p>
    {!!impact.unavailable.length && <p role="alert">项目副本不可用：{impact.unavailable.map(item => item.name).join('、')}。请在项目素材恢复，或核对新版后采用；不会自动替换旧引用。</p>}
    {(reference || project.linkedAssetFolderIds?.includes(folderId)) && <details><summary>{impact.changed ? `查看新版差异：新增 ${impact.added.length} · 更新 ${impact.updated.length} · 移出 ${impact.removed.length}` : '查看当前版本与历史'}</summary>
      {impact.changed && <ul>{impact.added.map(item => <li key={`add-${item.id}`}>新增：{item.name} · v{item.version}</li>)}{impact.updated.map(item => <li key={`update-${item.id}`}>更新：{item.name} · v{item.version}</li>)}{impact.removed.map(item => <li key={`remove-${item.sharedAssetId}`}>移出当前文件夹：{item.name} · 项目旧副本继续保留</li>)}</ul>}
      <p>采用新版只影响此项目之后的文件夹调用；已有图片、画布节点、对话和历史快照保留，不自动重新生成。</p>
      {onUpdateVersion && (impact.changed || impact.unavailable.length > 0 || !reference) && <button className="button secondary" type="button" disabled={!impact.latest.length} onClick={() => onUpdateVersion(folderId)}>确认采用当前 {impact.latest.length} 张的新版本</button>}
      <ol>{history.map((item, index) => <li key={item.id}>版本 {index + 1} · {item.members.length} 张 · {new Date(item.createdAt).toLocaleString()}<details><summary>成员版本</summary>{item.members.map(member => <p key={member.projectAssetId}>{member.name} · v{member.version}</p>)}</details></li>)}</ol>
    </details>}
  </div>;
}
