import { expect, it } from 'vitest';
import { assertImageRevision } from '../desktop/image-revision-guard.cjs';
function fixture(){return {value:{assetIds:['A'],request:'change background',expectedRevision:{assetId:'A',attemptId:'a1',sha256:'hash',budgetVersion:'B'}},snapshot:{state:{approvals:{production:{valid:true,asset_ids:['A','OTHER']}},selected_candidates:{A:'a1'},attempts:[{attempt_id:'a1',image:{sha256:'hash'}}]}}};}
it('accepts exact single-current-version scope without changing state',()=>{const {value,snapshot}=fixture();const before=JSON.stringify(snapshot);assertImageRevision(value,snapshot,'B');expect(JSON.stringify(snapshot)).toBe(before);});
it.each(['attempt','hash','budget','scope','multiple','empty','unknown','invalidScope'])('rejects %s before mutation',kind=>{const {value,snapshot}=fixture();let budget='B';if(kind==='attempt')value.expectedRevision.attemptId='old';if(kind==='hash')value.expectedRevision.sha256='old';if(kind==='budget')budget='new';if(kind==='scope')value.assetIds=['OTHER'];if(kind==='multiple')value.assetIds=['A','OTHER'];if(kind==='empty')value.request=' ';if(kind==='unknown')delete snapshot.state.selected_candidates.A;if(kind==='invalidScope')snapshot.state.approvals.production.valid=false;expect(()=>assertImageRevision(value,snapshot,budget)).toThrow(/图片、范围或额度已变化/);});
it('does not alter legacy callers',()=>{expect(()=>assertImageRevision({assetIds:['A'],request:'legacy'}, {}, '')).not.toThrow();});
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { fixture as controllerFixture, user } from './maxFixture.mjs';
it('the real runner rejects a stale card before changing job/controller state or calling a model',async()=>{
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'studio-card-revision-'));let runner;
 try{
  const controller=createMaxController(profile),id='card-revision';const {controls,choices}=await controllerFixture(controller,id);await controller.command(id,'bind-bundle',controls);
  const job={id,projectId:'test',status:'waiting',createdAt:new Date().toISOString(),skillVersion:'6.0-commercial-v1-studio.3',waiting:{kind:'outline',version:'seed'},prompt:'unchanged',input:{id:'test',assets:[]},models:[],settings:choices,evidence:'retained',optionsSource:user,outlineDraft:{directions:controls.directions,plan:controls.plan,typography:controls.typography}};
  const jobPath=path.join(controller.root(id),'studio-job.json');await fs.writeFile(jobPath,JSON.stringify(job));let calls=0;
  runner=createSkillRunner({profile,controller,models:{call:async()=>{calls++;throw Error('unexpected');},text:async()=>{calls++;throw Error('unexpected');}},materials:{},registry:{},lovart:{}});
  const before=await fs.readFile(jobPath,'utf8');const state=JSON.stringify((await controller.snapshot(id)).state);
  await expect(runner.control(id,'revise',{assetIds:['D1-0'],request:'only this image',expectedRevision:{assetId:'D1-0',attemptId:'obsolete',sha256:'old',budgetVersion:'old'}})).rejects.toThrow(/图片、范围或额度已变化/);
  expect(calls).toBe(0);expect(await fs.readFile(jobPath,'utf8')).toBe(before);expect(JSON.stringify((await controller.snapshot(id)).state)).toBe(state);
 }finally{if(runner)await runner.whenIdle('card-revision');if(path.dirname(profile)!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('studio-card-revision-'))throw Error('Unsafe cleanup');await fs.rm(profile,{recursive:true,force:true});}
},30000);
