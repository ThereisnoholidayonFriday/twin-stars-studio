import {it,expect} from 'vitest';
import {preserveRejectedCandidate} from '../desktop/control-binding-recovery.cjs';
import {runFailure} from '../desktop/run-failure.cjs';
const job={id:'run',projectId:'project'};
it('archives byte-equivalent facts, approvals and budgets without mutating accepted data',async()=>{
 const candidate={product_master:{facts:[{id:'F1',value:'10 ft'}]},policy:{budget:2},copy_master:{entries:[{approval:'pending'}]}};
 const before=JSON.stringify(candidate),writes=[];
 const args={job,roles:Object.keys(candidate),candidate,error:Object.assign(Error('bound reference mismatch'),{code:'REF_MISMATCH',details:{field:'F1'}}),write:async(...args)=>writes.push(structuredClone(args))};
 for(let restart=0;restart<2;restart++) {
  const error=await preserveRejectedCandidate(args).catch(e=>e);
  expect(runFailure(error)).toMatchObject({kind:'validation',code:'CONTROL_BIND_REJECTED',details:{automaticRegeneration:false}});
 }
 expect(JSON.stringify(candidate)).toBe(before);expect(writes[1]).toEqual(writes[0]);expect(writes[0][2].candidate).toEqual(candidate);
});
it('a diagnostic persistence failure remains a storage failure, not permission to regenerate',async()=>{
 const storage=Object.assign(Error('disk full'),{category:'storage',code:'ENOSPC'});
 await expect(preserveRejectedCandidate({job,roles:['research'],candidate:{research:{}},error:Error('reject'),write:async()=>{throw storage;}})).rejects.toBe(storage);
});
it('does not mask an original storage failure by attempting another write',async()=>{
 let writes=0;const error=Object.assign(Error('disk full'),{category:'storage'});
 await expect(preserveRejectedCandidate({job,roles:[],candidate:{},error,write:async()=>writes++})).rejects.toBe(error);expect(writes).toBe(0);
});

it('keeps revision and input changes in separate immutable records, never applies an archive',async()=>{
 const writes=[];const base={job,roles:['research'],candidate:{research:{findings:[]}},error:Error('reject'),write:async(...args)=>writes.push(args)};
 for(const binding of [{revision:1,inputHash:'a'},{revision:2,inputHash:'a'},{revision:1,inputHash:'b'}]) await preserveRejectedCandidate({...base,binding}).catch(()=>{});
 expect(new Set(writes.map(row=>row[1])).size).toBe(3);
 expect(writes.map(row=>row[2].binding)).toEqual([{revision:1,inputHash:'a'},{revision:2,inputHash:'a'},{revision:1,inputHash:'b'}]);
});

it('recovers the same diagnostic identity after commit succeeded but acknowledgement was lost',async()=>{
 const records=new Map();let lost=true;
 const args={job,roles:['research'],candidate:{research:{}},error:Error('reject'),write:async(_id,ref,value)=>{
  records.set(ref,structuredClone(value));if(lost){lost=false;throw Object.assign(Error('lost save acknowledgement'),{category:'storage'});}
 }};
 await expect(preserveRejectedCandidate(args)).rejects.toMatchObject({category:'storage'});
 await expect(preserveRejectedCandidate(args)).rejects.toMatchObject({code:'CONTROL_BIND_REJECTED'});
 expect(records.size).toBe(1);
});
