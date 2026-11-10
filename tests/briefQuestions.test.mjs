import {it,expect} from 'vitest';
import {briefQuestions,pendingBrief,briefVersion,acceptBrief} from '../desktop/brief-questions.cjs';
import {assertSourceBinding,budgetVersion} from '../desktop/decision-bindings.cjs';
it('asks only consequential gaps in batches of three, keeps answers and rejects stale/extra answers',()=>{
 const rows=Array.from({length:4},(_,i)=>({critical:true,kind:'output_size',question:'尺寸 '+i,source:'brief page '+i}));
 const job={evidence:'same evidence',briefQuestions:briefQuestions([...rows,{critical:false,kind:'required_copy',question:'routine copy',source:'x'},{critical:true,kind:'proof_of_claim',question:'证明',source:'x'}],'same evidence')};
 expect(job.briefQuestions).toHaveLength(4);expect(pendingBrief(job)).toHaveLength(3);
 const request={version:briefVersion(job),answers:Object.fromEntries(pendingBrief(job).map(q=>[q.id,'1200x1200']))};
 const accepted=acceptBrief(job,request);expect(accepted).toHaveLength(3);
 expect(()=>acceptBrief(job,{...request,answers:{...request.answers,extra:'wrong'}})).toThrow('完整回答');
 job.briefAnswers=Object.fromEntries(accepted.map(q=>[q.id,q.answer]));expect(pendingBrief(job)).toHaveLength(1);
 expect(()=>acceptBrief(job,request)).toThrow('更新');
 expect(briefQuestions(rows,'changed evidence')[0].id).not.toBe(job.briefQuestions[0].id);
});
it('binds source consent to the displayed version, scope and hash and detects changed budgets',()=>{
 const job={waiting:{kind:'source',version:'v1'}};
 const snapshot={controls:{policy:{commercial_workflow:{source_export:{enabled:true,asset_ids:['A']}}},plan:{}},state:{attempts:[{attempt_id:'a1',image:{sha256:'h1'}}],selected_candidates:{A:'a1'},approvals:{production:{asset_ids:['A']}}}};
 const expected={waitingVersion:'v1',attemptId:'a1',sha256:'h1'};
 expect(assertSourceBinding(job,snapshot,'A',expected).attempt_id).toBe('a1');
 for(const bad of [undefined,{...expected,sha256:'h2'},{...expected,waitingVersion:'old'},{...expected,attemptId:'old'}])expect(()=>assertSourceBinding(job,snapshot,'A',bad)).toThrow('更新');
 const version=budgetVersion(snapshot);snapshot.state.attempts.push({attempt_id:'a2'});expect(budgetVersion(snapshot)).not.toBe(version);
});
