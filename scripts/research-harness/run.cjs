// Explicit opt-in local harness. Does not load desktop/main or production tasks/settings.
const fs=require('node:fs/promises'),path=require('node:path');
const {MODEL,POLICY,openSession,assert,sha,durable}=require('./guard.cjs');
const {campaign,evidenceRoot,sourceHash,inventory,prepare,verifyInputs}=require('./inputs.cjs');
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const args=process.argv.slice(process.versions.electron?2:2),command=args[0]||'preflight';
async function preflight(){
  const state=await json(path.join(campaign,'session.json')).catch(()=>null);
  const validation=await json(path.join(evidenceRoot,'offline-validation.json')).catch(()=>null);
  const selected=await json(path.join(evidenceRoot,'selected-project.json')).catch(()=>null);
  const reasons=[];
  if(!state&&!selected)reasons.push('SELECTED_PROJECT_AND_CURRENT_APPROVAL_MISSING');
  if(!state?.identity.providerPermission?.confirmed)reasons.push('TOKEN_PLAN_USE_PERMISSION_UNCONFIRMED');
  if(!validation?.passed||validation.sourceHash!==await sourceHash())reasons.push('OFFLINE_VALIDATION_REQUIRED');
  else if(sha(await fs.readFile(path.join(evidenceRoot,'offline-tests.json')))!==validation.testReportSha256)reasons.push('OFFLINE_TEST_REPORT_CHANGED');
  if(state&&state.identity.sourceHash!==await sourceHash())reasons.push('SOURCE_HASH_CHANGED');
  if(state&&state.status!=='ready')reasons.push('SESSION_'+state.status.toUpperCase());
  return {ready:!!state&&!reasons.length,reasons,selectedProject:selected?.name||null,localInputFiles:selected?.files?.length||0,sessionCreated:!!state,policy:POLICY,model:MODEL.modelId,modelCalls:state?.calls.length||0,doubaoCalls:0,profile:campaign};
}
async function main(){
  if(command==='preflight'){const result=await preflight();await fs.mkdir(evidenceRoot,{recursive:true});await durable(path.join(evidenceRoot,'latest-preflight.json'),{at:new Date().toISOString(),...result});return result}
  if(command==='inventory')return inventory(await json(path.resolve(args[1])));
  if(command==='prepare')return prepare(await json(path.resolve(args[1])));
  if(command==='verify-offline'){
    // Capture before running tests; never relabel an old successful test report as
    // validation of changed source. This command cannot invoke the live entry.
    const before=await sourceHash();await fs.mkdir(evidenceRoot,{recursive:true});
    const handle=await fs.open(path.join(evidenceRoot,'offline-tests.log'),'w');
    let code;try{code=await new Promise((resolve,reject)=>{
      const child=require('node:child_process').spawn(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/researchHarness.test.mjs','tests/workflowContinuity.test.mjs','tests/studioTextRetry.test.mjs','tests/workflowReliability.test.mjs','tests/modelBridge.test.mjs','--maxWorkers=2','--reporter=json','--outputFile=build-cache/research-harness-20261113/offline-tests.json'],{cwd:path.resolve(__dirname,'../..'),windowsHide:true,stdio:['ignore',handle.fd,handle.fd]});
      child.once('error',reject);child.once('exit',resolve);
    })}finally{await handle.close()}
    const result=await json(path.join(evidenceRoot,'offline-tests.json'));
    assert(code===0&&result.success&&result.numTotalTests>=30&&result.numPassedTests===result.numTotalTests&&!result.numFailedTests&&!result.numPendingTests,'OFFLINE_TESTS_INCOMPLETE');
    assert(await sourceHash()===before,'SOURCE_CHANGED_DURING_TESTS');
    const report={passed:true,sourceHash:before,sourceUnchangedAcrossTests:true,testReportSha256:sha(await fs.readFile(path.join(evidenceRoot,'offline-tests.json'))),tests:result.numPassedTests,sealedAt:new Date().toISOString()};
    await durable(path.join(evidenceRoot,'offline-validation.json'),report);return report;
  }
  assert(['execute','confirm'].includes(command),'COMMAND_DENIED');
  assert(process.versions.electron,'ELECTRON_REQUIRED');
  const p=await preflight();assert(p.ready,'LIVE_PREFLIGHT_BLOCKED');
  const state=await json(path.join(campaign,'session.json'));await verifyInputs(campaign);
  // No plaintext key is returned to the CLI/Agent/renderer or persisted. The software's
  // existing encrypted store is read inside this callback only, for the pinned model.
  const {app,safeStorage,BrowserWindow,session}=require('electron');
  app.setPath('userData',path.join(campaign,'electron'));app.disableHardwareAcceleration();
  await app.whenReady();
  let guard,runtime;
  try{
    const store=require('../../desktop/model-credentials.cjs').createCredentialStore(path.join(process.env.APPDATA,'Twin Stars Studio'),safeStorage);
    const withCredential=async work=>{
      assert(await sourceHash()===state.identity.sourceHash,'SOURCE_HASH_CHANGED');
      let entries=await store.list();let chosen=entries.find(e=>e.id===MODEL.id&&e.baseUrl.replace(/\/$/,'')===MODEL.baseUrl);
      entries=null;assert(chosen,'MIMO_CREDENTIAL_UNAVAILABLE');
      try{return await work(chosen.key)}finally{chosen=null}
    };
    guard=await openSession(campaign,{identity:state.identity,mode:'live',withCredential,transport:globalThis.fetch});
    const rawWeb=require('../../desktop/web-reader.cjs').createWebReader({BrowserWindow,session});
    runtime=await require('./runtime.cjs').createRuntime({root:campaign,guard,rawWeb,sourceCheck:async()=>assert(await sourceHash()===state.identity.sourceHash,'SOURCE_HASH_CHANGED')});
    let run;
    if(command==='execute')run=await runtime.start(await json(path.join(campaign,'project.json')));
    else{const request=await json(path.resolve(args[1]));run=await runtime.confirm(request.runId,request)}
    await runtime.close();runtime=null;
    const after=guard.snapshot();const result={mode:'real',runId:run.id,status:run.status,waiting:run.waiting,workerActive:run.workerActive,mimoCalls:after.calls.length,reservedTokens:after.calls.reduce((s,r)=>s+r.reserved,0),reportedTokens:after.calls.reduce((s,r)=>s+(r.usage?.totalTokens||0),0),unknown:after.calls.filter(r=>r.status!=='completed').length,doubaoCalls:0,doubaoCny:0,mimoMoney:null,mimoAccountCredits:null};
    await durable(path.join(campaign,'result.json'),result);return result;
  }finally{await runtime?.close();await guard?.close()}
}
main().then(r=>{if(r)process.stdout.write(JSON.stringify(r,null,2)+'\n');if(process.versions.electron)require('electron').app.exit(0)}).catch(error=>{
  // Never print raw errors, provider text, stack traces or credential-store diagnostics.
  const code=/^[A-Z][A-Z_]+$/.test(error?.code||'')?error.code:'HARNESS_STOPPED';
  process.stderr.write(JSON.stringify({stopped:true,code})+'\n');
  if(process.versions.electron)require('electron').app.exit(1);else process.exitCode=1;
});
