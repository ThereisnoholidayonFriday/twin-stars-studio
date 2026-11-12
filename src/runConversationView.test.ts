import { expect, it } from 'vitest';
import { runConversationView } from './runConversationView';

it('distinguishes local parsing, model analysis and summary before showing options', () => {
  const run = { status: 'running', stages: [{ key: 'intake', status: 'active', title: '读取本地资料' }] };
  expect(runConversationView({ ...run, activity: { label: '扫描并解析关联资料' } }).title).toBe('解析项目资料');
  expect(runConversationView({ ...run, activity: { label: '读取产品图' } }).title).toBe('读取与分析资料');
  expect(runConversationView({ ...run, activity: { label: '汇总已完成的资料阅读记录' } }).title).toBe('整理资料结论与制作选项');
  expect(runConversationView({ ...run, status: 'waiting', waiting: { kind: 'options' } }).title).toBe('确认制作选项');
});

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
