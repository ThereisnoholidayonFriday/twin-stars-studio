import {it,expect} from 'vitest';
import {deliverableAssetIds} from './deliverableAssets';
import type {Asset} from './types';
it('classifies only current reviewed independent assets in a completed delivery, never samples or stale versions',()=>{
  const assets=['current','old','preview','source'].map(id=>({id:'skill-'+id,status:'approved',runImage:{runId:'R',attemptId:id,sha256:'hash'}} as Asset));
  const row={attemptId:'current',assetId:'D1-A',sha256:'hash',reviewed:true,deliverable:true,inScope:true};
  const run={id:'R',status:'complete',deliveryInfo:{status:'complete',assetIds:['D1-A'],stale:false},assetTasks:[row,{...row,attemptId:'preview',deliverable:false}]};
  expect(deliverableAssetIds(run,assets)).toEqual(['skill-current']);
  expect(deliverableAssetIds({...run,assetTasks:[{...row,sha256:'changed'}]},assets)).toEqual([]);
  expect(deliverableAssetIds(run,assets.map(a=>({...a,runImage:undefined})))).toEqual([]);
  for(const patch of [{status:'waiting'},{deliveryInfo:{...run.deliveryInfo,stale:true}},{deliveryInfo:{...run.deliveryInfo,status:'delivered_unreviewed'}},{assetTasks:[{...row,reviewed:false}]}])expect(deliverableAssetIds({...run,...patch},assets)).toEqual([]);
});
