import { expect, it } from 'vitest';
import { coordinatorAssignments } from './projectCoordinator';
// @ts-expect-error Contract test intentionally imports the untyped Electron CommonJS implementation.
import { usable } from '../desktop/project-coordinator.cjs';
import type { ModelConfig, Project } from './types';
const roleKeys = ['analysisModelId','visionModelId','imageModelId','reviewModelId'] as const;
it('matches backend eligibility for every declared capability combination and every role', () => {
  const caps = ['text','vision','image','edit','mask'];
  for (let mask=0; mask<32; mask++) {
    const model = { id:'m', baseUrl:'https://test.invalid', modelId:'m', category:'image', capabilities:caps.filter((_,i)=>mask&(1<<i)) } as ModelConfig;
    const project = { participantModelIds:['m'], nodes:[] } as unknown as Project;
    const assignments = coordinatorAssignments(project,[model]);
    for (const key of roleKeys) expect(!!assignments.find(r=>r.key===key)?.selected, `${key}: ${model.capabilities}`).toBe(usable(model,key));
  }
});
it('rejects an explicitly selected edit-only model without silently substituting another', () => {
  const model = {id:'edit',baseUrl:'https://test.invalid',modelId:'m',capabilities:['edit']} as ModelConfig;
  const valid = {...model,id:'both',capabilities:['image','edit']} as ModelConfig;
  const project = {participantModelIds:['edit','both'],coordinator:{imageModelId:'edit'},nodes:[]} as unknown as Project;
  const row = coordinatorAssignments(project,[model,valid]).find(r=>r.key==='imageModelId')!;
  expect(row.selected).toBeUndefined(); expect(row.candidates.map(m=>m.id)).toEqual(['both']); expect(row.issue).toContain('不可用');
});
