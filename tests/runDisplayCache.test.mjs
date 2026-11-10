import { it, expect } from 'vitest';
import { createRequire } from 'node:module';
const { createRunDisplayReader } = createRequire(import.meta.url)('../desktop/run-display-cache.cjs');
function fixture() {
  let revision = 1, reads = 0, broken = false, missing = false;
  const job = {id:'run',status:'running',input:{assets:[{url:'data:image/png;base64,'+'x'.repeat(4*1024*1024)}],linkedFolders:[{id:'folder'}],documents:[{id:'doc',content:'private-original'}]},evidenceImages:[{url:'original'}],models:[{id:'model',name:'Model',modelId:'m',apiKey:'secret'}],coverage:{completed:1}};
  const reader=createRunDisplayReader({stat:async()=>{if(missing)throw Object.assign(Error('missing'),{code:'ENOENT'});return{dev:1n,ino:1n,size:1n,mtimeNs:BigInt(revision),ctimeNs:BigInt(revision)}},readFile:async()=>{reads++;return broken?'invalid':JSON.stringify(job)}});
  return {reader,job,get reads(){return reads},change(){revision++},break(){broken=true;revision++},repair(){broken=false;revision++},remove(){missing=true}};
}
it('coalesces concurrent polls and retains metadata without original images or credentials',async()=>{
  const f=fixture();const [a,b]=await Promise.all([f.reader('run'),f.reader('run')]);
  expect(f.reads).toBe(1);expect(a).toEqual(b);expect(a).not.toBe(b);
  expect(a.input).toEqual({linkedFolders:[{id:'folder'}],documents:[{id:'doc'}]});
  expect(a.evidenceImages).toHaveLength(1);expect(a.models).toEqual([{id:'model',name:'Model',modelId:'m'}]);
  a.coverage.completed=999;a.status='blocked';
  expect((await f.reader('run')).coverage.completed).toBe(1);expect((await f.reader('run')).status).toBe('running');
  expect(f.reads).toBe(1);
});
it('invalidates on file versions, does not cache failures, and reports removed jobs',async()=>{
  const f=fixture();await f.reader('run');f.job.status='paused';f.change();
  expect((await f.reader('run')).status).toBe('paused');expect(f.reads).toBe(2);
  f.break();await expect(f.reader('run')).rejects.toThrow();f.repair();
  expect((await f.reader('run')).status).toBe('paused');expect(f.reads).toBe(4);
  f.remove();expect(await f.reader('run')).toBeNull();
});
