const fs=require('node:fs/promises'),path=require('node:path'),sharp=require('sharp');
const {MODEL,FAKE_KEY,sha,assert,failure,durable}=require('./guard.cjs');
const {userReceipt}=require('./inputs.cjs');
const {createStudioModels}=require('../../desktop/studio-models.cjs');
const {createCallLedger}=require('../../desktop/call-ledger.cjs');
const {createAgentProcess}=require('../../desktop/agent-process.cjs');
const {createSkillRegistry}=require('../../desktop/skill-registry.cjs');
const {createSourceText}=require('../../desktop/source-text-cache.cjs');
const SUFFIXES=['产品 卖点 消费者 关注','品牌 产品摄影 视觉设计'];
function researchPageAllowed(value){try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password&&!/^(api\.|token-plan-|ark\.)/.test(url.hostname)&&!/(^|\.)(apilio\.ai|volces\.com|xunkecloud\.cn)$/.test(url.hostname)&&!/(\/chat\/completions|\/images\/generations|\/images\/edits)/.test(url.pathname)}catch{return false}}
function controlledWeb(guard,rawWeb,getApprovedQuery){
  const allowedUrls=new Set();
  return {async tool(id,input){
    guard.assertActive();const approved=await getApprovedQuery();assert(approved,'PUBLIC_QUERY_APPROVAL_REQUIRED');
    if(input.tool==='search_web')assert(SUFFIXES.some(s=>input.query===approved+' '+s),'QUERY_OUT_OF_SCOPE');
    else assert(input.tool==='view_webpage'&&researchPageAllowed(input.url)&&allowedUrls.has(input.url),'PAGE_OUT_OF_SCOPE');
    const result=await rawWeb.tool(id,input);
    if(input.tool==='search_web'){result.results=(result.results||[]).filter(item=>researchPageAllowed(item.url));for(const item of result.results)allowedUrls.add(item.url)}
    return result;
  }};
}
function controlAllowed(run,request,inputHash){
  userReceipt(request?.receipt,inputHash);
  assert(['intake','options','stage'].includes(request.kind),'CONFIRMATION_OUT_OF_SCOPE');
  assert(run?.waiting&&run.waiting.kind===request.kind&&run.waiting.version===request.version,'STALE_CONFIRMATION');
  if(request.kind==='stage')assert(['intake','requirements'].includes(run.waiting.stage),'RESEARCH_BOUNDARY_DENIED');
  if(request.kind==='options')assert(request.choices?.generation_route==='model_api'&&request.choices?.source_export?.enabled===false&&typeof request.publicQuery==='string'&&request.publicQuery.trim(),'OPTIONS_OUT_OF_SCOPE');
}
async function createRuntime({root,guard,rawWeb,spawn,sourceCheck=async()=>{}}){
  const profile=path.join(root,'profile');await fs.mkdir(profile,{recursive:true});
  // No production profile, defaults, tasks, memory, or old receipts are loaded.
  const snapshot=guard.snapshot();let approvedQuery='';
  const approvedFile=path.join(root,'public-query.json');
  try{const record=JSON.parse(await fs.readFile(approvedFile,'utf8'));userReceipt(record.receipt,snapshot.identity.inputHash);approvedQuery=record.query}catch(e){if(e.code!=='ENOENT')throw e}
  const ledger=createCallLedger(profile);
  const logFile=path.join(root,'image-transforms.jsonl');
  async function preparedMessages(messages){
    return Promise.all(messages.map(async m=>{
      if(!m.images?.length)return m;
      const images=[];
      for(const original of m.images){
        assert(typeof original==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(original),'REMOTE_IMAGE_DENIED');
        const bytes=Buffer.from(original.split(',')[1],'base64');assert(bytes.length<=25*1024*1024,'SOURCE_IMAGE_LIMIT');
        const normalized=await sharp(bytes,{limitInputPixels:25000000}).rotate().resize({width:1024,height:1024,fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
        // Explicit recorded resampling; no image or entire core document is silently dropped.
        await fs.appendFile(logFile,JSON.stringify({originalSha256:sha(bytes),sentSha256:sha(normalized),originalBytes:bytes.length,sentBytes:normalized.length,maxEdge:1024})+'\n');
        images.push('data:image/jpeg;base64,'+normalized.toString('base64'));
      }
      return {...m,images};
    }));
  }
  const underlying=createStudioModels({list:async()=>[{id:MODEL.id,baseUrl:MODEL.baseUrl,key:FAKE_KEY}]},async(input,_fetch,_signal,_progress)=>{
    assert(input.token===FAKE_KEY,'CREDENTIAL_ROUTE_INVALID');
    await sourceCheck();
    return guard.submit({config:input.config,action:input.action,messages:await preparedMessages(input.messages)}, {runId:activeRunId||'intake-pending'});
  },ledger,async()=>{throw failure('IMAGE_DENIED')});
  let activeRunId;
  const deny=async()=>{throw failure('TOOL_DENIED')};
  const models={};
  for(const name of ['call','text','summarize'])models[name]=async(...args)=>{guard.assertActive();assert(args[0]?.id===MODEL.id&&args[0]?.modelId===MODEL.modelId&&args[0]?.baseUrl===MODEL.baseUrl,'MODEL_DENIED');if(name==='call')assert(args[1]==='chat','ACTION_DENIED');return underlying[name](...args)};
  models.query=deny;
  models.sourceText=createSourceText(profile,models);
  models.retrySourceText=deny; // No source retry authorization is implicit in this experiment.
  const web=controlledWeb(guard,rawWeb,async()=>approvedQuery);
  const materials=Object.fromEntries(['analyze','status','fragment','fragments','preflight','prepare'].map(m=>[m,deny])); // Only explicit copied attachments, never linked production folders.
  const runner=createAgentProcess({profile,models,web,materials,registry:createSkillRegistry(profile),
    lovart:{status:deny,generate:deny,query:deny},memory:{context:async()=>({enabled:false,project:[],brand:[]})},
    learning:Object.fromEntries(['capture','context','assert','review','delivery'].map(m=>[m,deny])),
    operations:Object.fromEntries(['execute','stop','controlRun','reconcile'].map(m=>[m,deny])),spawn,
    notify:()=>{}});
  async function settle(runId){
    await runner.whenIdle(runId);const run=await runner.get(runId);
    if(run.status==='waiting'&&run.waiting?.stage==='research')await guard.stopAtResearch(run);
    await durable(path.join(root,'last-status.json'),{at:new Date().toISOString(),runId:run.id,status:run.status,workerActive:run.workerActive,waiting:run.waiting,label:run.label,coverage:run.coverage,attempts:run.attempts,session:guard.snapshot()});
    return run;
  }
  return {
    async start(project){guard.assertActive();assert(!project.skillRunId&&!project.linkedFolders?.length&&!project.linkedFolder,'OLD_RUN_DENIED');
      const existing=await runner.forProject(project.id);assert(!existing,'EXISTING_RUN_REQUIRES_EXPLICIT_ACTION');
      const input={project:{...project,skillBinding:{id:'twin-stars-agent-max',version:require('../../desktop/skill-registry.cjs').BUILTIN_VERSION}},models:[{...MODEL}],settings:{analysisModelId:MODEL.id,visionModelId:MODEL.id,imageModelId:'',webMode:'on',analysisLimits:{calls:8,tokens:10000000,retries:1}},prompt:'只测试到市场与视觉研究阶段为止。先完整读取所选资料；缺少关键资料时询问，保留所有必要用户确认；不得自动规划方向、制作样图或生成图片。'};
      const run=await runner.start(input);activeRunId=run.id;return settle(run.id);
    },
    async confirm(runId,request){guard.assertActive();const run=await runner.get(runId);controlAllowed(run,request,snapshot.identity.inputHash);
      if(request.kind==='options'){approvedQuery=request.publicQuery.trim();await durable(approvedFile,{query:approvedQuery,receipt:request.receipt})}
      await durable(path.join(root,'confirmation-'+sha(request)+'.json'),request,true);
      activeRunId=runId;await runner.confirm(runId,request);return settle(runId);
    },
    get:runId=>runner.get(runId),resume:deny,recover:deny,image:deny,generate:deny,
    close:()=>runner.close(),
  };
}
module.exports={createRuntime,controlledWeb,controlAllowed,SUFFIXES};
