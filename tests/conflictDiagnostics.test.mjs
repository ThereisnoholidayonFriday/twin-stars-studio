import {it,expect} from 'vitest';
import {mergePages} from '../desktop/control-pages.cjs';
import {normalizeControlEnvelope} from '../desktop/source-control-envelope.cjs';
import {runFailure} from '../desktop/run-failure.cjs';
it('exposes both sides of a record conflict without changing either input',()=>{
 const left={product_master:{facts:[{fact_id:'F1',value:'10 ft',source:{path:'original'}}]}},right={product_master:{facts:[{fact_id:'F1',value:'12 ft',source:{path:'incoming'}}]}};
 const before=JSON.stringify([left,right]);let error;try{mergePages(left,right);}catch(e){error=e;}
 const failure=runFailure(error);expect(failure.recovery).toBe('review-source-conflict');
 expect(failure.details).toMatchObject({comparisonKind:'accepted-vs-incoming',identity:'fact_id:F1',bodyChanged:false});
 expect(failure.details.expected).toContain('10 ft');expect(failure.details.actual).toContain('12 ft');
 expect(failure.details.acceptedHash).not.toBe(failure.details.incomingHash);expect(JSON.stringify([left,right])).toBe(before);
});
it('normalizes legacy header conflicts without treating retained values as verified original evidence',()=>{
 let error;try{normalizeControlEnvelope({product_master:{product_id:'new'}},{product_master:{product_id:'old'}});}catch(e){error=e;}
 expect(runFailure(error)).toMatchObject({recovery:'review-source-conflict',details:{role:'product_master',field:'product_id',comparisonKind:'accepted-vs-incoming',expected:'"old"',actual:'"new"'}});
});
it('bounds preview sizes without losing full-value hashes',()=>{
 let error;try{mergePages({value:'a'.repeat(20000)},{value:'b'.repeat(20000)});}catch(e){error=e;}
 const detail=runFailure(error).details;expect(detail.expected.length).toBeLessThanOrEqual(4000);expect(detail.previewTruncated).toBe(true);expect(detail.acceptedHash).toMatch(/^[a-f0-9]{64}$/);
});
