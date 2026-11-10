import {useEffect,useState} from 'react';
import {studioCall} from '../studioServices';
import {RunImagePreview} from './RunDeliverables';
export default function SourceConfirmation({run,disabled,perform}:{run:any;disabled:boolean;perform:(action:string,value:any)=>Promise<unknown>}){
  const rows=(run.assets||[]).filter((a:any)=>a.inScope&&a.reviewed&&run.sourceAssetIds?.includes(a.assetId));
  return <section className="source-confirmations"><h3>确认源文件图片与后处理范围</h3><p>本地 Photoshop 组装采用已有分层素材，额外生图预算为 0 次；缺少素材或 Photoshop 验证时保留待办。</p>{rows.map((asset:any)=><SourceAsset key={asset.assetId+asset.attemptId+run.waiting.version} run={run} asset={asset} disabled={disabled} perform={perform}/>)}{!rows.length&&<p>当前没有可确认的源文件图片，请先完成所选范围的独立终检。</p>}</section>;
}
function SourceAsset({run,asset,disabled,perform}:{run:any;asset:any;disabled:boolean;perform:(action:string,value:any)=>Promise<unknown>}){
  const [url,setUrl]=useState(''),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>{let live=true;void studioCall('runs.image',{id:run.id,assetId:asset.assetId,attemptId:asset.attemptId}).then(value=>{if(live)setUrl(value);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[run.id,asset.assetId,asset.attemptId]);
  return <article className="source-confirmation"><h4>{asset.assetId} · {run.settings.source_export.formats.join(' / ').toUpperCase()}</h4>{url&&<img src={url} alt={asset.assetId+' 当前源文件候选图'} onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setError('图片未成功显示');}}/>}<RunImagePreview runId={run.id} asset={asset}/><label><input type="checkbox" disabled={disabled||!loaded||busy} checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>接受这张当前图片用于源文件制作</label><small>版本 {asset.attemptId} · SHA-256 {asset.sha256}</small><button className="button primary" disabled={disabled||busy||!loaded||!accepted} onClick={async()=>{setBusy(true);try{await perform('runs.source',{assetId:asset.assetId,maxCalls:0,expected:{waitingVersion:run.waiting.version,attemptId:asset.attemptId,sha256:asset.sha256}});}finally{setBusy(false);}}}>确认当前版本与 0 次预算，选择分层清单</button>{error&&<p role="alert">{error}</p>}</article>;
}
