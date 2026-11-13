const fs=require('node:fs/promises'),path=require('node:path');
const {sha,assert,createSession,durable}=require('./guard.cjs');
const repo=path.resolve(__dirname,'../..');
const evidenceRoot=path.join(repo,'build-cache','research-harness-20261113');
// A single fixed campaign root: changing run IDs or invoking prepare again cannot reset it.
const campaign=path.join(evidenceRoot,'live-session');
async function sourceHash(){
  const baseline=JSON.parse(await fs.readFile(path.join(evidenceRoot,'baseline/files.json'),'utf8'));
  const list=baseline.map(r=>r.file).filter(f=>/^(desktop|src|server|tests|scripts|public|resources)\//.test(f)||/^(package\.json|pnpm-lock\.yaml)$/.test(f));
  for(const file of await fs.readdir(__dirname))if(/\.(cjs|json)$/.test(file))list.push('scripts/research-harness/'+file);
  if(await fs.stat(path.join(repo,'tests/researchHarness.test.mjs')).catch(()=>null))list.push('tests/researchHarness.test.mjs');
  const rows=[];for(const file of [...new Set(list)].sort())rows.push({file,sha256:sha(await fs.readFile(path.join(repo,file)))});
  return sha(rows);
}
function userReceipt(value,inputHash){
  assert(value?.source==='user_message'&&typeof value.reference==='string'&&value.reference.length>4&&typeof value.quote==='string'&&value.quote.trim().length>3&&value.inputHash===inputHash,'CURRENT_USER_RECEIPT_REQUIRED');
}
async function inventory(plan){
  assert(plan?.projectId&&/^[\w-]{1,100}$/.test(plan.projectId)&&typeof plan.name==='string'&&Array.isArray(plan.files)&&plan.files.length>0,'SELECTED_PROJECT_REQUIRED');
  assert(plan.files.length<=50,'SOURCE_COUNT_LIMIT');
  const rows=[];
  for(const item of plan.files){
    assert(path.isAbsolute(item.path)&&['product','requirements','reference','training','custom'].includes(item.role),'SOURCE_INVALID');
    const stat=await fs.lstat(item.path);assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=25*1024*1024,'SOURCE_INVALID');
    const real=await fs.realpath(item.path),production=path.resolve(process.env.APPDATA||'.','Twin Stars Studio');
    assert(!real.toLowerCase().startsWith(production.toLowerCase()+path.sep),'PRODUCTION_PROFILE_SOURCE_DENIED');
    const bytes=await fs.readFile(item.path),name=path.basename(item.path);
    assert(!/^model-keys|local state|studio-job|analysis-budget|workflow_state/i.test(name),'OLD_STATE_DENIED');
    rows.push({sourcePath:real,name,role:item.role,bytes:bytes.length,sha256:sha(bytes)});
  }
  assert(rows.reduce((s,r)=>s+r.bytes,0)<=64*1024*1024,'TOTAL_SOURCE_LIMIT');
  const inputHash=sha({projectId:plan.projectId,name:plan.name,platform:plan.platform||'',language:plan.language||'',brand:plan.brand||'',files:rows});
  return {inputHash,files:rows};
}
async function prepare(plan){
  const {inputHash,files:rows}=await inventory(plan);
  const identity={id:'research-20261113',mode:'live',sourceHash:await sourceHash(),inputHash,
    inputApproval:plan.inputApproval||null,providerPermission:plan.providerPermission||null};
  assert(identity.inputApproval?.confirmed===true,'CURRENT_INPUT_APPROVAL_REQUIRED');userReceipt(identity.inputApproval,inputHash);
  assert(identity.providerPermission?.confirmed===true&&identity.providerPermission.reference?.length>8,'PROVIDER_PERMISSION_REQUIRED');
  const project={id:'test-'+plan.projectId,name:plan.name,category:'set',assets:[],documents:[],brandFontDocuments:[],requirements:[],platform:plan.platform||'',language:plan.language||'',brand:plan.brand||''};
  for(let i=0;i<rows.length;i++){
    const row=rows[i],bytes=await fs.readFile(row.sourcePath);assert(sha(bytes)===row.sha256,'SOURCE_CHANGED_DURING_COPY');
    const dest=path.join(campaign,'inputs',String(i).padStart(3,'0')+path.extname(row.name));row.copyPath=path.relative(campaign,dest);
    const mime=/\.png$/i.test(row.name)?'image/png':/\.jpe?g$/i.test(row.name)?'image/jpeg':/\.webp$/i.test(row.name)?'image/webp':null;
    if(mime)project.assets.push({id:'input-'+i,name:row.name,origin:'import',materialRole:row.role,url:'data:'+mime+';base64,'+bytes.toString('base64')});
    else (/\.(otf|ttf|woff2?)$/i.test(row.name)?project.brandFontDocuments:project.documents).push({id:'input-'+i,name:row.name,size:bytes.length,materialRole:row.role,sourceData:bytes.toString('base64'),status:'attached'});
  }
  identity.projectHash=sha(project);
  await createSession(campaign,identity);await fs.mkdir(path.join(campaign,'inputs'));
  for(const row of rows){const bytes=await fs.readFile(row.sourcePath);assert(sha(bytes)===row.sha256,'SOURCE_CHANGED_DURING_COPY');await fs.writeFile(path.join(campaign,row.copyPath),bytes,{flag:'wx'})}
  await durable(path.join(campaign,'input-manifest.json'),{inputHash,projectId:plan.projectId,files:rows},true);
  await durable(path.join(campaign,'project.json'),project,true);
  return {status:'prepared-not-started',campaign,inputHash,sourceHash:identity.sourceHash,fileCount:rows.length};
}
async function verifyInputs(root){
  const state=JSON.parse(await fs.readFile(path.join(root,'session.json'),'utf8'));
  const project=JSON.parse(await fs.readFile(path.join(root,'project.json'),'utf8'));
  assert(sha(project)===state.identity.projectHash,'PROJECT_COPY_CHANGED');
  const manifest=JSON.parse(await fs.readFile(path.join(root,'input-manifest.json'),'utf8'));
  const core=manifest.files.map(({copyPath,...row})=>row);
  assert(sha({projectId:manifest.projectId,name:project.name,platform:project.platform,language:project.language,brand:project.brand,files:core})===state.identity.inputHash,'INPUT_MANIFEST_CHANGED');
  for(const row of manifest.files){const full=path.resolve(root,row.copyPath);assert(full.startsWith(path.resolve(root)+path.sep),'COPY_PATH_INVALID');assert(sha(await fs.readFile(full))===row.sha256,'SOURCE_COPY_CHANGED');assert(sha(await fs.readFile(row.sourcePath))===row.sha256,'ORIGINAL_SOURCE_CHANGED')}
  return manifest;
}
module.exports={repo,evidenceRoot,campaign,sourceHash,userReceipt,inventory,prepare,verifyInputs};
