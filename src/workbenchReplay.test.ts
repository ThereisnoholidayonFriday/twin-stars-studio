import { describe, expect, it } from 'vitest';
import { makeProject } from './data';
import { compileInline } from './inlineContent';
import { prepareMessageReplay } from './workbenchReplay';
import type { DocumentAsset, Message, ModelConfig } from './types';

const model = {id:'original',name:'Original',capabilities:['text','vision']} as ModelConfig;
const document = {id:'original-doc',name:'original.txt',content:'Original reference'} as DocumentAsset;
function fixture() {
  const project = makeProject('Replay check','fine',true);
  const asset = project.assets[0];
  const user: Message = {id:'request',role:'user',text:'分析这张图片',time:'10:00',assetIds:[asset.id],documentIds:[document.id],inlineParts:[{type:'text',text:'分析这张图片'},{type:'image',id:asset.id,label:asset.name,version:String(asset.version)}]};
  const reply: Message = {id:'reply',role:'assistant',text:'Original answer',time:'10:01',modelId:model.id,action:'chat'};
  project.messages=[user,reply];
  project.composerDraft=[{type:'text',text:'Keep this unsent draft'}];
  return {project,asset,user,reply};
}
describe('message regeneration',()=>{
  it('reuses the source model and references without changing messages or the composer',()=>{
    const {project,asset,reply}=fixture();const before=JSON.stringify(project);
    const replay=prepareMessageReplay(project,reply,[model],[document,{id:'unrelated'} as DocumentAsset]);
    expect(compileInline(replay.text).images).toEqual([asset.id]);
    expect(compileInline(replay.text).members[0]).toMatchObject({type:'member',id:model.id});
    expect(replay.documents).toEqual([document]);
    expect(replay.direct).toBe(true);expect(replay.image).toBe(false);
    expect(JSON.stringify(project)).toBe(before);
  });
  it('refuses missing or replaced reference images',()=>{
    const {project,asset,reply}=fixture();asset.version+=1;
    expect(()=>prepareMessageReplay(project,reply,[model],[document])).toThrow('版本已变化');
    project.assets=[];expect(()=>prepareMessageReplay(project,reply,[model],[document])).toThrow('参考图已不可用');
  });
  it('refuses missing source documents instead of silently dropping them',()=>{
    const {project,reply}=fixture();expect(()=>prepareMessageReplay(project,reply,[model],[])).toThrow('文档缺失');
  });
  it('does not guess a replacement for a removed model',()=>{
    const {project,reply}=fixture();expect(()=>prepareMessageReplay(project,reply,[],[document])).toThrow('原生成模型已移除');
  });
  it('does not turn an original skill invocation into a plain model call',()=>{
    const {project,user,reply}=fixture();user.inlineParts!.push({type:'skill',id:'custom',label:'Custom'});
    expect(()=>prepareMessageReplay(project,reply,[model],[document])).toThrow('技能请求');
  });
  it('rejects a missing reply and does not borrow a later user request',()=>{
    const {project,reply}=fixture();project.messages.push({id:'later',role:'user',text:'Unrelated request',time:'11:00'});
    expect(()=>prepareMessageReplay(project,{...reply,id:'missing'},[model],[document])).toThrow('消息已不存在');
    expect(compileInline(prepareMessageReplay(project,reply,[model],[document]).text).text).toContain('分析这张图片');
  });
});
