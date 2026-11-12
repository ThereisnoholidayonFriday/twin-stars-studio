// Local-only annotation preview using production components and isolated sample data.
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App';
import { initialState, makeProject } from '../src/data';
import { loadWorkspace, saveWorkspace } from '../src/storage';
import { initializeBrowserAppearance } from '../src/browserAppearance';
import '../src/styles.css';
import '../src/apple-ui.css';
import '../src/browser-ios.css';
import '../src/browser-ios-surfaces.css';

initializeBrowserAppearance();
const projectId = 'conversation-preview', runId = 'preview-run';
const model = { id:'preview-leader', name:'GPT-6 Astra', provider:'界面预览', modelId:'preview-only', baseUrl:'https://offline.invalid', capabilities:['text','vision'], category:'reasoning', status:'unverified', concurrency:1 };
const listeners = new Set<(event: any) => void>();
let mode = sessionStorage.getItem('conversation-preview-state') || 'blocked';
const previewStartedAt = new Date().toISOString();
const run = () => ({ id:runId, projectId, status:mode, label:'读取项目资料', skillVersion:'6.0-commercial-v1-studio.3', updatedAt:mode, workerActive:mode==='running',
  settings:{ analysisModelId:model.id, generation_route:'api', sample_mode:'representative', grade:'A' }, assets:[], assetTasks:[],
  coverage:mode==='running'?[]:Array.from({length:55},(_,i)=>({file:i>=53?'00_原生PNG':'示例资料-'+(i+1),total:1,analyzed:i>=53&&mode!=='waiting'?0:1,readError:i>=53&&mode==='blocked'})),
  ...(['running','paused'].includes(mode)?{activity:{label:'读取示例图需文档',reading:{folderName:'户外伞（示例）',file:'图需文档/HY21BDC图需.xlsx',completedFiles:12,totalFiles:55,completed:50,total:68},model:{stage:'requesting',startedAt:previewStartedAt}}}:{}),
  stages:[{key:'intake',title:'读取项目资料',status:mode==='blocked'?'blocked':mode==='waiting'?'complete':'active',next:'确认制作选项'}],
  ...(mode==='blocked'?{failure:{kind:'parse',message:'部分文件解析未完成。'}}:{}),
  ...(mode==='waiting'?{waiting:{kind:'options',version:1},gradeInfo:{document_grades:[],document_grade_gap:'missing'},briefDefaults:{product_name:'户外伞'}}:{}),
});
window.studioDesktop = {services:{
  onEvent: (fn: (event:any)=>void) => { listeners.add(fn); return ()=>listeners.delete(fn); },
  call: async (action: string) => {
    if(action==='runs.get'||action==='coordinator.current') return {ok:true,data:run()};
    if(action==='learning.observe') return {ok:true,data:{added:[]}};
    if(action==='tasks.list') return {ok:true,data:{tasks:[],hasMore:false}};
    return {ok:false,error:'这是界面预览，示例数据不会发起模型调用。'};
  },
}} as any;
if (!await loadWorkspace()) {
  const state = initialState();
  const project = makeProject('户外伞 · 界面预览', 'set', false);
  Object.assign(project, {id:projectId,kind:'decision',mode:'workbench',autoRunPaused:true,assets:[],documents:[],tasks:[],requirements:[],skillRunId:runId,participantModelIds:[model.id],activeChatModelId:model.id,
    linkedFolders:[{id:'preview-folder',name:'户外伞',path:'D:/示例资料/户外伞',linkedAt:new Date().toISOString()}],
    messages:[{id:'preview-user',role:'user',text:'根据产品图和图需制作户外伞套图，你来主导，先确认方案和样图。',time:new Date().toISOString()}],composerDraft:[] });
  Object.assign(state,{projects:[project],models:[model],personas:[],activeProjectId:project.id,activeMode:'workbench',view:'workbench',sidebarCollapsed:true});
  await saveWorkspace(state);
}
function Preview() {
  return <><div className="annotation-preview-bar"><span>界面预览 · 示例资料 · 不调用 API</span><label>查看状态 <select defaultValue={mode} onChange={event=>{mode=event.target.value;sessionStorage.setItem('conversation-preview-state',mode);listeners.forEach(fn=>fn({id:runId,service:'runs'}));}}><option value="blocked">资料待处理</option><option value="running">读取中</option><option value="waiting">确认制作选项</option><option value="paused">已暂停</option></select></label></div><App/></>;
}
const style=document.createElement('style');style.textContent='.annotation-preview-bar{height:36px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 18px;background:#edf4ff;color:#325b86;font:12px system-ui}.annotation-preview-bar label{display:flex;align-items:center;gap:8px}.annotation-preview-bar select{font:inherit;border:0;background:transparent;color:inherit}.annotation-preview-bar~.studio-shell{height:calc(100dvh - 36px)!important;min-height:0!important}';document.head.append(style);
createRoot(document.getElementById('root')!).render(<Preview/>);
