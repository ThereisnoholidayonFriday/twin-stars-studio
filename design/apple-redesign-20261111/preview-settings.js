// Design-only views. Structure checked against the local v0.1.63 tag (49432268).
// Sample records stay in this page; no credentials, network requests or app data are used.
const capabilityOptions = [['text','文本对话'],['vision','图片理解'],['image','图片生成'],['edit','图片编辑'],['mask','局部重绘']];
const sampleModels = [
  {id:'one',name:'Studio One',modelId:'example-model-a',provider:'自定义 API',baseUrl:'https://api.example.invalid/v1',capabilities:['text','vision','image','edit','mask'],concurrency:1},
  {id:'two',name:'Studio Two',modelId:'example-model-b',provider:'自定义 API',baseUrl:'https://api.example.invalid/v1',capabilities:['text','vision'],concurrency:1},
];
let modelSearch='', capabilityFilter='all';
const field=(label,control)=>`<label class="form-field"><span>${label}</span>${control}</label>`;
const inputField=(label,value='',placeholder='',type='text')=>field(label,`<input aria-label="${label}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`);
const selectField=(label,options)=>field(label,`<select aria-label="${label}">${options.map(o=>`<option>${esc(o)}</option>`).join('')}</select>`);
const disclosure=(title,body,open=false)=>`<details class="settings-disclosure" ${open?'open':''}><summary>${title}</summary><div class="disclosure-body">${body}</div></details>`;
const group=(title,body)=>`<section class="settings-group">${title?`<h3>${title}</h3>`:''}<div class="settings-card form-card">${body}</div></section>`;
const toggle=(label,on=true)=>`<button type="button" class="settings-switch" role="switch" aria-label="${label}" aria-checked="${on}" data-action="setting-toggle"><span></span></button>`;
function modelList(){
  const list=sampleModels.filter(m=>(capabilityFilter==='all'||m.capabilities.includes(capabilityFilter))&&`${m.name} ${m.modelId} ${m.provider}`.toLowerCase().includes(modelSearch.toLowerCase()));
  return `<div class="model-list-heading between"><div><h2>已配置模型 <span class="badge">${list.length}</span></h2><p>同一模型可拥有多项能力，按当前任务调用。</p></div>${btn('添加模型','plus','model-add','primary')}</div>
    <div class="unified-model-list">${list.map(m=>`<article class="model-record" data-model-id="${m.id}">
      <div class="model-record-top"><span class="model-symbol">${icon('cpu')}</span><div class="grow"><div class="model-record-title"><h3>${m.name}</h3><span class="badge">演示配置</span></div><p>${m.provider} <span> / </span> <code>${m.modelId}</code></p></div><div class="model-actions">${ib('pencil','编辑 '+m.name,'model-edit:'+m.id)}${ib('trash-2','删除 '+m.name,'model-remove:'+m.id)}</div></div>
      <div class="model-meta"><span>${icon('link')}${m.baseUrl}</span><span>并发 ${m.concurrency}</span></div>
      <div class="model-capabilities">${m.capabilities.map(c=>`<span class="capability-chip">${capabilityOptions.find(([id])=>id===c)[1]}<small>未验证</small></span>`).join('')}</div>
      <div class="model-record-footer"><button disabled title="演示配置不可加入真实项目">${icon('arrow-right')}加入项目</button>${btn('连接测试 / 获取模型','plug','model-edit:'+m.id,'textbtn')}</div>
    </article>`).join('')||'<div class="settings-empty">没有匹配的模型</div>'}</div>`;
}
function modelSettings(){return `<section class="settings-group model-settings"><label class="model-search"><span class="label">查找模型</span><span class="search">${icon('search')}<input aria-label="搜索已配置模型" data-search="models" value="${esc(modelSearch)}" placeholder="搜索名称、模型 ID 或服务商"></span></label><div class="capability-filters" role="group" aria-label="按能力筛选模型">${[['all','全部能力'],...capabilityOptions].map(([id,label])=>`<button data-action="capability-filter:${id}" aria-pressed="${capabilityFilter===id}">${label}</button>`).join('')}</div><div id="model-results" aria-live="polite">${modelList()}</div></section><p class="settings-foot">列表使用示例配置展示布局；设计预览不会读取 API Key 或连接模型服务。</p>`}
function modelEditor(id){
  const model=sampleModels.find(m=>m.id===id);
  const selected=model?.capabilities||['text'];
  modal(model?'编辑模型服务':'添加模型',`<div class="model-editor"><fieldset class="capability-fieldset"><legend>模型能力 <span class="muted">可多选</span></legend><p>按服务商说明选择能力，同一模型可同时用于对话、看图、生成和编辑。</p><div class="capability-checkboxes">${capabilityOptions.map(([value,label])=>`<label><input type="checkbox" name="capability" value="${value}" ${selected.includes(value)?'checked':''}>${label}</label>`).join('')}</div></fieldset>
    ${inputField('接口地址 · Base URL',model?.baseUrl||'','https://api.example.com/v1','url')}
    ${field('API Key',`<div class="secret-field"><input id="model-key" aria-label="API Key" type="password" autocomplete="off" placeholder="粘贴密钥，本机免认证接口可留空">${ib('eye','显示密钥','reveal-key')}</div>`)}
    <div class="form-columns">${inputField('模型 ID',model?.modelId||'','服务商提供的模型标识')}${inputField('昵称（可选）',model?.name||'','默认使用模型 ID')}</div>
    ${disclosure('特殊接口路径',selectField('接口协议',['按接口地址自动选择','OpenAI 兼容 · Chat Completions','OpenAI · Responses','Claude · Messages','Gemini · 原生接口'])+inputField('模型列表路径','','/models')+inputField('文本请求路径','','/chat/completions')+inputField('图片生成路径','','/images/generations')+inputField('图片编辑路径','','/images/edits'))}
    <div class="editor-tools">${btn('获取可用模型','search','model-test','secondary')}${btn('测试连接','plug','model-test','secondary')}</div><p class="small">列表不可用时仍可手动填写模型 ID。</p>
    ${disclosure('逐项验证能力',`<p>手动调用，可能计费。每次仅验证所选能力。</p>${selectField('验证能力',capabilityOptions.filter(([id])=>selected.includes(id)).map(([,label])=>label))}${field('验证图片',`<input type="file" accept="image/*" aria-label="验证图片">`)}${field('黑白蒙版',`<input type="file" accept="image/*" aria-label="黑白蒙版">`)}${btn('验证所选能力','','model-test','secondary')}`)}
    <p class="small">此设计预览不发送请求、不保存密钥。</p></div>`,btn('清除密钥','','clear-key','textbtn')+cancel()+btn('保存配置','','save-config','primary'));
  document.querySelector('#dialog').classList.add('model-sheet');
  updateCapabilitySelection();
}
function updateCapabilitySelection(){const inputs=[...document.querySelectorAll('input[name=capability]')];const chosen=inputs.filter(i=>i.checked);inputs.forEach(i=>i.disabled=chosen.length===1&&i.checked);const select=document.querySelector('[aria-label="验证能力"]');if(select)select.innerHTML=capabilityOptions.filter(([id])=>chosen.some(i=>i.value===id)).map(([,label])=>`<option>${label}</option>`).join('')}
function projectSettings(){return group('',`<h2>秋日家居 · 产品视觉</h2><p class="small">任务默认使用已设置的模型，按能力分工；已有运行保留启动时的配置。</p>`)+`<div class="settings-group project-settings-groups">
  ${disclosure('模型分工（可选覆盖）',`<div class="form-columns">${['推理与策划','产品与资料识别','图片生成与修正','独立终检'].map(label=>selectField(label,['使用默认模型','Studio One','Studio Two'])).join('')}</div>`)}
  ${disclosure('记忆与来源管理',`<div class="between"><h3>项目记忆</h3>${toggle('启用项目记忆')}</div><p class="small">查看项目对话来源，管理已确认的记忆。</p>${inputField('搜索对话','','搜索全部对话内容、对话名称…')}${field('项目记忆',`<textarea aria-label="项目记忆" rows="3">保留产品原有比例与结构。浅色背景，柔和自然光。</textarea>`)}${btn('保存','','demo-save','secondary')}`)}
  ${disclosure('学习规则、撤回与备份',`<div class="between"><h3>规则与学习</h3>${toggle('本项目启用')}</div><p>采用 Twin Stars Max 的制作要求，结合你确认的经验约束总管执行。</p>${inputField('搜索有效经验','','搜索有效经验')}${btn('本地检索','','settings-demo','secondary')}<p class="small">规则详情、候选确认、撤回与备份沿用现有界面；本稿展示其归属和折叠层级。</p>`)}
  ${disclosure('运行诊断',`<h3>运行环境自检</h3><p>检查当前安装环境的技能、文档读取、OCR 和模型配置。</p>${btn('运行本地自检','','settings-demo','secondary')}`)}
  ${disclosure('已有阶段资料与历史结果','<p>保留原有资料、结果与状态。此处仅查看，不启动或跳过流程。</p><p class="small">示例项目暂无历史结果。</p>')}
  </div>`}
function settingsBody(){switch(state.settings){
  case '模型服务':return modelSettings();
  case '项目':return projectSettings();
  case '个人资料':return group('',`<div class="row"><span class="avatar profile-large">设</span>${btn('上传头像','upload','settings-demo','secondary')}</div>${inputField('姓名','设计师')}${field('个人简介','<textarea aria-label="个人简介" rows="4"></textarea>')}${btn('保存个人资料','','settings-demo','primary')}`);
  case 'Skill 管理':return group('安装 Skill',`<p>导入你自己的技能，将写作规范、分析方法或设计流程用于项目。</p><div class="editor-tools">${btn('安装文件夹','folder','settings-demo','primary')}${btn('安装 ZIP','','settings-demo','secondary')}${btn('安装 SKILL.md','','settings-demo','secondary')}</div>`)+group('已安装',`${inputField('查找 Skill','','搜索名称或描述')}${selectField('Skill 分类',['全部','内置流程','我的 Skill','未分类'])}<div class="between"><p class="small">当前项目：秋日家居 · 产品视觉</p>${btn('打开 ChatStars','arrow-up-right','page:chat','textbtn')}</div><p class="small">设计预览不读取本机 Skill 列表。</p>${btn('刷新列表','refresh-cw','settings-demo','secondary')}`)+`<div class="settings-group">${disclosure('高级配置 · 资料、模型与 Lovart','<p class="small">保留 0.1.63 的资料与模型配置、Lovart MCP 连接和工具验证表单。</p>')}</div>`;
  case '聊天身份':return group('',`<div class="between"><div><h2>你的 AI 设计团队</h2><p class="small">每个身份都有自己的职责、表达方式和模型。</p></div>${btn('添加身份','plus','persona-edit','primary')}</div>`)+group('',`<div class="between"><div class="row"><span class="avatar">视</span><h3>视觉设计师 <span class="badge">AI 身份 · 示例</span></h3></div>${toggle('启用视觉设计师')}</div><p>画面与细节</p><p class="small">清晰、具体，注重产品与构图。</p><div class="between"><span class="small">Studio One</span><div>${btn('编辑','pencil','persona-edit','textbtn')}${btn('删除','trash-2','settings-demo','textbtn')}</div></div>`);
  case '工具与连接器':return group('',`<div class="between"><div><h2>工具连接器</h2><p class="small">手动连接 MCP / HTTP API，发现工具后核对参数并执行。</p></div>${btn('添加连接器','plus','connector-edit','primary')}</div>`)+group('',`<p class="small">设计预览未连接服务。</p><p>模型服务请在“模型服务”中设置。</p>${btn('前往模型服务','arrow-up-right','settings:模型服务','textbtn')}`);
  case '微信连接设置':return group('',`<h2>微信 · Hermes Agent</h2><p class="small">配置并检测 Hermes 微信通道，按项目授权本机任务操作。</p>`)+group('服务接口',`${inputField('API Server 地址','','http://127.0.0.1:8642')}${inputField('API Server 令牌','','对应 API_SERVER_KEY · 仅当前页面会话','password')}<div class="form-columns">${inputField('Profile','default')}${inputField('请求超时（秒）','10','','number')}</div><div class="editor-tools">${btn('保存配置','','settings-demo','secondary')}${btn('检测连接','plug','settings-demo','primary')}</div>`)+`<div class="settings-group">${['微信账号与通道','首次部署与扫码','连接记录'].map(title=>disclosure(title,'<p class="small">保留 0.1.63 对应配置及操作；本设计预览不连接微信。</p>')).join('')}</div>`;
  case '工作空间':return group('工作空间',`<p>工作空间名称用于本机的项目归属展示。</p>${inputField('工作空间名称','我的工作空间')}${btn('保存','','settings-demo','primary')}`)+group('本机空间清理',`<p>仅回收不再被任何项目或恢复点引用的大图片、长文本。原文件资料库和源文件夹不受影响。</p>${btn('检查可回收空间','hard-drive','settings-demo','secondary')}`);
  case '版本与更新':return group('',`<div class="between"><div class="row">${img('logo','Twin Stars 标识','settings-logo')}<div><h2>Twin Stars Studio</h2><p class="small">当前设计基准 <strong>0.1.63</strong></p></div></div>${btn('检查更新','refresh-cw','update','secondary')}</div>`)+`<div class="settings-group"><div class="settings-card">${settingRow('refresh-cw','自动检查更新','启动时和使用期间检查新版，安装前由你确认。',toggle('自动检查更新'))}${settingRow('info','尚未检查更新','设计预览不会下载或安装更新。','<a class="textbtn" href="https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/tag/v0.1.63" target="_blank" rel="noreferrer">版本页面</a>')}</div></div>`;
}}
document.addEventListener('click',event=>{
  const el=event.target.closest('[data-action]');if(!el)return;
  const [action,value]=el.dataset.action.split(':');
  if(action==='capability-filter'){capabilityFilter=value;document.querySelectorAll('.capability-filters button').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));document.querySelector('#model-results').innerHTML=modelList()}
  if(action==='model-add')modelEditor();
  if(action==='model-edit')modelEditor(value);
  if(action==='model-remove')notify('设计预览不删除模型配置。');
  if(action==='setting-toggle')el.setAttribute('aria-checked',String(el.getAttribute('aria-checked')!=='true'));
  if(action==='reveal-key'){const input=document.querySelector('#model-key');input.type=input.type==='password'?'text':'password';el.setAttribute('aria-label',input.type==='password'?'显示密钥':'隐藏密钥');el.title=el.getAttribute('aria-label');el.innerHTML=icon(input.type==='password'?'eye':'eye-off')}
  if(action==='clear-key'){document.querySelector('#model-key').value='';notify('已清空演示输入框；没有读取或删除真实密钥。')}
  if(action==='settings-demo')notify('设计预览：此操作不会读取或写入真实设置。');
  if(action==='persona-edit')modal('聊天身份',`<div class="form-card">${inputField('名称','视觉设计师')}${inputField('职责','画面与细节')}${inputField('表达方式','清晰、具体，注重产品与构图。')}${selectField('模型',['Studio One','Studio Two'])}</div>`,cancel()+btn('保存','','demo-save','primary'));
  if(action==='connector-edit')modal('添加连接器',`<div class="form-card">${inputField('名称')}${selectField('连接方式',['MCP · HTTP','MCP · stdio','HTTP API'])}${inputField('服务地址','','https://…')}${inputField('令牌（可选）','','','password')}<p class="small">保存后手动连接。工具调用继续使用原有确认流程。</p></div>`,cancel()+btn('保存配置','','save-config','primary'));
});
document.addEventListener('input',event=>{if(event.target.matches('[data-search=models]')){modelSearch=event.target.value;document.querySelector('#model-results').innerHTML=modelList()}});
document.addEventListener('change',event=>{if(event.target.matches('input[name=capability]'))updateCapabilitySelection()});
