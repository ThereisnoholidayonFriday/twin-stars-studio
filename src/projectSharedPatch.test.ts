import { it, expect } from 'vitest';
import { makeProject } from './data';
import { mergeSharedPatch } from './projectSharedPatch';
it('retains concurrent canvas outputs and material deletion when an old request finishes',()=>{
  const base=makeProject('shared','fine',true),old=base.assets[0];
  const a={...old,id:'output-a'},b={...old,id:'output-b'};
  const current={...base,assets:[{...old,deletedAt:'now'},a]};
  const patch=mergeSharedPatch(current,{assets:[...base.assets,b]},base);
  expect(patch.assets!.map(a=>a.id)).toEqual([old.id,'output-a','output-b']);
  expect(patch.assets![0].deletedAt).toBe('now');
});
