import type {Asset} from './types';
export function deliverableAssetIds(run:any,assets:Asset[]):string[]{
  if(run?.status!=='complete'||run.deliveryInfo?.status!=='complete'||run.deliveryInfo.stale)return [];
  return assets.filter(a=>(run.assetTasks||[]).some((row:any)=>a.id===`skill-${row.attemptId}`&&row.sha256&&a.runImage?.runId===run.id&&a.runImage?.sha256===row.sha256&&row.reviewed&&row.deliverable&&row.inScope&&run.deliveryInfo.assetIds?.includes(row.assetId))).map(a=>a.id);
}
