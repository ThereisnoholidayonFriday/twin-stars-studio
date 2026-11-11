import { expect, it } from 'vitest';
import { runConversationView } from './runConversationView';

it('does not present unparsed or failed files as complete',()=>{
  const view=runConversationView({status:'blocked',failure:{kind:'parse'},coverage:[{file:'good',total:3,analyzed:3},{file:'partial',total:3,analyzed:2},{file:'unparsed',total:0,readError:true},{file:'empty',total:0}]});
  expect(view).toEqual({title:'文件待补读',progress:'资料 1/4 个文件已读'});
});
it('keeps unknown results, failed saves and unreviewed delivery explicit',()=>{
  expect(runConversationView({status:'blocked',failure:{kind:'model_unknown'}}).title).toBe('请求结果待核对');
  expect(runConversationView({status:'complete',storage:{state:'failed'}}).title).toBe('保存待恢复');
  expect(runConversationView({status:'delivered_unreviewed'}).title).toContain('尚未审核');
});
it('uses confirmed review counts, never self checks or assets outside the scope',()=>{
  const view=runConversationView({status:'running',assetTasks:[{inScope:true,selfChecked:true},{inScope:true,reviewed:true},{inScope:false,reviewed:true}]});
  expect(view.progress).toBe('终检通过 1/2 张');
});
