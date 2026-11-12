import { it, expect } from 'vitest';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { workflowStages } from '../desktop/workflow-stages.cjs';
const config = { id: 'text', baseUrl: 'https://example.invalid', modelId: 'test', concurrency: 1 };
it('continues truncated JSON without increasing settings or exposing partial output as complete', async () => {
  const requests = [], saved = [];
  const client = createStudioModels({ list: async()=>[] }, async input => {
    requests.push(input);
    return requests.length === 1 ? {ok:false,outputTruncated:true,partialText:'{"name":"产品',error:'length'} : {ok:true,text:'","size":1600}'};
  });
  const value = await client.text(config,'返回完整需求 JSON',[],undefined,'',e=>{if(e.partialText)saved.push(e);});
  expect(JSON.parse(value)).toEqual({name:'产品',size:1600});
  expect(requests[1].messages.at(-2).content).toBe('{"name":"产品');
  expect(requests[1].config).toEqual(config);
  expect(saved).toHaveLength(1);
});
it('bounds text continuation and resumes persisted text on a later request', async()=>{
  let calls=0, checkpoint;
  const client=createStudioModels({list:async()=>[]},async()=>{calls++;return {ok:false,outputTruncated:true,partialText:'x',error:'length'};});
  await expect(client.text(config,'long',[],undefined,'',e=>{if(e.partialText)checkpoint=e;})).rejects.toThrow('单轮续写上限');
  expect(calls).toBe(4); expect(checkpoint.partialText).toBe('xxxx');
  const resumed=createStudioModels({list:async()=>[]},async input=>{expect(input.messages.at(-2).content).toBe('xxxx');return {ok:true,text:'done'};});
  expect(await resumed.text(config,'long',[],undefined,'',undefined,checkpoint)).toBe('xxxxdone');
});
it('does not blindly retry reasoning-only truncation, network errors, or image calls',async()=>{
  for(const result of [{ok:false,outputTruncated:true,error:'length'},{ok:false,error:'network'}]){
    let calls=0;const client=createStudioModels({list:async()=>[]},async()=>{calls++;return result;});
    await expect(client.text(config,'test')).rejects.toThrow(); expect(calls).toBe(1);
  }
  let calls=0;const client=createStudioModels({list:async()=>[]},async()=>{calls++;return {ok:false,taskId:'paid-1',error:'network'};});
  await expect(client.call(config,'image')).rejects.toMatchObject({taskId:'paid-1'});expect(calls).toBe(1);
});
it('keeps required choices visible even when automatic progress is enabled',()=>{
  const state=workflowStages({status:'waiting',milestones:{intake:{completedAt:'now'}},waiting:{kind:'options'}},{state:{}});
  expect(state[0].status).toBe('waiting');expect(state[1].status).toBe('pending');
});
it('keeps missing-material questions at intake even after the reading milestone', () => {
  const state = workflowStages({ status: 'waiting', milestones: { intake: { completedAt: 'now' } }, waiting: { kind: 'intake' } }, { state: {} });
  expect(state[0].status).toBe('waiting'); expect(state[1].status).toBe('pending');
});
