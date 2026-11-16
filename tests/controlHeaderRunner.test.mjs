import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { atomic, read, hash } from '../desktop/service-storage.cjs';
import { fixture } from './maxFixture.mjs';

const profiles=[],runners=[];
afterEach(async()=>{for(const r of runners.splice(0))await r.shutdown();for(const p of profiles.splice(0)){if(path.dirname(p)!==path.resolve(os.tmpdir())||!path.basename(p).startsWith('header-runner-'))throw Error('Unsafe cleanup');await fs.rm(p,{recursive:true,force:true,maxRetries:5,retryDelay:100});}});
const model={id:'model',modelId:'synthetic',baseUrl:'https://offline.invalid',protocol:'openai',capabilities:['text','vision']};
it.each(['legacy-finished','foreign-project','foreign-schema','type-error'])('checks generic author headers and resumes the same cached page without extra calls: %s',async mode=>{
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'header-runner-'));profiles.push(profile);
  const controller=createMaxController(profile),id='headers';const {controls}=await fixture(controller,id);
  await controller.command(id,'bind-bundle',Object.fromEntries(['policy','product_master','requirements','copy_master'].map(r=>[r,controls[r]])));
  await atomic(path.join(controller.root(id),'studio-job.json'),{id,projectId:'test-project',status:'paused',createdAt:new Date().toISOString(),input:{id:'test-project',assets:[],documents:[]},models:[model],settings:{analysisModelId:model.id,visionModelId:model.id,publicQuery:'fixture'},prompt:'开始完整流程',evidence:'Synthetic evidence',evidenceImages:[],optionsSource:{type:'user_message',reference:'fixture',quote:'确认选项'}});
  const calls=[];let outage=true;
  const create=()=>{const r=createSkillRunner({profile,controller,registry:{},materials:{},web:{tool:async(_id,input)=>input.tool==='search_web'?{results:[{url:'https://offline.invalid/reference'}]}:{url:'https://offline.invalid/reference',text:'Offline test fixture',title:'Test',fetchedAt:'2026-11-16T00:00:00Z'}},models:{text:async(_m,prompt)=>{
    const role=prompt.match(/本次只编写 (\w+)，/)?.[1];if(!role)throw Error('Unexpected request');const page=Number(prompt.match(/当前页：(\d+)/)?.[1]);calls.push([role,page]);
    if(role==='aesthetics'&&outage)throw Error('Synthetic stop after research checkpoint');
    if(role!=='research')return JSON.stringify({[role]:controls[role]});
    if(page===1)return JSON.stringify({research:{schema_version:'6.0',project_id:'test-project',sources:[]},_page:{complete:false,next:'evidence'}});
    return JSON.stringify({research:{...controls.research,schema_version:mode==='foreign-schema'?'other-version':'',project_id:mode==='foreign-project'?'OTHER':mode==='type-error'?{}:null},_page:{complete:true,next:''}});
  }}});runners.push(r);return r;};
  let runner=create();await runner.resume(id);await runner.whenIdle(id);let state=await runner.get(id);expect(state.status).toBe('blocked');
  const dir=path.join(controller.root(id),'checkpoints');const files=await Promise.all((await fs.readdir(dir)).filter(n=>/^control-role-[a-f0-9]+\.json$/.test(n)).map(async name=>({name,state:await read(path.join(dir,name))})));
  const saved=files.find(f=>f.state.merged?.sources);expect(saved).toBeTruthy();const count=calls.length;
  const guardBytes=await fs.readFile(path.join(dir,saved.state.guardId+'.json'),'utf8');
  await runner.shutdown();
  if(mode==='legacy-finished'){
    expect(saved.state.finished).toBe(true);expect(saved.state.headerAudits.some(a=>a.repairs.some(r=>r.field==='project_id'&&r.before===null))).toBe(true);
    saved.state.merged.project_id=null;saved.state.merged.schema_version='';
    await atomic(path.join(dir,saved.name),saved.state);outage=false;
  }else{
    expect(state.failure.code).toBe(mode==='type-error'?'CONTROL_HEADER_TYPE':'CONTROL_HEADER_CONFLICT');
    expect(saved.state.pendingControlPage).toBeTruthy();
  }
  runner=create();await runner.resume(id);await runner.whenIdle(id);state=await runner.get(id);
  expect(await fs.readFile(path.join(dir,saved.state.guardId+'.json'),'utf8')).toBe(guardBytes);
  expect(calls.filter(([r])=>r==='research')).toHaveLength(2);
  if(mode==='legacy-finished'){
    expect(state.waiting?.kind,state.error).toBe('outline');
    expect((await controller.snapshot(id)).controls.research).toMatchObject({schema_version:'6.0',project_id:'test-project'});
    expect((await read(path.join(dir,saved.name))).merged.project_id).toBe(null);
  }else{
    expect(calls).toHaveLength(count);expect(state.status).toBe('blocked');
    const replayed=await read(path.join(dir,saved.name));expect(hash(replayed.pendingControlPage)).toBe(hash(saved.state.pendingControlPage));
  }
},60000);
