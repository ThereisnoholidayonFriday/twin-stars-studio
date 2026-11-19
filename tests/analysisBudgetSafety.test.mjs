import {createSkillRunner} from '../desktop/skill-runner.cjs';
import {it,expect,afterEach,vi} from 'vitest';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {reserveAnalysis,analysisSummary,extendAnalysis} from '../desktop/analysis-budget.cjs';
import {createCallLedger} from '../desktop/call-ledger.cjs';
import {atomic,read} from '../desktop/service-storage.cjs';
const dirs=[];afterEach(async()=>{for(const p of dirs.splice(0))await fs.rm(p,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
async function setup(){const p=await fs.mkdtemp(path.join(os.tmpdir(),'audit-budget-'));dirs.push(p);return p;}
const state=()=>({schema:1,limits:{calls:3,tokens:100,retries:2},requests:{},extensions:[]});
it.each(['missing-limit','string-limit','negative-reservation','unsafe-total'])('blocks malformed saved budget before transport (%s)',async kind=>{
 const p=await setup(),s=state();if(kind==='missing-limit')delete s.limits.tokens;
 if(kind==='string-limit')s.limits.tokens='unlimited';
 if(kind==='negative-reservation')s.requests.old={reservedTokens:-5,reportedTokens:null,retry:false};
 if(kind==='unsafe-total'){s.requests.a={reservedTokens:Number.MAX_SAFE_INTEGER,reportedTokens:null,retry:false};s.requests.b={reservedTokens:2,reportedTokens:null,retry:false};}
 const file=path.join(p,'skill-runs','r','analysis-budget.json');await atomic(file,s);const before=await fs.readFile(file,'utf8');const invoke=vi.fn(async()=>({ok:true,text:'no'}));
 await expect(createCallLedger(p).run({maxOutputTokens:1},'chat',{runId:'r',callId:'new'},invoke)).rejects.toMatchObject({category:'storage',code:'RECOVERY_INVALID'});
 expect(invoke).not.toHaveBeenCalled();expect(await fs.readFile(file,'utf8')).toBe(before);
});
it('rejects extension overflow without altering limits',async()=>{
 const p=await setup(),s=state();s.limits.tokens=Number.MAX_SAFE_INTEGER;const file=path.join(p,'skill-runs','r','analysis-budget.json');await atomic(file,s);
 const summary=await analysisSummary(p,'r');await expect(extendAnalysis(p,'r',{version:summary.version,tokens:1},{})).rejects.toThrow();expect((await read(file)).limits.tokens).toBe(Number.MAX_SAFE_INTEGER);
});
it('reports a missing total separately when provider returned partial usage',async()=>{
 const p=await setup(),ledger=createCallLedger(p);await ledger.run({},'chat',{callId:'partial'},async()=>({ok:true,text:'done',usage:{input_tokens:40,output_tokens:20}}));
 expect(await ledger.list()).toMatchObject({tokens:0,missingUsage:0,missingTotalUsage:1});
});

it('does not migrate an unknown legacy token total as zero reservation',async()=>{
 const p=await setup();await atomic(path.join(p,'skill-runs','r','studio-job.json'),{settings:{analysisLimits:{calls:5,tokens:32768,retries:2}}});
 await atomic(path.join(p,'call-ledger','legacy.json'),{callId:'legacy',runId:'r',action:'chat',usage:{inputTokens:40,outputTokens:20}});
 await expect(reserveAnalysis(p,'r','next',{tokens:1})).rejects.toMatchObject({code:'ANALYSIS_BUDGET_EXHAUSTED'});
 expect(await analysisSummary(p,'r')).toMatchObject({used:{calls:1,tokens:32768},missingUsage:1});
});

it('keeps a run readable when its budget is corrupt, without resetting the budget',async()=>{
 const p=await setup(),root=id=>path.join(p,'skill-runs',id),file=path.join(root('r'),'analysis-budget.json');
 await atomic(path.join(root('r'),'studio-job.json'),{id:'r',projectId:'p',status:'paused',input:{assets:[],documents:[]},settings:{},models:[]});await atomic(file,{schema:1,limits:{},requests:{},extensions:[]});const before=await fs.readFile(file,'utf8');
 const runner=createSkillRunner({profile:p,controller:{root,snapshot:async()=>({state:{state:'initialized',attempts:[],approvals:{},selected_candidates:{},reviews:{}},controls:{}})},registry:{},materials:{},models:{}});
 try{expect(await runner.get('r')).toMatchObject({status:'blocked',analysisBudget:null,failure:{kind:'storage',code:'RECOVERY_INVALID'}});expect(await fs.readFile(file,'utf8')).toBe(before);}finally{await runner.shutdown();}
});

it.each([0,-1,'unlimited'])('never silently expands an explicitly invalid starting limit (%s)',async tokens=>{
 const p=await setup();await atomic(path.join(p,'skill-runs','r','studio-job.json'),{settings:{analysisLimits:{tokens}}});
 await expect(reserveAnalysis(p,'r','new',{tokens:1})).rejects.toMatchObject({category:'configuration',code:'ANALYSIS_LIMITS_INVALID'});
});
it.each(['mismatched','__proto__'])('rejects an invalid legacy ledger identity (%s)',async callId=>{
 const p=await setup();await atomic(path.join(p,'call-ledger',callId==='mismatched'?'other.json':'__proto__.json'),{callId,runId:'r',action:'chat',usage:{totalTokens:50}});
 await expect(reserveAnalysis(p,'r','new',{tokens:1})).rejects.toMatchObject({category:'storage',code:'RECOVERY_INVALID'});
});
import { validLimits, DEFAULT_LIMITS } from '../desktop/analysis-budget.cjs';
it.each(['corrupt', [], null, false, 42, new Date(), new Map(), Object.create({tokens:1})])('rejects non-plain starting limits without defaulting (%j)',value=>{expect(()=>validLimits(value)).toThrowError(expect.objectContaining({code:'ANALYSIS_LIMITS_INVALID'}));});
it.each([NaN, Infinity, -Infinity, null])('rejects invalid numeric fields (%s)',tokens=>{expect(()=>validLimits({tokens})).toThrowError(expect.objectContaining({code:'ANALYSIS_LIMITS_INVALID'}));});
it('preserves undefined defaults and compatible partial plain objects without mutation',()=>{expect(validLimits(undefined)).toEqual(DEFAULT_LIMITS);const partial={tokens:5};expect(validLimits(partial)).toEqual({...DEFAULT_LIMITS,tokens:5});expect(partial).toEqual({tokens:5});expect(validLimits(Object.assign(Object.create(null),{calls:2}))).toEqual({...DEFAULT_LIMITS,calls:2});});
it.each(['corrupt',[],null,false,42])('blocks malformed limits in a legacy job before transport or budget creation (%j)',async analysisLimits=>{const p=await setup(),jobFile=path.join(p,'skill-runs','r','studio-job.json'),budget=path.join(p,'skill-runs','r','analysis-budget.json');await atomic(jobFile,{settings:{analysisLimits}});const before=await fs.readFile(jobFile,'utf8'),invoke=vi.fn(async()=>({ok:true,text:'forbidden'}));await expect(createCallLedger(p).run({},'chat',{runId:'r',callId:'new'},invoke)).rejects.toMatchObject({code:'ANALYSIS_LIMITS_INVALID'});expect(invoke).not.toHaveBeenCalled();expect(await fs.readFile(jobFile,'utf8')).toBe(before);await expect(fs.stat(budget)).rejects.toMatchObject({code:'ENOENT'});expect(await fs.readdir(path.dirname(budget))).toEqual(['studio-job.json']);});
