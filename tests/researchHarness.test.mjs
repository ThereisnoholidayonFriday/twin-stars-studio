import {it,expect,afterEach,vi} from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fork} from 'node:child_process';
import sharp from 'sharp';
import {MODEL,POLICY,sha,createSession,openSession,inputRequest,checkedUsage} from '../scripts/research-harness/guard.cjs';
import {controlledWeb,controlAllowed,createRuntime,SUFFIXES} from '../scripts/research-harness/runtime.cjs';
import {createMaxController} from '../desktop/max-controller.cjs';
import {atomic} from '../desktop/service-storage.cjs';
import {fixture,user} from './maxFixture.mjs';
import {inventory,verifyInputs} from '../scripts/research-harness/inputs.cjs';
const sessions=[],dirs=[],runtimes=[];
const credential='SYNTHETIC_TEST_KEY_DO_NOT_LOG';
const request=(patch={})=>({config:{...MODEL},action:'chat',messages:[{role:'user',content:'Synthetic offline material only'}],...patch});
const data=(patch={})=>({model:MODEL.modelId,choices:[{message:{content:'Synthetic response'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:3,total_tokens:13,completion_tokens_details:{reasoning_tokens:1}},...patch});
const response=patch=>new Response(JSON.stringify(data(patch)),{headers:{'content-type':'application/json'}});
async function setup(options={}){
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'studio-research-harness-'));dirs.push(parent);
  const root=path.join(parent,'session'),identity={id:'offline-synthetic',mode:options.mode||'offline',inputHash:sha('synthetic'),sourceHash:sha('source')};
  await createSession(root,identity);
  const transport=options.transport||vi.fn(async()=>response());const withCredential=vi.fn(async work=>work(credential));
  const guard=await openSession(root,{identity,transport,withCredential,...options});sessions.push(guard);
  return {root,identity,guard,transport,withCredential};
}
afterEach(async()=>{
  for(const runtime of runtimes.splice(0))await runtime.close().catch(()=>{});
  for(const guard of sessions.splice(0))await guard.close().catch(()=>{});
  for(const dir of dirs.splice(0)){if(path.dirname(dir)!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('studio-research-harness-'))throw Error('Unsafe test cleanup');await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
  vi.restoreAllMocks();
},30000);
it('uses the official full-context reservation with a bound below ten million and the user ceiling',()=>{
  expect(POLICY.maxCalls).toBeLessThanOrEqual(20);
  expect(POLICY.maxCalls*POLICY.reservePerCall).toBe(8454144);
  expect(POLICY.maxCalls*POLICY.reservePerCall).toBeLessThan(POLICY.maxTokens);
  expect(POLICY.maxTokens).toBeLessThan(POLICY.authorizedTokens);
});
it('checks actual endpoint, explicit reasoning-inclusive output field, redirect policy and durable reservation before transport',async()=>{
  const h=await setup();h.transport.mockImplementation(async(url,options)=>{
    const saved=JSON.parse(await fs.readFile(path.join(h.root,'session.json')));
    expect(saved.calls[0].status).toBe('submitting');expect(saved.calls[0].reserved).toBe(POLICY.reservePerCall);
    expect(url).toBe(POLICY.endpoint);expect(options.redirect).toBe('error');
    const body=JSON.parse(options.body);expect(body).toMatchObject({model:MODEL.modelId,max_completion_tokens:8192,stream:false});
    expect(body).not.toHaveProperty('tools');expect(body).not.toHaveProperty('max_tokens');return response();
  });
  const result=await h.guard.submit(request(),{runId:'fresh-run'});expect(result.usage).toMatchObject({inputTokens:10,outputTokens:3,totalTokens:13,reasoningTokens:1});expect(h.transport).toHaveBeenCalledTimes(1);
});
it.each(['image','query','connection','models','test'])('denies %s before credentials or network',async action=>{
  const h=await setup();await expect(h.guard.submit(request({action}),{runId:'run'})).rejects.toHaveProperty('code','ACTION_DENIED');expect(h.transport).not.toHaveBeenCalled();expect(h.withCredential).not.toHaveBeenCalled();
});
it.each([
  {modelId:'doubao-seedream-5-0-pro-260628'}, {modelId:'gemini-nano-banana-2.1-4k'},
  {id:'other'},{baseUrl:'https://api.apilio.ai/v1'}, {baseUrl:'https://token-plan-cn.xiaomimimo.com.evil.example/v1'},
  {baseUrl:'https://token-plan-cn.xiaomimimo.com/v1?forward=x'},{baseUrl:'https://user@token-plan-cn.xiaomimimo.com/v1'},{protocol:'responses'},
  {chatPath:'/other'},{maxOutputTokens:0},{maxOutputTokens:8193},{concurrency:2},
])('rejects forged routing/config %j',async patch=>{
  const h=await setup();await expect(h.guard.submit(request({config:{...MODEL,...patch}}),{runId:'run'})).rejects.toBeTruthy();expect(h.transport).not.toHaveBeenCalled();expect(h.withCredential).not.toHaveBeenCalled();
});
it('counts all run IDs and continuation calls against the same eight-request cap',async()=>{
  const h=await setup();for(let i=0;i<8;i++)await h.guard.submit(request({messages:[{role:'user',content:'format repair / continuation '+i}]}),{runId:'run-'+i});
  await expect(h.guard.submit(request(),{runId:'new-run'})).rejects.toHaveProperty('code','BUDGET_EXHAUSTED');expect(h.transport).toHaveBeenCalledTimes(8);expect(h.guard.snapshot().calls).toHaveLength(8);
});
it('retains spent and reserved tokens across normal process reopens and forbids reinitialization',async()=>{
  const h=await setup();await h.guard.submit(request(),{runId:'run'});await h.guard.close();
  const reopened=await openSession(h.root,{identity:h.identity,transport:h.transport,withCredential:h.withCredential});sessions.push(reopened);
  expect(reopened.snapshot().calls).toHaveLength(1);await reopened.submit(request(),{runId:'run2'});expect(reopened.snapshot().calls).toHaveLength(2);
  await expect(createSession(h.root,h.identity)).rejects.toBeTruthy();
});
it('uses an exclusive owner lock to prevent two processes sharing a campaign',async()=>{
  const h=await setup();await expect(openSession(h.root,{identity:h.identity})).rejects.toHaveProperty('code','SESSION_OWNED_OR_CRASHED');
});
it('rejects concurrent submission rather than overshooting the reservation',async()=>{
  let finish;const h=await setup({transport:vi.fn(()=>new Promise(resolve=>{finish=()=>resolve(response())}))});
  const first=h.guard.submit(request(),{runId:'run'});while(!finish)await new Promise(r=>setTimeout(r,5));
  await expect(h.guard.submit(request(),{runId:'run2'})).rejects.toHaveProperty('code','CONCURRENT_REQUEST_DENIED');finish();await first;expect(h.transport).toHaveBeenCalledTimes(1);
});
it.each([500,502,503,504,429,401])('locks after HTTP %i without network retry',async status=>{
  const h=await setup({transport:vi.fn(async()=>new Response(credential,{status}))});
  await expect(h.guard.submit(request(),{runId:'run'})).rejects.toHaveProperty('code','PROVIDER_HTTP_FAILURE');
  await expect(h.guard.submit(request(),{runId:'run'})).rejects.toHaveProperty('code','SESSION_LOCKED');expect(h.transport).toHaveBeenCalledTimes(1);
});
it('locks unknown/disconnected outcomes, never echoes secrets and never resubmits after reopen',async()=>{
  const h=await setup({transport:vi.fn(async()=>{throw Error('network '+credential)})});
  await expect(h.guard.submit(request(),{runId:'run'})).rejects.toThrow('TRANSPORT_UNKNOWN');await h.guard.close();
  const reopened=await openSession(h.root,{identity:h.identity,transport:h.transport,withCredential:h.withCredential});sessions.push(reopened);
  await expect(reopened.submit(request(),{runId:'run-new'})).rejects.toHaveProperty('code','SESSION_LOCKED');
  const saved=await fs.readFile(path.join(h.root,'session.json'),'utf8');expect(saved).not.toContain(credential);expect(saved).not.toContain('Synthetic offline material');expect(h.transport).toHaveBeenCalledTimes(1);
});
it.each([undefined,{}, {prompt_tokens:10,completion_tokens:3,total_tokens:12}, {prompt_tokens:-1,completion_tokens:3,total_tokens:2}, {prompt_tokens:10,completion_tokens:8193,total_tokens:8203}, {prompt_tokens:1048577,completion_tokens:3,total_tokens:1048580}])('locks missing/inconsistent/over-reserved usage %j',async usage=>{
  const h=await setup({transport:vi.fn(async()=>response({usage}))});await expect(h.guard.submit(request(),{runId:'run'})).rejects.toBeTruthy();
  expect(h.guard.snapshot().status).toBe('locked');await expect(h.guard.submit(request(),{runId:'next'})).rejects.toBeTruthy();expect(h.transport).toHaveBeenCalledTimes(1);
});
it('does not double-count cache/reasoning subsets',()=>{
  expect(checkedUsage({prompt_tokens:20,completion_tokens:8,total_tokens:28,prompt_tokens_details:{cached_tokens:10},completion_tokens_details:{reasoning_tokens:6}})).toEqual({inputTokens:20,outputTokens:8,totalTokens:28,cachedInputTokens:10,reasoningTokens:6});
  expect(()=>checkedUsage({prompt_tokens:20,completion_tokens:8,total_tokens:28,completion_tokens_details:{reasoning_tokens:9}})).toThrow();
});
it('rejects a corrupt/truncated provider response and locks the session',async()=>{
  const h=await setup({transport:vi.fn(async()=>new Response('{bad json'))});await expect(h.guard.submit(request(),{runId:'run'})).rejects.toHaveProperty('code','PROVIDER_JSON_INVALID');expect(h.guard.snapshot().status).toBe('locked');
});
it('does not persist or return a credential echoed by a provider',async()=>{
  const h=await setup({transport:vi.fn(async()=>response({choices:[{message:{content:credential},finish_reason:'stop'}]}))});await expect(h.guard.submit(request(),{runId:'run'})).rejects.toHaveProperty('code','PROVIDER_RESULT_INVALID');expect(JSON.stringify(h.guard.snapshot())).not.toContain(credential);
});
it('reserves each valid format correction/output continuation without retrying a failed one',async()=>{
  const h=await setup({transport:vi.fn(async()=>response({choices:[{message:{content:'partial'},finish_reason:'length'}]}))});
  expect((await h.guard.submit(request(),{runId:'run'})).outputTruncated).toBe(true);await h.guard.submit(request({messages:[{role:'assistant',content:'partial'},{role:'user',content:'continue'}]}),{runId:'run'});
  expect(h.guard.snapshot().calls).toHaveLength(2);
});
it('does not turn text bytes or image sizes into claimed exact provider token counts',async()=>{
  const png=await sharp({create:{width:100,height:100,channels:3,background:'white'}}).png().toBuffer();
  const h=await setup();await h.guard.submit(request({messages:[{role:'user',content:'actual fixture image',images:['data:image/png;base64,'+png.toString('base64')]}]}),{runId:'run'});
  expect(h.guard.snapshot().calls[0]).toMatchObject({images:1,reserved:1056768});
});
it.each([
  [{role:'user',content:'x'.repeat(131073)}],
  [{role:'user',content:'x',images:['https://private.example/product.png']}],
  [{role:'user',content:'x',images:Array(5).fill('data:image/png;base64,YQ==')}],
  [{role:'tool',content:'x'}],
])('fails closed on invalid/oversized input',async messages=>{await expect(inputRequest(request({messages}))).rejects.toBeTruthy()});
it('rejects a valid but oversized image without dropping it silently',async()=>{
  const png=await sharp({create:{width:1025,height:1,channels:3,background:'white'}}).png().toBuffer();await expect(inputRequest(request({messages:[{role:'user',content:'x',images:['data:image/png;base64,'+png.toString('base64')]}]}))).rejects.toBeTruthy();
});
it('blocks live mode without current project and provider permissions before obtaining credentials',async()=>{
  const h=await setup({mode:'live'});await expect(h.guard.submit(request(),{runId:'run'})).rejects.toHaveProperty('code','LIVE_PREREQUISITES_MISSING');expect(h.withCredential).not.toHaveBeenCalled();expect(h.transport).not.toHaveBeenCalled();
});
it('does not allow a live campaign to be reopened as offline to bypass prerequisites',async()=>{
  const h=await setup({mode:'live'});await h.guard.close();await expect(openSession(h.root,{mode:'offline',transport:h.transport,withCredential:h.withCredential})).rejects.toHaveProperty('code','SESSION_MODE_CHANGED');expect(h.transport).not.toHaveBeenCalled();
});
it('rejects a generic or old input approval at the outbound live guard',async()=>{
  const h=await setup();await h.guard.close();const parent=path.dirname(h.root),root=path.join(parent,'live-other');
  const identity={...h.identity,mode:'live',providerPermission:{confirmed:true,reference:'synthetic provider permission'},inputApproval:{confirmed:true,source:'user_message',reference:'synthetic previous message',quote:'synthetic old approval',inputHash:sha('old-input')}};
  await createSession(root,identity);const live=await openSession(root,{mode:'live',identity,transport:h.transport,withCredential:h.withCredential});sessions.push(live);
  await expect(live.submit(request(),{runId:'new-run'})).rejects.toHaveProperty('code','LIVE_PREREQUISITES_MISSING');expect(h.transport).not.toHaveBeenCalled();expect(h.withCredential).not.toHaveBeenCalled();
});
it('does not reset on deleted state, changed identity or removed reservation records',async()=>{
  const h=await setup();await h.guard.submit(request(),{runId:'run'});await h.guard.close();
  await expect(openSession(h.root,{identity:{...h.identity,id:'new-session'}})).rejects.toHaveProperty('code','SESSION_IDENTITY_CHANGED');
  const row=h.guard.snapshot().calls[0];await fs.unlink(path.join(h.root,'reservations',row.id+'.json'));await expect(openSession(h.root)).rejects.toHaveProperty('code','RESERVATION_MISMATCH');
  await fs.unlink(path.join(h.root,'session.json'));await expect(openSession(h.root)).rejects.toHaveProperty('code','SESSION_UNREADABLE');await expect(createSession(h.root,h.identity)).rejects.toBeTruthy();
});
it('locks an interrupted submission found on restart',async()=>{
  const h=await setup();await h.guard.submit(request(),{runId:'run'});await h.guard.close();const state=h.guard.snapshot();state.calls[0].status='submitting';await fs.writeFile(path.join(h.root,'session.json'),JSON.stringify(state));
  const reopened=await openSession(h.root,{identity:h.identity,transport:h.transport,withCredential:h.withCredential});sessions.push(reopened);expect(reopened.snapshot().reason).toBe('UNRESOLVED_REQUEST');await expect(reopened.submit(request(),{runId:'run2'})).rejects.toBeTruthy();expect(h.transport).toHaveBeenCalledTimes(1);
});
it('retains the reservation and fails closed after a real child-process crash during a synthetic submission',async()=>{
  const h=await setup();await h.guard.close();const script=path.join(path.dirname(h.root),'crash-child.cjs');
  const modulePath=path.resolve('scripts/research-harness/guard.cjs');
  await fs.writeFile(script,`const {openSession,MODEL}=require(${JSON.stringify(modulePath)});process.on('message',()=>{});(async()=>{const g=await openSession(${JSON.stringify(h.root)},{withCredential:async work=>work('synthetic-key'),transport:async()=>{process.send({reserved:true});return new Promise(()=>{})}});await g.submit({config:MODEL,action:'chat',messages:[{role:'user',content:'synthetic crash fixture'}]},{runId:'new-run'});})().catch(()=>process.exit(2));`);
  const child=fork(script,[],{stdio:['ignore','ignore','ignore','ipc']});
  try{
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Fixture did not reserve')),10000);child.once('message',()=>{clearTimeout(timer);resolve()});child.once('error',reject)});
    const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;
    const saved=JSON.parse(await fs.readFile(path.join(h.root,'session.json'),'utf8'));expect(saved.calls).toHaveLength(1);expect(saved.calls[0]).toMatchObject({status:'submitting',reserved:POLICY.reservePerCall});
    await expect(openSession(h.root,{identity:h.identity,transport:h.transport,withCredential:h.withCredential})).rejects.toHaveProperty('code','SESSION_OWNED_OR_CRASHED');expect(h.transport).not.toHaveBeenCalled();
  }finally{child.kill()}
},15000);
it('does not send a request if durable reservation cannot be committed',async()=>{
  const h=await setup();const realRename=fs.rename;
  const spy=vi.spyOn(fs,'rename').mockImplementation(async(from,to)=>{if(to===path.join(h.root,'session.json'))throw Object.assign(Error('disk failure'),{code:'EIO'});return realRename(from,to)});
  await expect(h.guard.submit(request(),{runId:'run'})).rejects.toBeTruthy();expect(h.transport).not.toHaveBeenCalled();expect(h.withCredential).not.toHaveBeenCalled();expect(h.guard.snapshot().status).toBe('locked');spy.mockRestore();await h.guard.close();
  await expect(openSession(h.root,{identity:h.identity,transport:h.transport,withCredential:h.withCredential})).rejects.toHaveProperty('code','RESERVATION_MISMATCH');
});
it('inventories selected real file bytes locally and binds changes to a different input hash',async()=>{
  const h=await setup();const source=path.join(path.dirname(h.root),'requirements.txt');await fs.writeFile(source,'synthetic fixture requirements');
  const plan={projectId:'synthetic',name:'Synthetic fixture',files:[{path:source,role:'requirements'}]};
  const a=await inventory(plan);expect(a.files[0].sha256).toBe(sha('synthetic fixture requirements'));await fs.writeFile(source,'changed fixture requirements');
  expect((await inventory(plan)).inputHash).not.toBe(a.inputHash);expect(h.transport).not.toHaveBeenCalled();
});
it('does not let a copied project change without invalidating the approved input scope',async()=>{
  const h=await setup();await fs.writeFile(path.join(h.root,'project.json'),JSON.stringify({id:'injected'}));
  await expect(verifyInputs(h.root)).rejects.toHaveProperty('code','PROJECT_COPY_CHANGED');
});
it('refuses research completion while a worker is active',async()=>{
  const h=await setup();await expect(h.guard.stopAtResearch({status:'waiting',waiting:{kind:'stage',stage:'research'},workerActive:true})).rejects.toHaveProperty('code','RESEARCH_NOT_IDLE');
});
it('persists the research terminal barrier across restart and rejects all later model requests',async()=>{
  const h=await setup();await h.guard.stopAtResearch({id:'run',status:'waiting',waiting:{kind:'stage',stage:'research',version:'v'},workerActive:false});await h.guard.close();
  const reopened=await openSession(h.root,{identity:h.identity,transport:h.transport,withCredential:h.withCredential});sessions.push(reopened);
  await expect(reopened.submit(request(),{runId:'new-run'})).rejects.toBeTruthy();expect(h.transport).not.toHaveBeenCalled();
});
it('limits public research to explicitly approved terms/results and never forwards private text',async()=>{
  const h=await setup(),raw={tool:vi.fn(async()=>({results:[{url:'https://example.com/product'}]}))};let approved='';
  const web=controlledWeb(h.guard,raw,()=>approved);
  await expect(web.tool('1',{tool:'search_web',query:'private product text'})).rejects.toHaveProperty('code','PUBLIC_QUERY_APPROVAL_REQUIRED');approved='outdoor chair';
  await expect(web.tool('2',{tool:'search_web',query:'private product text'})).rejects.toHaveProperty('code','QUERY_OUT_OF_SCOPE');
  await web.tool('3',{tool:'search_web',query:approved+' '+SUFFIXES[0]});await web.tool('4',{tool:'view_webpage',url:'https://example.com/product'});
  await expect(web.tool('5',{tool:'view_webpage',url:'https://arbitrary.example'})).rejects.toHaveProperty('code','PAGE_OUT_OF_SCOPE');expect(raw.tool).toHaveBeenCalledTimes(2);
});
it('does not use a search result to reach another model API',async()=>{
  const h=await setup(),raw={tool:vi.fn(async()=>({results:[{url:'https://api.apilio.ai/v1/images/generations'},{url:'https://ark.cn-beijing.volces.com/api/v3/images/generations'}]}))};const web=controlledWeb(h.guard,raw,()=> 'chair');
  expect((await web.tool('1',{tool:'search_web',query:'chair '+SUFFIXES[0]})).results).toHaveLength(0);
  await expect(web.tool('2',{tool:'view_webpage',url:'https://api.apilio.ai/v1/images/generations'})).rejects.toHaveProperty('code','PAGE_OUT_OF_SCOPE');expect(raw.tool).toHaveBeenCalledTimes(1);
});
it('rejects stale/absent user confirmations and post-research stage approval',()=>{
  const inputHash=sha('materials'),receipt={source:'user_message',reference:'synthetic-only',quote:'offline fixture approval',inputHash};
  const run={waiting:{kind:'stage',stage:'research',version:'v'}};
  expect(()=>controlAllowed(run,{kind:'stage',version:'v',receipt},inputHash)).toThrow('RESEARCH_BOUNDARY_DENIED');
  expect(()=>controlAllowed({waiting:{kind:'options',version:'new'}},{kind:'options',version:'old',receipt},inputHash)).toThrow('STALE_CONFIRMATION');
  expect(()=>controlAllowed(run,{kind:'stage',version:'v'},inputHash)).toThrow('CURRENT_USER_RECEIPT_REQUIRED');
});
it('runs the real isolated Agent/control code to research waiting, then refuses resume/confirmation/generation with zero network',async()=>{
  const h=await setup();const profile=path.join(h.root,'profile');const controller=createMaxController(profile),runId='research-boundary';
  const f=await fixture(controller,runId);await controller.command(runId,'bind-bundle',Object.fromEntries(['policy','product_master','requirements','copy_master','research','aesthetics'].map(k=>[k,f.controls[k]])));
  await atomic(path.join(controller.root(runId),'studio-job.json'),{id:runId,projectId:'test-project',status:'waiting',createdAt:new Date().toISOString(),skillVersion:'6.0-commercial-v1-studio.3',input:{id:'test-project',assets:[],documents:[]},models:[MODEL],settings:{analysisModelId:MODEL.id,visionModelId:MODEL.id},prompt:'只测试到市场与视觉研究阶段为止',evidence:'synthetic offline evidence',coverage:[],gradeInfo:{document_grades:[]},researchDone:true,optionsSource:user,milestones:{requirements:{version:'v'}},waiting:{kind:'stage',stage:'requirements',version:'v'}});
  const rawWeb={tool:vi.fn(async()=>{throw Error('Unexpected network')})};
  const runtime=await createRuntime({root:h.root,guard:h.guard,rawWeb,spawn:()=>fork(path.resolve('desktop/agent-worker.cjs'),[],{stdio:['ignore','ignore','ignore','ipc']})});runtimes.push(runtime);
  const run=await runtime.confirm(runId,{kind:'stage',version:'v',receipt:{source:'user_message',reference:'synthetic-fixture',quote:'Approve fixture requirements only',inputHash:h.identity.inputHash}});
  expect(run).toMatchObject({status:'waiting',workerActive:false,waiting:{kind:'stage',stage:'research'},attempts:0});expect(h.guard.snapshot().status).toBe('research-complete');
  await expect(runtime.resume(runId)).rejects.toBeTruthy();await expect(runtime.generate()).rejects.toBeTruthy();await expect(runtime.image()).rejects.toBeTruthy();
  await expect(runtime.confirm(runId,{kind:'stage',version:run.waiting.version,receipt:{source:'user_message',reference:'synthetic-fixture',quote:'attempt bypass',inputHash:h.identity.inputHash}})).rejects.toBeTruthy();
  await new Promise(r=>setTimeout(r,300));expect(h.transport).not.toHaveBeenCalled();expect(rawWeb.tool).not.toHaveBeenCalled();expect((await controller.snapshot(runId)).controls.plan).toBeUndefined();await runtime.close();
},90000);
