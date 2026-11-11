// Runs against the real components in the isolated UI validation profile.
// Inspects rendered colors, including scrollable content and expanded sections.
module.exports = async function auditCanvasTheme({run, click, textClick, until, shot, check, report}) {
  report.themeAudits=[];
  const audit=async(name,scope)=>{
    const result=await run(`(${function(scope){
      const root=document.querySelector(scope); if(!root)throw Error('Missing audit surface: '+scope);
      const ignored='.editor-artboard,.ma-source-preview,.ma-orbit-subject,.ma-subject-scene,.canvas-mask-image,.browser-theme-mini,.browser-profile-avatar,.browser-settings-symbol,svg,canvas,img,option';
      const rgb=value=>{const n=value.match(/[\d.]+/g);return n?.length>=3?n.map(Number):[0,0,0,0]};
      const lum=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
      const bg=e=>{let out=[0,0,0],a=0;for(let p=e;p;p=p.parentElement){const c=rgb(getComputedStyle(p).backgroundColor),alpha=c[3]??1;out=out.map((v,i)=>v+c[i]*alpha*(1-a));a+=alpha*(1-a);if(a>.999)break;}return out.map(v=>v+13*(1-a));};
      const issues=[];let checked=0;
      for(const e of [root,...root.querySelectorAll('*')]){
        const s=getComputedStyle(e),r=e.getBoundingClientRect();
        if(!r.width||!r.height||s.visibility!=='visible'||e.closest(ignored)||e.closest('[hidden],:disabled,[aria-disabled=true]'))continue;
        if(e.closest('details:not([open])')&&!e.closest('summary'))continue;
        const label=(e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,45);
        const id=e.tagName.toLowerCase()+'.'+String(e.className||'').trim().replaceAll(' ','.');
        const c=rgb(s.backgroundColor),alpha=c[3]??1;
        if(alpha>.8&&lum(c)>.5&&Math.max(...c.slice(0,3))-Math.min(...c.slice(0,3))<35&&r.width>60&&r.height>20){issues.push({type:'light-surface',id,label,color:s.backgroundColor});}
        const hasText=[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())||e.matches('input:not([type=checkbox]):not([type=range]):not([type=color]),textarea');
        if(!hasText||e.matches('select')||s.backgroundImage!=='none')continue;
        const fg=rgb(s.color);if((fg[3]??1)<.8)continue;
        const l1=lum(fg),l2=lum(bg(e));const ratio=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
        const minimum=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&Number(s.fontWeight)>=700)?3:4.5;
        checked++;if(ratio<minimum-.05)issues.push({type:'contrast',id,label,ratio:+ratio.toFixed(2),color:s.color,background:bg(e).map(Math.round)});
      }
      return {checked,issues};
    }.toString()})(${JSON.stringify(scope)})`);
    report.themeAudits.push({name,...result});console.log('AUDIT '+name+' '+result.checked+' labels; '+result.issues.length+' issues');
    if(result.issues.length)console.log(JSON.stringify(result.issues.slice(0,25)));
  };
  const expand=scope=>run(`document.querySelectorAll(${JSON.stringify(scope+' details')}).forEach(e=>e.open=true)`);
  await audit('canvas-shell','.canvas-workspace');
  await click('.canvas-header [aria-label="项目资料与成员"]');
  await check('Canvas project rail replaces the member strip',`!!document.querySelector('.canvas-workspace>.browser-project-rail')&&!document.querySelector('.canvas-project-session>.project-members')`);
  await audit('canvas-project-rail','.canvas-workspace>.browser-project-rail');
  await click('.canvas-workspace .browser-project-rail [aria-label="选择项目成员"]');await until(`!!document.querySelector('.project-members-menu')`);await audit('canvas-members-menu','.project-members-menu');
  await shot('theme-canvas-project-rail');await click('.canvas-workspace .browser-project-rail [aria-label="选择项目成员"]');
  await textClick('.canvas-workspace .browser-project-rail button','全部项目素材');await until(`!!document.querySelector('.project-materials-dialog[open]')`);
  await expand('.project-materials-dialog');await audit('canvas-materials','.project-materials-dialog');await click('.project-materials-dialog [aria-label="返回项目"]');
  await click('.canvas-workspace .browser-project-rail [aria-label="收起项目资料"]');
  await click('[aria-label="关联资产文件夹"]');await audit('asset-folder-picker','.asset-folder-picker');await click('.asset-folder-picker header button');
  await run(`document.querySelector('.react-flow__pane').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:600,clientY:240}))`);
  await until(`!!document.querySelector('.canvas-add-menu')`);await audit('canvas-add-menu','.canvas-add-menu');await click('.canvas-menu-dismiss');
  await click('[aria-label="切换参数面板"]');await audit('canvas-inspector','.canvas-inspector');
  await textClick('.canvas-inspector button','一键详情');await audit('quick-detail-intake','.quick-detail-modal');
  await textClick('.quick-detail-modal .modal-footer button','保留策划并继续');await until(`!!document.querySelector('.detail-plan')`);await audit('quick-detail-plan','.quick-detail-modal');await shot('theme-quick-detail');await click('[aria-label="保存草稿并关闭一键详情"]');await click('[aria-label="收起参数"]');
  for(const [open,scope,close] of [['查找节点','.canvas-navigator','关闭节点查找'],['画布快捷键','.canvas-keyboard-panel','关闭快捷键'],['运行记录','.canvas-run-log','关闭运行记录']]){
    await click('[aria-label="'+open+'"]');await audit(open,scope);await click('[aria-label="'+close+'"]');
  }
  await click('[aria-label="打开画布对话"]');await audit('canvas-assistant','.canvas-assistant');await click('[aria-label="关闭画布对话"]');
  await click('.react-flow__node[data-id="ui-repair"] .sn-heading');await until(`!![...document.querySelectorAll('.react-flow__node[data-id="ui-repair"] button')].find(e=>e.textContent==='绘制选区')`);
  await textClick('.react-flow__node[data-id="ui-repair"] button','绘制选区');await audit('canvas-mask-editor','.canvas-mask-dialog');await shot('theme-mask-editor');await click('[aria-label="关闭选区编辑"]');
  await click('.react-flow__node[data-id="ui-repair"] [aria-label="任务详情"]');await expand('.sn-task-details');await audit('canvas-call-details','.sn-task-details');
  await click('.studio-picture .image-result-preview');await until(`!!document.querySelector('.canvas-node-sidebar')`);
  const tabs=await run(`[...document.querySelectorAll('.cns-tabs button')].map(e=>e.textContent.trim())`);
  for(const tab of tabs){await textClick('.cns-tabs button',tab);await expand('.canvas-node-sidebar');await audit('node-sidebar-'+tab,'.canvas-node-sidebar');}
  await textClick('.cns-tabs button','图片反推');
  await click('.canvas-node-sidebar .cf-model-picker');await audit('canvas-model-picker','.cf-model-panel');await click('.canvas-node-sidebar .cf-model-picker');
  await click('.canvas-node-sidebar [aria-label="输出设置"]');await audit('canvas-output-settings','.cf-output-panel');await click('.canvas-node-sidebar [aria-label="输出设置"]');
  await textClick('.cns-tabs button','快速编辑');await textClick('.canvas-node-sidebar button','打开图层编辑器');await until(`!!document.querySelector('.editor-shell')`);
  await audit('image-editor','.editor-shell');
  const actions=await run(`[...document.querySelectorAll('.editor-quick-tools button')].map(e=>e.textContent.trim()).filter(t=>t!=='多角度')`);
  for(const action of actions){await textClick('.editor-quick-tools button',action);await audit('image-editor-'+action,'.editor-shell');}
  await shot('theme-image-editor');
  await textClick('.editor-quick-tools button','多角度');await until(`!!document.querySelector('.ma-dialog[open]')`);
  await expand('.ma-dialog');await audit('multi-angle-subject','.ma-dialog');await textClick('.ma-tabs button','摄像头');await audit('multi-angle-camera','.ma-dialog');await shot('theme-multi-angle');
  await check('Multi-angle numeric values and both panels are dark',`getComputedStyle(document.querySelector('.ma-control-panel')).backgroundColor==='rgb(28, 28, 30)'&&getComputedStyle(document.querySelector('[aria-label="旋转数值"]')).color==='rgb(245, 245, 247)'`);
  await click('[aria-label="关闭多角度面板"]');await click('.editor-close');
  if(await run(`!!document.querySelector('.editor-close-confirm')`)){await audit('editor-save-confirm','.editor-close-confirm');await textClick('.editor-close-confirm button','放弃更改');}
  await textClick('.sidebar .nav-item','设置与连接');
  for(const section of ['appearance','models','project','skills','personas','connectors','remote','team','updates','profile']){
    await click('.settings-nav-item[data-section='+section+']');await expand('.settings-content');await audit('settings-'+section,'.settings-content');
    if(['remote','project','connectors'].includes(section))await shot('theme-settings-'+section);
    if(section==='models'){
      await click('[aria-label="编辑 Studio One · 已编辑"]');await expand('.settings-modal');await audit('settings-model-expanded','.settings-modal');await shot('theme-settings-model-expanded');await textClick('.settings-modal button','取消');
    }
    if(section==='personas'||section==='connectors'){
      await textClick('.settings-content button',section==='personas'?'添加身份':'添加连接器');await until(`!!document.querySelector('.settings-modal')`);
      await expand('.settings-modal');await audit('settings-'+section+'-editor','.settings-modal');await textClick('.settings-modal button','取消');
    }
  }
  await click('.browser-settings-done button');await until(`!!document.querySelector('.canvas-workspace')`);
  // Keep all findings in the report so a failure identifies the actual rendered control.
  const issues=report.themeAudits.reduce((n,a)=>n+a.issues.length,0);
  report.checks.push({name:'All audited dark surfaces and text contrast pass',ok:issues===0});
  console.log('THEME AUDIT '+report.themeAudits.length+' surfaces, '+issues+' issues');
};
