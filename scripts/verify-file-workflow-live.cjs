// Opt-in local acceptance: synthetic files only, at most one sample and one repair.
// Credentials are decrypted in memory by Electron and never printed or exported.
const {app,safeStorage}=require('electron');
const fs=require('node:fs/promises');const path=require('node:path');const sharp=require('sharp');
const output=path.resolve('build-cache/workflow-live-validation');
const original=path.join(app.getPath('appData'),'Twin Stars Studio');
app.setPath('userData',path.join(output,'api-profile'));app.disableHardwareAcceleration();
app.setName('Twin Stars Studio');
// Chromium's OS-protected key is profile-specific. Copy its encrypted state;
// this does not decrypt or print credentials and never changes the source.
require('node:fs').mkdirSync(path.join(output,'api-profile'),{recursive:true});
require('node:fs').copyFileSync(path.join(original,'Local State'),path.join(output,'api-profile','Local State'));
app.whenReady().then(async()=>{
 const available=JSON.parse(await fs.readFile(path.join(output,'models.json'),'utf8'));
 const credentials=require('../desktop/model-credentials.cjs').createCredentialStore(original,safeStorage);
 const saved=new Set((await credentials.list()).map(k=>k.id));
 const analysis=available.find(m=>m.name==='MIMO'&&saved.has(m.id));
 const image=available.find(m=>m.name==='Nano Banana 2.1'&&saved.has(m.id));
 if(!analysis||!image)throw Error('缺少用于验收的已保存分析或生图凭据，未调用 API');
 const prior=await fs.readFile(path.join(output,'live-report.json'),'utf8').then(JSON.parse).catch(()=>null);
 const report={startedAt:new Date().toISOString(),models:{analysis:analysis.modelId,vision:analysis.modelId,image:image.modelId},prior:prior?{status:prior.status,error:prior.error,stages:prior.stages}:undefined,stages:[],status:'running'};
 const save=()=>fs.writeFile(path.join(output,'live-report.json'),JSON.stringify(report,null,2));await save();
 let activeId;const service=require('../desktop/workflow-service.cjs').createWorkflowService({profile:path.join(output,'api-profile'),credentials,notify:e=>{if(e.label)console.log(e.label);}});
 try{
  const retryRepair=process.argv.includes('--retry-repair');
  const repairOnly=process.argv.includes('--resume-repair')||retryRepair;
  const existing=await service.store.list();if(existing.length&&!process.argv.includes('--resume-analysis')&&!repairOnly)throw Error('已有真实验收记录。为避免重复付费，停止重复执行；请核对原任务。');
  await service.call('settings.save',{models:[{...analysis,maxOutputTokens:16000},image],defaults:{analysis:analysis.id,vision:analysis.id,image:image.id}});
  const p=existing.length?await service.call('project.get',{projectId:existing[0].id}):await service.call('project.create',{name:'真实 API 验收 · 合成产品单图'});activeId=p.id;report.projectId=p.id;
  if(repairOnly){if(p.run.jobs[0]?.status!=='completed'||(!retryRepair&&p.run.jobs.length!==1)||(retryRepair&&(p.run.jobs.length!==2||p.run.jobs[1].status!=='failed'||!p.run.jobs[1].error.includes('8 MB'))))throw Error('只允许恢复尚未发出付费请求的返修');const sample=p.run.jobs[0];if(retryRepair)await service.call('task.retry',{projectId:p.id,slotId:sample.slotId,baseJobId:sample.id});else await service.call('task.revise',{projectId:p.id,text:'仅将背景改为浅米色，保持产品形状、绿色、位置、尺寸和无文案不变。',scope:'slot',slotIds:[sample.slotId],baseJobId:sample.id,generate:true});await service.runner.idle(p.id);const current=await service.call('project.get',{projectId:p.id});report.stages.push({stage:'repair',state:current.run.state,error:current.run.error,jobs:current.run.jobs.map(j=>({id:j.id,status:j.status,basic:j.basic,review:j.review,error:j.error}))});report.status=current.run.jobs.filter(j=>j.status==='completed').length===2?'completed':'incomplete';return;}
  if(p.run.jobs.length)throw Error('项目已有生图请求；为避免重复付费，本验收脚本停止。');
  const bytes=await sharp(Buffer.from('<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><rect width="1024" height="1024" fill="#fff"/><rect x="330" y="230" width="364" height="570" rx="28" fill="#367b51"/><ellipse cx="512" cy="230" rx="182" ry="48" fill="#679c6e"/><ellipse cx="512" cy="800" rx="182" ry="48" fill="#2c6041"/></svg>')).png().toBuffer();
  const call=(action,input={})=>service.call(action,{projectId:p.id,...input});
  await call('files.import',{role:'product',files:[{name:'绿色圆筒测试产品.png',data:bytes.toString('base64')}]});
  await call('files.import',{role:'requirements',files:[{name:'测试图需.md',data:Buffer.from('# 已有完整方案\n仅一个图位：绿色圆筒产品主图。4096×4096像素，颜色绿色，语言zh-CN，无图内文字。产品依据是上传图片。只陈述外观，不添加功能、材质性能或商标。画面目的：清楚展示产品结构。场景：纯白背景，主体居中。镜头：正面略微俯视。构图：单产品占画面约六成。光线：柔和左上光。风格：简洁产品摄影。保护：保持一个绿色直立圆筒、平坦椭圆上口、无把手、无文字。完整提示词：依据上传图片生成绿色圆筒产品主图，白色背景，正面略微俯视，柔和左上光，产品居中，保持轮廓、颜色及原图无文字无配件，4096×4096。检查：主体、颜色、轮廓、尺寸和无文字。代表样图就是唯一图位，用于验证原图和输出结构一致。其余生成参数自行依据以上说明填写，不需要其他资料。').toString('base64')}]});
  await call('task.submit',{text:'按已有完整方案制作这一张测试图。只保留可见外观事实，不询问不存在的产品功能。',mode:'single'});await service.runner.idle(p.id);let current=await call('project.get');report.stages.push({stage:'analysis',state:current.run.state,gaps:current.run.gaps});await save();
  if(current.run.state!=='awaiting_plan')throw Error('真实分析未形成可直接执行方案：'+current.run.gaps.join('; '));
  await call('task.confirmPlan',{signature:current.planSignature});await service.runner.idle(p.id);current=await call('project.get');report.stages.push({stage:'sample',state:current.run.state,jobs:current.run.jobs.map(j=>({id:j.id,status:j.status,basic:j.basic,review:j.review,error:j.error}))});await save();
  const sample=current.run.jobs.at(-1);if(sample?.status!=='completed')throw Error('真实样图未完成；不自动重发');
  if(sample.basic.ok){await call('task.confirmSample',{signature:current.planSignature,jobId:sample.id});await service.runner.idle(p.id);}
  await call('task.revise',{text:'仅将背景改为浅米色，保持产品形状、绿色、位置、尺寸和无文案不变。',scope:'slot',slotIds:[sample.slotId],baseJobId:sample.id,generate:true});await service.runner.idle(p.id);current=await call('project.get');report.stages.push({stage:'repair',state:current.run.state,jobs:current.run.jobs.map(j=>({id:j.id,status:j.status,basic:j.basic,review:j.review,error:j.error}))});
  report.status=current.run.jobs.length===2&&current.run.jobs.every(j=>j.status==='completed')?'completed':'incomplete';report.finalState=current.run.state;
 }catch(error){report.status='failed';report.error=error.message;if(activeId)report.projectId=activeId;}
 finally{await service.close();report.finishedAt=new Date().toISOString();await save();console.log(JSON.stringify(report,null,2));app.exit(report.status==='completed'?0:1);}
}).catch(error=>{console.error(error.message);app.exit(1);});
