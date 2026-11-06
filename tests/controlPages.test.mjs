import {it,expect} from 'vitest';
import {mergePages} from '../desktop/control-pages.cjs';
it('merges large asset plans without losing stable IDs or accepting changed earlier records',()=>{
 let result;
 for(let page=0;page<25;page++)result=mergePages(result,{schema_version:'6.0',assets:Array.from({length:3},(_,i)=>({asset_id:'A'+(page*3+i),direction_id:'D1',width:1600}))});
 expect(result.assets).toHaveLength(75);
 expect(()=>mergePages(result,{assets:[{asset_id:'A0',direction_id:'D1',width:1024}]})).toThrow('冲突');
 expect(()=>mergePages(result,{schema_version:'7'})).toThrow('冲突');
});
it('does not confuse shared evidence source IDs with record identities',()=>{
 const result=mergePages({references:[{reference_id:'positive',source_id:'S1'}],evidence:[{source_id:'S1',locator:'p1'}]},{references:[{reference_id:'negative',source_id:'S1'}],evidence:[{source_id:'S1',locator:'p2'}]});
 expect(result.references).toHaveLength(2);expect(result.evidence).toHaveLength(2);
});
it('deduplicates equivalent records regardless of key order and rejects unsafe keys on the first page',()=>{
 expect(mergePages({assets:[{asset_id:'A',width:1600}]},{assets:[{width:1600,asset_id:'A'}]}).assets).toHaveLength(1);
 expect(()=>mergePages(undefined,JSON.parse('{"assets":[{"__proto__":{"polluted":true}}]}'))).toThrow('非法字段');
 expect({}.polluted).toBeUndefined();
});
