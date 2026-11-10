const crypto = require('node:crypto');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Only explicit production blockers become questions. Ordinary copy/visual proposals belong in the outline.
function briefQuestions(rows, evidence) {
  const kinds = ['output_size','product_identity','scope_conflict','required_copy'];
  return [...new Map((Array.isArray(rows)?rows:[]).filter(q=>q?.critical===true && kinds.includes(q.kind) && typeof q.question==='string' && q.question.trim() && typeof q.source==='string' && q.source.trim()).map(q=>{
    const question={kind:q.kind,question:q.question.trim().slice(0,1000),reason:String(q.reason||'').slice(0,1000),source:q.source.slice(0,1000)};
    const id='brief-'+digest([question,evidence]).slice(0,24);return [id,{id,...question}];
  })).values()];
}
function pendingBrief(job) {return (job.briefQuestions||[]).filter(q=>!job.briefAnswers?.[q.id]).slice(0,3);}
function briefVersion(job) {return digest([pendingBrief(job),job.evidence,job.briefAnswers||{}]);}
function acceptBrief(job, request) {
  const questions=pendingBrief(job);
  if(!questions.length || request.version!==briefVersion(job))throw new Error('资料问题已更新，请回答当前问题');
  const answers=request.answers;
  if(!answers || Object.keys(answers).length!==questions.length || questions.some(q=>typeof answers[q.id]!=='string'||!answers[q.id].trim()||answers[q.id].length>2000))throw new Error('请完整回答当前资料问题，每项不超过 2000 字');
  return questions.map(q=>({...q,answer:answers[q.id].trim()}));
}
module.exports={briefQuestions,pendingBrief,briefVersion,acceptBrief};
