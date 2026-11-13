const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const sha = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const MODEL = Object.freeze({id:'model-7a104247-e9ff-405a-88fd-1ad7090c303d',name:'MIMO',provider:'token-plan-cn.xiaomimimo.com',baseUrl:'https://token-plan-cn.xiaomimimo.com/v1',modelId:'mimo-v2.6-pro',protocol:'openai',capabilities:['text','vision'],concurrency:1,maxOutputTokens:8192,status:'unverified'});
// Reserve the entire documented multimodal context, NOT characters or a guessed image-token count.
// Use 2^20 for the documented 1M (conservative whether M means decimal or binary).
const POLICY = Object.freeze({version:1,maxCalls:8,maxTokens:10000000,authorizedTokens:1000000000,inputContextUpper:1048576,outputUpper:8192,reservePerCall:1056768,maxTextBytes:131072,maxImages:4,maxImageEdge:1024,maxImageBytes:524288,endpoint:MODEL.baseUrl+'/chat/completions'});
const FAKE_KEY = 'offline-placeholder-not-a-credential';
const failure = code => Object.assign(new Error(code),{code,category:'harness_stop'});
const assert = (condition,code) => {if(!condition)throw failure(code)};
async function durable(file,value,exclusive=false){
  const bytes=JSON.stringify(value,null,2)+'\n';
  const tmp=file+'.pending';
  const handle=await fs.open(exclusive?file:tmp,'wx');
  try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
  if(!exclusive)await fs.rename(tmp,file);
}
async function inputRequest(input){
  const c=input?.config;
  assert(input?.action==='chat','ACTION_DENIED');
  assert(c?.id===MODEL.id&&c.modelId===MODEL.modelId&&c.baseUrl===MODEL.baseUrl&&c.protocol==='openai','MODEL_DENIED');
  assert(c.maxOutputTokens===8192&&c.concurrency===1&&!c.chatPath,'CONFIG_DENIED');
  assert(Object.keys(input).every(k=>['config','action','messages'].includes(k)),'INPUT_FIELD_DENIED');
  assert(Array.isArray(input.messages)&&input.messages.length>0&&input.messages.length<=20,'MESSAGES_INVALID');
  let textBytes=0,imageCount=0;
  const messages=[];
  for(const m of input.messages){
    assert(m&&Object.keys(m).every(k=>['role','content','images'].includes(k))&&['system','user','assistant'].includes(m.role)&&typeof m.content==='string','MESSAGE_INVALID');
    textBytes+=Buffer.byteLength(JSON.stringify({role:m.role,content:m.content}),'utf8');
    assert(textBytes<=POLICY.maxTextBytes,'TEXT_INPUT_LIMIT');
    const content=[{type:'text',text:m.content}];
    if(m.images!==undefined){
      assert(Array.isArray(m.images),'IMAGES_INVALID');
      for(const image of m.images){
        assert(++imageCount<=POLICY.maxImages,'IMAGE_COUNT_LIMIT');
        assert(typeof image==='string'&&/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(image),'IMAGE_SOURCE_DENIED');
        const bytes=Buffer.from(image.split(',')[1],'base64');
        assert(bytes.length<=POLICY.maxImageBytes,'IMAGE_BYTES_LIMIT');
        let meta;try{meta=await sharp(bytes,{limitInputPixels:POLICY.maxImageEdge**2}).metadata()}catch{throw failure('IMAGE_INVALID')}
        assert(['png','jpeg'].includes(meta.format)&&meta.width>0&&meta.height>0&&meta.width<=POLICY.maxImageEdge&&meta.height<=POLICY.maxImageEdge&&!(meta.pages>1),'IMAGE_DIMENSION_LIMIT');
        content.push({type:'image_url',image_url:{url:image}});
      }
    }
    messages.push({role:m.role,content:content.length===1?m.content:content});
  }
  const body={model:MODEL.modelId,messages,stream:false,max_completion_tokens:8192};
  return {url:POLICY.endpoint,body,textBytes,imageCount};
}
function checkedUsage(raw){
  const input=raw?.prompt_tokens,output=raw?.completion_tokens,total=raw?.total_tokens;
  assert([input,output,total].every(n=>Number.isSafeInteger(n)&&n>=0)&&total===input+output,'USAGE_INVALID');
  assert(input<=POLICY.inputContextUpper&&output<=POLICY.outputUpper&&total<=POLICY.reservePerCall,'USAGE_OVER_RESERVED');
  const reasoning=raw.completion_tokens_details?.reasoning_tokens,cached=raw.prompt_tokens_details?.cached_tokens;
  assert(reasoning===undefined||(Number.isSafeInteger(reasoning)&&reasoning>=0&&reasoning<=output),'USAGE_INVALID');
  assert(cached===undefined||(Number.isSafeInteger(cached)&&cached>=0&&cached<=input),'USAGE_INVALID');
  return {inputTokens:input,outputTokens:output,totalTokens:total,...(reasoning===undefined?{}:{reasoningTokens:reasoning}),...(cached===undefined?{}:{cachedInputTokens:cached})};
}
async function createSession(root,identity){
  assert(identity?.id&&/^[\w-]{1,100}$/.test(identity.id)&&/^[a-f0-9]{64}$/.test(identity.inputHash)&&/^[a-f0-9]{64}$/.test(identity.sourceHash),'IDENTITY_INVALID');
  await fs.mkdir(root); // Never overwrite, reinitialize, or silently reset an existing session.
  const state={schema:1,id:identity.id,identity,policyHash:sha(POLICY),status:'ready',calls:[],events:[],createdAt:new Date().toISOString()};
  await durable(path.join(root,'anchor.json'),{id:state.id,identityHash:sha(identity),policyHash:state.policyHash},true);
  await fs.mkdir(path.join(root,'reservations'));
  await durable(path.join(root,'session.json'),state,true);
  return state;
}
async function openSession(root,{identity,transport,withCredential,mode}={}){
  const file=path.join(root,'session.json');
  let state,anchor;try{state=JSON.parse(await fs.readFile(file,'utf8'));anchor=JSON.parse(await fs.readFile(path.join(root,'anchor.json'),'utf8'))}catch{throw failure('SESSION_UNREADABLE')}
  assert(state.policyHash===sha(POLICY)&&anchor.policyHash===state.policyHash&&anchor.id===state.id&&anchor.identityHash===sha(state.identity)&&(!identity||sha(identity)===sha(state.identity)),'SESSION_IDENTITY_CHANGED');
  mode ||= state.identity.mode;
  assert(['live','offline'].includes(mode)&&mode===state.identity.mode,'SESSION_MODE_CHANGED');
  assert(Array.isArray(state.calls)&&state.calls.every(r=>r.reserved===POLICY.reservePerCall)&&state.calls.length<=POLICY.maxCalls,'SESSION_INVALID');
  const reservations=await fs.readdir(path.join(root,'reservations'));
  assert(reservations.length===state.calls.length&&state.calls.every(r=>reservations.includes(r.id+'.json')),'RESERVATION_MISMATCH');
  for(const row of state.calls){const saved=JSON.parse(await fs.readFile(path.join(root,'reservations',row.id+'.json'),'utf8'));assert(saved.id===row.id&&saved.reserved===row.reserved&&saved.requestHash===row.requestHash,'RESERVATION_MISMATCH')}
  const owner=path.join(root,'owner.lock');let ownerHandle;
  try{ownerHandle=await fs.open(owner,'wx');await ownerHandle.writeFile(JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));await ownerHandle.sync()}catch{throw failure('SESSION_OWNED_OR_CRASHED')}
  let busy=false,closed=false;
  const persist=()=>durable(file,state);
  const lock=async code=>{state.status='locked';state.reason=code;await persist()};
  if(state.calls.some(r=>r.status==='submitting'))await lock('UNRESOLVED_REQUEST');
  const permitsLive=()=>{
    const approval=state.identity.inputApproval;
    return state.identity.mode==='live'&&state.identity.providerPermission?.confirmed===true&&typeof state.identity.providerPermission.reference==='string'&&state.identity.providerPermission.reference.length>8&&approval?.confirmed===true&&approval.source==='user_message'&&approval.inputHash===state.identity.inputHash&&typeof approval.reference==='string'&&approval.reference.length>4&&typeof approval.quote==='string'&&approval.quote.trim().length>3;
  };
  async function submit(input,trace={}){
    assert(!closed,'SESSION_CLOSED');assert(!busy,'CONCURRENT_REQUEST_DENIED');
    busy=true;let row;
    try{
      assert(state.status==='ready'&&!state.calls.some(r=>r.status!=='completed'),'SESSION_'+state.status.toUpperCase());
      assert(mode==='offline'||permitsLive(),'LIVE_PREREQUISITES_MISSING');
      assert(typeof trace.runId==='string'&&/^[\w-]{1,100}$/.test(trace.runId),'RUN_ID_REQUIRED');
      const request=await inputRequest(input);
      const reserved=state.calls.reduce((n,r)=>n+r.reserved,0);
      if(state.calls.length>=POLICY.maxCalls||reserved+POLICY.reservePerCall>POLICY.maxTokens){await lock('BUDGET_EXHAUSTED');throw failure('BUDGET_EXHAUSTED')}
      row={id:crypto.randomUUID(),runId:trace.runId,requestHash:sha(request.body),textBytes:request.textBytes,images:request.imageCount,reserved:POLICY.reservePerCall,status:'submitting',startedAt:new Date().toISOString()};
      await durable(path.join(root,'reservations',row.id+'.json'),row,true);
      state.calls.push(row);await persist(); // Any exit from here may have been billed. No retries, no release.
      let result;
      try{
        result=await withCredential(async token=>{
          assert(typeof token==='string'&&token.trim()&&!/[\r\n]/.test(token),'CREDENTIAL_UNAVAILABLE');
          const options={method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(request.body),signal:AbortSignal.timeout(180000)};
          // Final outbound check is against the actual serialized body and URL.
          assert(request.url===POLICY.endpoint&&options.redirect==='error'&&JSON.parse(options.body).max_completion_tokens===8192,'FINAL_REQUEST_DENIED');
          const response=await transport(request.url,options);
          assert(response.ok,'PROVIDER_HTTP_FAILURE');
          const bytes=await require('../../server/limitedBody.cjs').readLimitedBody(response,{maxBytes:2*1024*1024,signal:options.signal});
          let data;try{data=JSON.parse(bytes.toString('utf8'))}catch{throw failure('PROVIDER_JSON_INVALID')}
          assert(data.model===MODEL.modelId&&Array.isArray(data.choices)&&data.choices.length===1,'PROVIDER_RESULT_INVALID');
          const choice=data.choices[0],text=choice.message?.content;
          assert(typeof text==='string'&&text.trim()&&!text.includes(token)&&!choice.message?.tool_calls&&['stop','length'].includes(choice.finish_reason),'PROVIDER_RESULT_INVALID');
          const usage=checkedUsage(data.usage);
          return {ok:true,text,usage,outputTruncated:choice.finish_reason==='length'};
        });
      }catch(error){
        const safeCodes=['USAGE_INVALID','USAGE_OVER_RESERVED','PROVIDER_RESULT_INVALID','PROVIDER_JSON_INVALID','PROVIDER_HTTP_FAILURE','FINAL_REQUEST_DENIED','CREDENTIAL_UNAVAILABLE'];
        row.status='unknown';row.failure=safeCodes.includes(error.code)?error.code:'TRANSPORT_UNKNOWN';row.finishedAt=new Date().toISOString();await lock(row.failure);throw failure(row.failure);
      }
      row.status='completed';row.usage=result.usage;row.finishedAt=new Date().toISOString();await persist();
      return result;
    }catch(error){
      if(row&&state.status==='ready'){state.status='locked';state.reason='PERSISTENCE_UNCERTAIN';await persist().catch(()=>{})}
      throw error;
    }finally{busy=false}
  }
  return {
    submit,
    snapshot:()=>structuredClone(state),
    assertActive:()=>assert(!closed&&state.status==='ready','SESSION_STOPPED'),
    async stopAtResearch(run){assert(!busy&&run?.status==='waiting'&&run.waiting?.kind==='stage'&&run.waiting.stage==='research'&&!run.workerActive,'RESEARCH_NOT_IDLE');state.status='research-complete';state.research={runId:run.id,version:run.waiting.version,stoppedAt:new Date().toISOString()};await persist()},
    async close(){assert(!busy,'REQUEST_ACTIVE');if(closed)return;closed=true;await ownerHandle.close();await fs.unlink(owner)},
  };
}
module.exports={MODEL,POLICY,FAKE_KEY,sha,failure,assert,durable,inputRequest,checkedUsage,createSession,openSession};
