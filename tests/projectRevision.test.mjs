import { it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createMaxController} from '../desktop/max-controller.cjs';
import {createSkillRunner} from '../desktop/skill-runner.cjs';
import {mergeDirectionRevision} from '../desktop/direction-revision.cjs';
import {fixture,promptFixture,template,user} from './maxFixture.mjs';

it('keeps protected scope and other directions immutable when merging model revisions',()=>{
 const base={directions:{directions:[{direction_id:'D1',core_concept:'one'},{direction_id:'D2',core_concept:'two'}],outline_confirmation:{}},typography:{profiles:[]},plan:{assets:[{asset_id:'A',logical_asset_id:'L',direction_id:'D1',width:1200,visible_copy_ids:['C'],creative_controls:{old:true}},{asset_id:'B',direction_id:'D2',width:1200}]}};
 const next=structuredClone(base);next.directions.directions[0].core_concept='revised';next.directions.directions[1].core_concept='unwanted';Object.assign(next.plan.assets[0],{width:42,logical_asset_id:'new',creative_controls:{new:true}});next.plan.assets[1].width=42;
 const merged=mergeDirectionRevision(base,next,'D1');expect(merged.plan.assets[0]).toMatchObject({width:1200,logical_asset_id:'L',visible_copy_ids:['C'],creative_controls:{new:true}});expect(merged.plan.assets[1]).toEqual(base.plan.assets[1]);expect(merged.directions.directions[1]).toEqual(base.directions.directions[1]);expect(merged.directions.outline_confirmation).toBeUndefined();
 next.plan.assets[0].asset_id='renamed';expect(()=>mergeDirectionRevision(base,next,'D1')).toThrow('重命名');
});
it('scoped direction and sample revisions resume through the pinned controller, preserve siblings, invalidate old confirmation and enforce budgets',async()=>{
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'studio-revision-'));let runner;
 try {
 const controller=createMaxController(profile),id='revision';const {controls,choices,png}=await fixture(controller,id);
 await controller.command(id,'bind-bundle',controls);
 const model={id:'test',modelId:'fixture',baseUrl:'https://example.com',protocol:'openai',capabilities:['chat','vision','image','edit']};let generated=0,edited=0;
 const models={call:async(_m,action)=>action==='image'?{ok:true,images:['data:image/png;base64,'+png.toString('base64')],taskId:'generated-'+(++generated)}:{ok:true},text:async(_m,prompt)=>{
   if(prompt.includes('必须返回仅含')){
     const role=prompt.match(/必须返回仅含 (.*?) 的 JSON/)[1];let source;
     if(['prompt_source','revision_ledger','prompt_package'].includes(role)) source=await promptFixture((await controller.effective(id)).controls);
     else {source=structuredClone(controls);source.directions.directions[0].core_concept='增加留白的修订方向';source.plan.assets[0].creative_controls.design.layout_targets='产品保持完整，增加留白';}
     return JSON.stringify({[role]:source[role]});
   }
   if(prompt.startsWith('只修订这张图')){edited++;return JSON.stringify({prompt_sections:{产品证据与绝对保持:'保持蓝色方形，增加左侧留白。'}});}
   if(prompt.includes('只返回一份逐图审核')){
     const result=(await template('visual-qa-delivery/references/qa-result-v6.template.json')).assets[0],packet=JSON.parse(prompt.split('控制面审核包:')[1]);result.methods=['actual_image_inspection','usage_context_inspection'];result.observations=['Synthetic test pixels'];result.overall_status='pass';for(const gate of Object.values(result.hard_gates)){gate.status='pass';gate.evidence=['Synthetic test pixels'];}
     result.quality_score={grade:'B',total:100,dimensions:Object.fromEntries(Object.entries({product_requirements:25,physical_logic:20,typography:20,composition_expression:25,image_quality:10}).map(([k,score])=>[k,{score,observations:['Synthetic test pixels']}]))};
     if(packet.revision_request)result.revision_check={revision_id:packet.revision_request.revision_id,changes:packet.revision_request.observable_changes.map(target=>({target,status:'pass',evidence:['Synthetic revised pixels']})),protected_items:packet.revision_request.protected_items.map(target=>({target,status:'pass',evidence:['Synthetic protected pixels']}))};
     return JSON.stringify(result);
   }
   return 'Synthetic observations';
 }};
 const job={id,projectId:'test-project',coordinator:true,status:'waiting',createdAt:new Date().toISOString(),skillVersion:'6.0-commercial-v1-studio.3',waiting:{kind:'outline',version:'seed'},prompt:'Synthetic request',input:{id:'test-project',assets:[]},models:[model],settings:{...choices,analysisModelId:'test',visionModelId:'test',imageModelId:'test',reviewModelId:'test',publicQuery:'chair'},evidence:'Synthetic complete reading',optionsSource:user,researchDone:true,outlineDraft:{directions:controls.directions,plan:controls.plan,typography:controls.typography}};
 await fs.writeFile(path.join(controller.root(id),'studio-job.json'),JSON.stringify(job));
 runner=createSkillRunner({profile,controller,models,materials:{},registry:{},lovart:{}});
 await expect(runner.control(id,'revise-direction',{waitingVersion:'stale',directionId:'D1',request:'改方向'})).rejects.toThrow('问题已更新');
 await runner.control(id,'revise-direction',{waitingVersion:'seed',directionId:'D1',request:'更多留白'});await runner.whenIdle(id);
 let state=await runner.get(id);expect(state.waiting?.kind,state.error).toBe('outline');expect(generated).toBe(0);expect(state.outline.directions.directions[0].core_concept).toContain('修订');expect(state.outline.directions.directions[1]).toEqual(controls.directions.directions[1]);
 await runner.confirm(id,{...state.waiting});await runner.whenIdle(id);state=await runner.get(id);expect(state.waiting?.kind,state.error).toBe('direction');expect(generated).toBe(3);
 const before=await controller.snapshot(id),oldQuestion=state.waiting;
 await runner.control(id,'revise-sample',{waitingVersion:state.waiting.version,directionId:'D2',request:'增加左侧留白'});await runner.whenIdle(id);state=await runner.get(id);expect(state.waiting?.kind,state.error).toBe('direction');expect(generated).toBe(4);expect(edited).toBe(1);expect(state.waiting.version).not.toBe(oldQuestion.version);
 let after=await controller.snapshot(id);const preservedPrompt=structuredClone(after.controls.prompt_source.asset_layers.find(a=>a.asset_id==='D2-0'));for(const d of ['D1','D3'])expect(after.state.selected_candidates[d+'-0']).toBe(before.state.selected_candidates[d+'-0']);expect(after.state.selected_candidates['D2-0']).not.toBe(before.state.selected_candidates['D2-0']);expect(state.assetTasks.find(a=>a.assetId==='D2-0').used).toBe(2);
 await expect(runner.confirm(id,{...oldQuestion,direction:'D1'})).rejects.toThrow('过期');
 await expect(runner.control(id,'revise-sample',{waitingVersion:state.waiting.version,directionId:'D2',request:'再改'})).rejects.toThrow('额度已用完');expect(generated).toBe(4);
 // Revising a direction after samples requires a new outline confirmation before spending a call.
 await runner.control(id,'revise-direction',{waitingVersion:state.waiting.version,directionId:'D3',request:'调整第三方向的构图'});await runner.whenIdle(id);state=await runner.get(id);expect(state.waiting?.kind,state.error).toBe('outline');expect(generated).toBe(4);
 await runner.confirm(id,{...state.waiting});await runner.whenIdle(id);state=await runner.get(id);expect(state.waiting?.kind,state.error).toBe('direction');expect(generated).toBe(5);
 after=await controller.snapshot(id);expect(after.controls.prompt_source.asset_layers.find(a=>a.asset_id==='D2-0')).toEqual(preservedPrompt);expect(after.state.selected_candidates['D1-0']).toBe(before.state.selected_candidates['D1-0']);expect(state.assetTasks.find(a=>a.assetId==='D2-0').used).toBe(2);expect(state.assetTasks.find(a=>a.assetId==='D3-0').used).toBe(2);expect(after.state.approvals.production?.valid).not.toBe(true);expect(state.revisionHistory).toHaveLength(3);
 }finally{if(runner)await runner.whenIdle('revision');if(path.dirname(profile)!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('studio-revision-'))throw Error('Unsafe cleanup');await fs.rm(profile,{recursive:true,force:true});}
},90000);
