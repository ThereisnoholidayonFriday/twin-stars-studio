const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSkillRunner } = require('../desktop/skill-runner.cjs');
const { atomic, hash } = require('../desktop/service-storage.cjs');
const output=path.resolve('build-cache/workflow-reliability-20261113');
const percentile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
async function main(){
  const profile=path.join(output,'status-fixture-'+crypto.randomUUID()), runId='status-fixture', root=id=>path.join(profile,'skill-runs',id);
  await fs.mkdir(path.join(root(runId),'checkpoints'),{recursive:true});
  const job={id:runId,projectId:'offline',status:'paused',createdAt:new Date().toISOString(),input:{id:'offline',assets:[],documents:[],linkedFolders:[]},models:[],settings:{},coverage:[],prompt:'Offline status read benchmark'};
  await atomic(path.join(root(runId),'studio-job.json'),job);
  // Ordinary checkpoint count and unrelated pending journals match the index benchmark.
  await Promise.all(Array.from({length:1000},(_,i)=>atomic(path.join(root(runId),'checkpoints',i+'.json'),{i})));
  const shared=path.join(profile,'material-cache-v2','text');await fs.mkdir(shared,{recursive:true});
  await Promise.all(Array.from({length:100},async(_,i)=>{
    const name=hash(String(i))+'.json',temp=name+'.saved.tmp',bytes=JSON.stringify({i});
    await fs.writeFile(path.join(shared,temp),bytes);
    await atomic(path.join(shared,name+'.pending-write.json'),{version:1,temp,baseHash:null,contentHash:hash(bytes),code:'EPERM'});
  }));
  const controller={root,snapshot:async()=>({state:{state:'initialized',attempts:[],approvals:{},selected_candidates:{},reviews:{}},controls:{}})};
  const runner=createSkillRunner({profile,controller,materials:{},models:{},registry:{}});
  try{
    const begin=performance.now();await runner.get(runId);const coldMs=performance.now()-begin;
    const cached=[],withLocalChange=[];
    for(let i=0;i<100;i++){let started=performance.now();await runner.get(runId);cached.push(performance.now()-started);}
    for(let i=0;i<50;i++){await atomic(path.join(root(runId),'studio-progress.json'),{phase:'source_controls',label:'offline '+i});let started=performance.now();await runner.get(runId);withLocalChange.push(performance.now()-started);}
    const report={coldMs,cached:{samples:cached.length,p50:percentile(cached,.5),p95:percentile(cached,.95)},afterLocalChange:{samples:withLocalChange.length,p50:percentile(withLocalChange,.5),p95:percentile(withLocalChange,.95)},ordinaryFiles:1000,unrelatedPending:100,scope:'Actual runner.get with isolated filesystem and synthetic controller snapshot; no IPC/render/model latency claimed',paidCalls:0,productionWrites:0};
    await fs.writeFile(path.join(output,'run-status-benchmark.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await runner.shutdown();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
