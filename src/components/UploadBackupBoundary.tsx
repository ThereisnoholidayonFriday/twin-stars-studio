import { useEffect, useState } from 'react';
import { listPendingLocalDocuments } from '../queuedDocuments';
export default function UploadBackupBoundary({projectId}: {projectId:string; documents?:unknown}) {
  const [count,setCount]=useState<number|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{let live=true;setCount(null);setError('');void listPendingLocalDocuments('project:'+projectId+':documents').then(rows=>{if(live)setCount(rows.length);}).catch(()=>{if(live)setError('暂时无法核对待恢复上传，不能据此确认项目资料完整。');});return()=>{live=false;};},[projectId,retry]);
  return <details className="project-backup-boundary"><summary>交付与项目备份的区别{count !== null ? ` · 上次检查 ${count} 份上传待处理` : ' · 待重新检查'}</summary><p>此数量仅代表上次检查，不随上传实时刷新；上传或恢复后请重新检查。</p><p>成品交付包不是项目完整备份。尚未登记进项目的上传原件可能仅保存在本机资料库，不会自动包含在项目导出包中。</p>{count !== null && count > 0 && <p role="alert">上次检查发现 {count} 份上传待恢复或待登记。请先处理对话中的上传恢复提示，再核对项目资料包内容。</p>}{error && <p role="alert">{error}</p>}<button onClick={()=>setRetry(value=>value+1)}>重新检查待处理上传</button></details>;
}
