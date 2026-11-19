const {hash}=require('./service-storage.cjs');
// A failed final bind is not evidence that every completed page is wrong.
// Archive an immutable candidate and diagnostics, without invalidating pages or
// rewriting facts. A later resume may revalidate locally, not regenerate it.
async function preserveRejectedCandidate({job,roles,candidate,write,error,binding=null}) {
  if(error.category==='storage') throw error;
  const candidateHash=hash(candidate);
  const record={version:1,projectId:job.projectId,roles:[...roles],candidateHash,candidate,binding,
    diagnostic:{code:error.code||'CONTROL_BIND_REJECTED',message:error.message,details:error.details??null},
    resolution:{mode:'review-candidate',automaticRegeneration:false}};
  const recordHash=hash(record),candidateRef='inputs/rejected-controls-'+recordHash+'.json';
  await write(job.id,candidateRef,record);
  throw Object.assign(new Error('控制候选的最终校验未确认通过；已保留全部页面，不会整批重新生成。请核对具体差异后修复受影响内容：'+error.message),
    {category:'validation',code:'CONTROL_BIND_REJECTED',details:{candidateHash,candidateRef,roles:[...roles],diagnostic:record.diagnostic,automaticRegeneration:false}});
}
module.exports={preserveRejectedCandidate};
