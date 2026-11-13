import { it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { reservePage, observePage, pageContext } from '../desktop/control-progress.cjs';
import { reserveAnalysis, analysisSummary, extendAnalysis } from '../desktop/analysis-budget.cjs';
import { atomic, read, hash } from '../desktop/service-storage.cjs';
import { evidenceRecords, verifySourceQuotes } from '../desktop/evidence-package.cjs';
import { createCallLedger } from '../desktop/call-ledger.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';

const profiles = [], runners = [];
afterEach(async()=>{ for(const runner of runners.splice(0))await runner.shutdown(); for(const profile of profiles.splice(0)){if(path.dirname(profile)!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('reliability-root-'))throw Error('Unsafe test cleanup');await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});} });
async function profile(){ const dir=await fs.mkdtemp(path.join(os.tmpdir(),'reliability-root-'));profiles.push(dir);return dir; }

it('stops three metadata-only pages despite changing coverage/cursors and survives a restart', async()=>{
  let state={page:0,result:{requirements:{requirements:[{requirement_id:'R1',text:'Complete source text'}]}}};
  const file=path.join(await profile(),'page.json');
  for(let i=0;i<3;i++){
    state.guard=reservePage(state);const next={...state.result,_coverage:[{reason:'changed '+i}],_page:{next:String(i)}};
    state.guard=observePage(state,next,'cursor-'+i,false).guard;
    await atomic(file,state);state=await read(file);
  }
  expect(state.guard).toMatchObject({calls:3,noProgress:3,stopped:'CONTROL_NO_PROGRESS'});
  expect(()=>reservePage(state)).toThrow('持久分页');
  expect(pageContext(state)).toContain('Complete source text');
});
it('never resets a historical 157-page run or silently truncates control bodies',()=>{
  expect(()=>reservePage({page:157,result:{}})).toThrow('持久分页');
  expect(()=>pageContext({result:{text:'x'.repeat(50)}},20)).toThrow('上下文上限');
});
it('detects repeated cursors even when returned records change',()=>{
  let state={result:{n:0}};
  for(let i=1;i<=4;i++) { state.guard=reservePage(state);state.guard=observePage(state,{n:i},'repeat',false).guard;state.result={n:i}; }
  expect(state.guard.stopped).toBe('CONTROL_NO_PROGRESS');
});
it('persists analysis limits, reservations and explicitly versioned extensions',async()=>{
  const dir=await profile(), run='budget';
  await atomic(path.join(dir,'skill-runs',run,'studio-job.json'),{settings:{analysisLimits:{calls:2,tokens:50,retries:1}}});
  await reserveAnalysis(dir,run,'a',{tokens:20});await reserveAnalysis(dir,run,'b',{tokens:20,retry:true});
  await expect(reserveAnalysis(dir,run,'c',{tokens:20})).rejects.toMatchObject({code:'ANALYSIS_BUDGET_EXHAUSTED'});
  const before=await analysisSummary(dir,run);
  expect(before).toMatchObject({used:{calls:2,tokens:40,retries:1},missingUsage:2,exhausted:true});
  await expect(reserveAnalysis(dir,run,'a',{tokens:1})).rejects.toMatchObject({code:'ANALYSIS_ALREADY_RESERVED'});
  await expect(extendAnalysis(dir,run,{version:'stale',calls:1},{})).rejects.toThrow('已变化');
  await extendAnalysis(dir,run,{version:before.version,calls:1,tokens:30},{type:'user_message',reference:'test'});
  await reserveAnalysis(dir,run,'c',{tokens:20});
  expect((await analysisSummary(dir,run)).used).toEqual({calls:3,tokens:60,retries:1});
});
it('reserves concurrent calls before transport and imports legacy usage without resetting it',async()=>{
  const dir=await profile(),run='concurrent';
  await atomic(path.join(dir,'skill-runs',run,'studio-job.json'),{settings:{analysisLimits:{calls:2,tokens:100000,retries:1}}});
  await atomic(path.join(dir,'call-ledger','legacy.json'),{callId:'legacy',runId:run,action:'chat',usage:{totalTokens:12}});
  const ledger=createCallLedger(dir),invoke=vi.fn(async()=>({ok:true,text:'done'}));
  const results=await Promise.allSettled(['a','b'].map(callId=>ledger.run({modelId:'test'},'chat',{runId:run,callId},invoke)));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(invoke).toHaveBeenCalledTimes(1);
  expect((await analysisSummary(dir,run)).used.calls).toBe(2);
});
it('isolates unrelated corrupt legacy ledgers but blocks corrupt requests owned by this run',async()=>{
  const dir=await profile();await fs.mkdir(path.join(dir,'call-ledger'),{recursive:true});
  await fs.writeFile(path.join(dir,'call-ledger','broken.json'),'{bad');
  await reserveAnalysis(dir,'unrelated','safe',{tokens:10});
  await atomic(path.join(dir,'skill-runs','owner','text-results','broken.json'),{requestId:'broken',text:'saved receipt',complete:true});
  await expect(reserveAnalysis(dir,'owner','new',{tokens:10})).rejects.toMatchObject({category:'storage',code:'RECOVERY_INVALID'});
  expect(await analysisSummary(dir,'owner')).toBeNull();
});
it('reports exact source context and still rejects altered mandatory copy',()=>{
  const text='Size: 12 cm\nKeep this line';
  const records=[{id:'SRC-a',kind:'original_text',text,start:0,end:text.length,sourceStart:0,sourceEnd:text.length,fileSha256:'a',relativePath:'图需.xlsx',locator:'Sheet1!B2',locations:[{sheet:'Sheet1',cell:'B2'}]}];
  const row={copy_id:'COPY-a',text:'Size: 13 cm',source:{locator:'SRC-a',quote:text,path:'inputs/evidence/file.json'}};
  try{verifySourceQuotes({copy_master:{entries:[row]}},records);throw Error('must reject');}catch(error){expect(error).toMatchObject({code:'COPY_SOURCE_MISMATCH',details:{file:'图需.xlsx',locator:'Sheet1!B2',comparedField:'text',expected:'Size: 12 cm',sourceExcerpt:text,actual:'Size: 13 cm'}});}
  expect(()=>verifySourceQuotes({copy_master:{entries:[{...row,text:'Size: 12 cm'}]}},records)).not.toThrow();
});
it('resolves sheet/cell locations from the saved bounded metadata records',()=>{
  const text='Size: 12 cm', locations=Array.from({length:400},(_,i)=>({offset:i*20,end:i*20+text.length,label:`Sheet1 · B${i+1}`}));
  const records=evidenceRecords([{text,sourceStart:0,relativePath:'图需.xlsx',sourceId:'doc1',fileSha256:'a',locator:'图需.xlsx',locations}]);
  expect(records.filter(row=>row.kind==='source_metadata').length).toBeGreaterThan(1);
  const source=records.find(row=>row.kind==='original_text');
  try { verifySourceQuotes({copy_master:{entries:[{copy_id:'COPY-a',text:'Size: 13 cm',source:{locator:source.id,quote:text}}]}},records); throw Error('must reject'); }
  catch(error) { expect(error).toMatchObject({code:'COPY_SOURCE_MISMATCH',details:{locations:[{label:'Sheet1 · B1'}],locationCount:1,locationsTruncated:false}}); }
});

async function queuedFixture(){
  const dir=await profile(),root=run=>path.join(dir,'skill-runs',run);
  const controller={root,snapshot:async()=>({state:{state:'initialized',attempts:[],approvals:{},selected_candidates:{},reviews:{}},controls:{}}),write:async(run,file,value)=>{await atomic(path.join(root(run),file),value);return{path:file,sha256:hash(value)};}};
  const releases=[], started=[];
  const model={id:'m',modelId:'fake',capabilities:['text']};
  const models={text:async(_m,prompt)=>{started.push(prompt);await new Promise(r=>releases.push(r));return 'Observation';},summarize:async()=>{throw Error('Synthetic end');}};
  const runner=createSkillRunner({profile:dir,controller,materials:{},models,registry:{},maxConcurrentRuns:2});runners.push(runner);
  for(const run of ['one','two','three'])await atomic(path.join(root(run),'studio-job.json'),{id:run,projectId:run,status:'paused',input:{id:run,assets:[],documents:[{id:'doc',name:'brief.txt',content:'A test brief'}]},prompt:'Read supplied material',models:[model],settings:{analysisModelId:'m'},createdAt:new Date().toISOString()});
  return{dir,root,runner,model,started,releases,controller};
}
it('serializes resume against refresh and preserves a later pause during refresh submission',async()=>{
  const h=await queuedFixture(),job=await read(path.join(h.root('one'),'studio-job.json'));
  let release,entered=false; const snapshot=h.controller.snapshot;
  h.controller.snapshot=async()=>{if(!entered){entered=true;await new Promise(resolve=>release=resolve);}return snapshot();};
  const refreshed=h.runner.refreshInputs('one',{...job.input,name:'updated'},[h.model],job.settings);
  try {
    await vi.waitFor(()=>expect(entered).toBe(true));
    await expect(h.runner.resume('one')).rejects.toThrow('正在提交');
    await h.runner.pause('one'); release();
    expect(await refreshed).toMatchObject({status:'paused',workerActive:false});
    expect(h.started).toHaveLength(0);
    const saved=await read(path.join(h.root('one'),'studio-job.json'));
    expect(saved.pendingInputRefresh).toBe(true);
  } finally { release?.(); h.releases.splice(0).forEach(fn=>fn()); }
});
it('queues refresh immediately under the same two-run scheduler and can cancel a queued refresh',async()=>{
  const h=await queuedFixture();
  try{
    const values=await Promise.race([Promise.all(['one','two','three'].map(async run=>{const job=await read(path.join(h.root(run),'studio-job.json'));return h.runner.refreshInputs(run,job.input,[h.model],job.settings);})),new Promise((_,reject)=>setTimeout(()=>reject(Error('Refresh did not return promptly')),3000))]);
    expect(values).toHaveLength(3);
    await vi.waitFor(()=>expect(h.started).toHaveLength(2));
    const queued=(await Promise.all(['one','two','three'].map(run=>h.runner.get(run)))).find(run=>run.queuePosition>0);
    expect(queued).toBeTruthy();
    await h.runner.pause(queued.id);h.releases.splice(0).forEach(r=>r());
    await Promise.all(['one','two','three'].map(run=>h.runner.whenIdle(run)));
    expect(h.started).toHaveLength(2);expect((await h.runner.get(queued.id)).status).toBe('paused');
  }finally{h.releases.splice(0).forEach(r=>r());}
},15000);
it('does not let an unrelated shared pending write block or get recovered by this run',async()=>{
  const h=await queuedFixture(),file=path.join(h.dir,'material-cache-v2','text',hash('other-project')+'.json');
  await fs.mkdir(path.dirname(file),{recursive:true});const temp=path.basename(file)+'.test.tmp';await fs.writeFile(path.join(path.dirname(file),temp),'{}');
  await atomic(file+'.pending-write.json',{version:1,temp,baseHash:null,contentHash:hash('{}'),code:'EPERM'});
  expect((await h.runner.get('one')).storage.pendingWrites).toBe(0);
  await expect(h.runner.retrySave('one')).rejects.toThrow('没有需要恢复');
  expect(await fs.stat(file+'.pending-write.json')).toBeTruthy();
});
it('shows a completed shared dependency without issuing a consumer request or erasing its original failure',async()=>{
  const h=await queuedFixture(),key=hash('shared-ready');
  const job=await read(path.join(h.root('one'),'studio-job.json'));
  job.failure={kind:'model_unknown',ownerRunId:'owner',ownerProjectId:'owner-project',sourceTextKey:key,message:'Original request was unknown'};
  await atomic(path.join(h.root('one'),'studio-job.json'),job);
  await atomic(path.join(h.root('one'),'source-dependencies',key+'.json'),{consumerRunId:'one',ownerRunId:'owner',sourceTextKey:key,state:'unknown'});
  await atomic(path.join(h.dir,'material-cache-v2','text',key+'.json'),{runId:'owner',projectId:'owner-project',requestId:'original',complete:true,text:'Saved observation'});
  const result=await h.runner.get('one');
  expect(result.sourceDependencies).toMatchObject([{state:'completed',ownerRunId:'owner',requestId:'original'}]);
  expect(result.failure.message).toBe('Original request was unknown');expect(h.started).toHaveLength(0);
});
