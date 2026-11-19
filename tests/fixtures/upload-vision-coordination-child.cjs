const fs=require('node:fs/promises');const path=require('node:path');
const {createUploadVisionCoordination}=require('../../desktop/upload-vision-coordination.cjs');
global.fetch=()=>{throw Error('NETWORK_FORBIDDEN');};
process.on('message',async ({profile,scope,crash,hold=0,model='model'})=>{
 try{const result=await createUploadVisionCoordination(profile).withClaim(scope,async c=>{
  const prior=await c.readSourceState();
  if(prior&&['requesting','unknown'].includes(prior.status))return {status:'unknown',owner:prior.documentId};
  await c.writeSourceState({...scope,status:'requesting',ownerRunId:'stable-owner',modelKey:model});
  await fs.appendFile(path.join(profile,'dispatches.log'),JSON.stringify({documentId:scope.documentId,model})+'\n');
  process.send({event:'claimed'});
  if(crash)process.exit(17);
  if(hold)await new Promise(r=>setTimeout(r,hold));
  await c.writeSourceState({...scope,status:'ready',ownerRunId:'stable-owner',modelKey:model});
  return {status:'ready'};
 });process.send({event:'result',result});}catch(e){process.send({event:'result',error:e.code||e.message});}finally{process.disconnect();}
});
