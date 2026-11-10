import {it,expect} from 'vitest';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {createMaxController} from '../desktop/max-controller.cjs';import {createSkillRunner} from '../desktop/skill-runner.cjs';
import {briefQuestions,briefVersion,pendingBrief} from '../desktop/brief-questions.cjs';
import {fixture} from './maxFixture.mjs';
it('persists consequential answers, advances batches then waits for explicit options without model calls',async()=>{
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'studio-brief-dialogue-'));let runner;
 try{
  const controller=createMaxController(profile),id='brief';const {controls,choices}=await fixture(controller,id);await controller.command(id,'bind-bundle',controls);
  const job={id,projectId:'p',skillVersion:'6.0-commercial-v1-studio.3',status:'waiting',createdAt:new Date().toISOString(),prompt:'requirements',input:{id:'p',assets:[]},models:[],settings:choices,evidence:'read evidence',coverage:[],gradeInfo:{document_grades:[]}};
  job.briefQuestions=briefQuestions(Array.from({length:4},(_,i)=>({kind:'output_size',critical:true,source:'brief page '+i,question:'image '+i+' dimensions?'})),job.evidence);
  job.waiting={kind:'intake',version:briefVersion(job),questions:pendingBrief(job)};
  await fs.writeFile(path.join(controller.root(id),'studio-job.json'),JSON.stringify(job));
  let calls=0;runner=createSkillRunner({profile,controller,models:{text:async()=>{calls++;throw Error('unexpected model');}},materials:{},registry:{},lovart:{}});
  const first={...job.waiting,answers:Object.fromEntries(job.waiting.questions.map(q=>[q.id,'1200x1600']))};
  await runner.confirm(id,first);await runner.whenIdle(id);let run=await runner.get(id);
  expect(run.waiting.kind).toBe('intake');expect(run.waiting.questions).toHaveLength(1);
  await expect(runner.confirm(id,first)).rejects.toThrow('过期');
  await runner.confirm(id,{...run.waiting,answers:{[run.waiting.questions[0].id]:'750x1000'}});await runner.whenIdle(id);run=await runner.get(id);
  expect(run.waiting.kind).toBe('options');expect(calls).toBe(0);
  const saved=JSON.parse(await fs.readFile(path.join(controller.root(id),'studio-job.json'),'utf8'));expect(Object.keys(saved.briefAnswers)).toHaveLength(4);expect(saved.prompt).toContain('750x1000');expect(saved.optionsSource).toBeUndefined();
 }finally{if(runner)await runner.whenIdle('brief');if(path.dirname(profile)!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('studio-brief-dialogue-'))throw Error('Unsafe cleanup');await fs.rm(profile,{recursive:true,force:true});}
},30000);
