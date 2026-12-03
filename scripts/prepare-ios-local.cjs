// Prepare a frozen, UI-only local candidate. Never writes the installed app/profile.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createReadStream}=require('node:fs'),{spawn,execFileSync}=require('node:child_process'),{createRequire}=require('node:module');
const builder=createRequire(require.resolve('electron-builder')),asar=createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root=path.resolve(__dirname,'..'),prepared=path.join(root,'build-cache/ios-local-20261111-r1'),source=path.join(prepared,'build-source');
const baseline='E:/Twin Stars studio',original=path.join(baseline,'resources/app.asar'),localBuild='ios-interface-20261111-r1';
const baseCommit='49432268b5dc7a94744325f3487b05d8a3f5022b';
const overlays=['src/App.tsx','src/chatstars.css','src/components/BrandLibrary.tsx','src/components/Canvas.tsx','src/components/ImageEditor.tsx','src/components/ProjectMembers.tsx','src/components/ProjectRunHeader.tsx','src/components/ProjectTree.tsx','src/components/Settings.tsx','src/components/Workbench.tsx','src/main.tsx','src/styles.css','src/types.ts','src/browser-ios.css','src/browser-ios-surfaces.css','src/browserAppearance.ts','src/components/BrowserAppearance.tsx','src/components/BrowserProjectRail.tsx','src/workbenchReplay.ts','src/workbenchReplay.test.ts'];
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=(file,value)=>fs.writeFile(file,JSON.stringify(value,null,2));
async function hash(file){const h=crypto.createHash('sha256');for await(const c of createReadStream(file))h.update(c);return h.digest('hex')}
async function files(dir,prefix=''){const result=[];for(const e of await fs.readdir(dir,{withFileTypes:true})){assert(!e.isSymbolicLink(),'Unexpected link: '+e.name);const rel=prefix?prefix+'/'+e.name:e.name;if(e.isDirectory())result.push(...await files(path.join(dir,e.name),rel));else result.push(rel)}return result.sort()}
function inside(base,target){const r=path.relative(base,path.resolve(target));return r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r)}
function archiveFiles(archive){const out=new Map();function visit(node,name='',unpacked=false){unpacked||=!!node.unpacked;if(node.files)for(const[k,v]of Object.entries(node.files))visit(v,name?name+'/'+k:k,unpacked);else out.set(name,{...node,unpacked})}visit(asar.getRawHeader(archive).header);return out}
const extract=(file,name)=>asar.extractFile(file,path.normalize(name));
async function frozen(){const m=JSON.parse(await fs.readFile(path.join(prepared,'freeze.json'),'utf8'));for(const [f,h]of Object.entries(m.snapshotHashes))assert.equal(await hash(path.join(source,f)),h,'Frozen source changed: '+f);assert.equal(await hash(original),m.originalAsarSha256,'Installed baseline changed');return m}
async function freeze(){
  const metadata=JSON.parse(extract(original,'package.json'));assert.equal(metadata.version,'0.1.63');
  await fs.mkdir(prepared);await fs.mkdir(source);
  const tar=path.join(prepared,'baseline-source.tar');execFileSync('git',['archive','--format=tar','--output='+tar,baseCommit],{cwd:root,windowsHide:true});execFileSync('tar',['-xf',tar,'-C',source],{windowsHide:true});
  const sourceMetadata=JSON.parse(await fs.readFile(path.join(source,'package.json'),'utf8'));assert.deepEqual(sourceMetadata.dependencies,metadata.dependencies);
  for(const relative of overlays)await fs.copyFile(path.join(root,relative),path.join(source,relative));
  const snapshotHashes={};for(const relative of await files(source))snapshotHashes[relative]=await hash(path.join(source,relative));
  for(const relative of overlays)assert.equal(await hash(path.join(root,relative)),snapshotHashes[relative],'UI source changed during freeze');
  await fs.symlink(path.join(root,'node_modules'),path.join(source,'node_modules'),'junction');
  // Tracked resources remain frozen; ignored build/runtime assets are referenced read-only.
  for(const relative of ['resources/runtime','resources/ocr','resources/semantic-model']){try{await fs.access(path.join(root,relative));await fs.mkdir(path.dirname(path.join(source,relative)),{recursive:true});await fs.symlink(path.join(root,relative),path.join(source,relative),'junction')}catch(e){if(e.code!=='ENOENT'&&e.code!=='EEXIST')throw e}}
  const manifest={localBuild,baseCommit,baselinePath:baseline,installedVersion:metadata.version,originalAsarSha256:await hash(original),buildSource:source,overlays,snapshotHashes,frozenAt:new Date().toISOString()};
  await json(path.join(prepared,'freeze.json'),manifest);console.log(JSON.stringify({stage:'freeze',ok:true,files:Object.keys(snapshotHashes).length,originalAsarSha256:manifest.originalAsarSha256}));
}
async function tool(name,args,log){const handle=await fs.open(path.join(prepared,log),'w');try{return await new Promise((resolve,reject)=>{const p=spawn(process.execPath,[path.join(root,'node_modules',name),...args],{cwd:source,windowsHide:true,stdio:['ignore',handle.fd,handle.fd]});p.once('error',reject);p.once('exit',code=>resolve(code??1))})}finally{await handle.close()}}
async function validate(){await frozen();const startedAt=new Date().toISOString();let code=await tool('typescript/bin/tsc',['-b'],'typecheck.log');assert.equal(code,0,'Typecheck failed');code=await tool('vite/bin/vite.js',['build'],'build.log');assert.equal(code,0,'Build failed');await json(path.join(prepared,'build-report.json'),{ok:true,startedAt,completedAt:new Date().toISOString()});console.log('BUILD PASSED');
  const resultPath=path.join(prepared,'test-results.json');code=await tool('vitest/vitest.mjs',['run','--pool=threads','--maxWorkers=2','--minWorkers=1','--exclude','**/build-cache/**','--exclude','**/release/**','--exclude','**/resources/**','--reporter=default','--reporter=json','--outputFile='+resultPath],'test.log');const results=JSON.parse(await fs.readFile(resultPath,'utf8'));await json(path.join(prepared,'test-report.json'),{ok:code===0&&results.success,passed:results.numPassedTests,failed:results.numFailedTests,files:results.testResults.length,completedAt:new Date().toISOString()});assert.equal(code,0,'Tests failed');assert(results.success);await frozen();console.log(JSON.stringify({stage:'tests',ok:true,passed:results.numPassedTests}));}
async function pack(){
  const manifest=await frozen();for(const file of ['build-report.json','test-report.json'])assert(JSON.parse(await fs.readFile(path.join(prepared,file),'utf8')).ok);
  const appSource=path.join(prepared,'app-source');await fs.mkdir(appSource);asar.extractAll(original,appSource);
  const dist=path.resolve(appSource,'dist');assert(inside(appSource,dist)&&inside(prepared,dist));await fs.rm(dist,{recursive:true,force:true});await fs.cp(path.join(source,'dist'),dist,{recursive:true});
  const metadata=JSON.parse(extract(original,'package.json'));metadata.localBuild=localBuild;await json(path.join(appSource,'package.json'),metadata);
  const oldFiles=archiveFiles(original),modules=new Set();for(const[name,item]of oldFiles)if(item.unpacked){const parts=name.split('/');assert.equal(parts[0],'node_modules');modules.add(parts.slice(0,parts[1].startsWith('@')?3:2).join('/'))}
  const archive=path.join(prepared,'app.asar');await asar.createPackageWithOptions(appSource,archive,{unpackDir:'{'+[...modules].join(',')+'}'});
  const newFiles=archiveFiles(archive),retained=[...oldFiles.keys()].filter(n=>!n.startsWith('dist/')&&n!=='package.json');assert.deepEqual([...newFiles.keys()].filter(n=>!n.startsWith('dist/')&&n!=='package.json').sort(),retained.sort());
  let unpacked=0;for(const name of retained){const before=oldFiles.get(name),after=newFiles.get(name);assert.equal(before.link,after.link,'Link changed: '+name);assert.equal(before.unpacked,after.unpacked,'Unpacking changed: '+name);if(before.link)continue;assert.equal(digest(extract(original,name)),digest(extract(archive,name)),'Runtime bytes changed: '+name);if(before.unpacked)unpacked++}
  const sourceHashes={};const distFiles=await files(dist);assert.deepEqual([...newFiles.keys()].filter(n=>n.startsWith('dist/')).sort(),distFiles.map(n=>'dist/'+n));for(const relative of distFiles){const name='dist/'+relative,h=await hash(path.join(dist,relative));assert.equal(digest(extract(archive,name)),h);sourceHashes[name]=h}
  const candidate=path.join(prepared,'candidate');await fs.cp(baseline,candidate,{recursive:true});await fs.copyFile(archive,path.join(candidate,'resources/app.asar'));const asarSha256=await hash(archive);assert.equal(await hash(path.join(candidate,'resources/app.asar')),asarSha256);
  assert.equal(await hash(path.join(candidate,'Twin Stars Studio.exe')),await hash(path.join(baseline,'Twin Stars Studio.exe')));await frozen();
  const record={...manifest,source,sourceHashes,asarSha256,createdAt:new Date().toISOString()};await json(path.join(prepared,'source.json'),record);await json(path.join(prepared,'package-check.json'),{ok:true,localBuild,version:metadata.version,retainedFiles:retained.length,unpackedFiles:unpacked,distFiles:distFiles.length,backendUnchanged:true,executableUnchanged:true,asarSha256,originalAsarSha256:manifest.originalAsarSha256});console.log(JSON.stringify({stage:'package',ok:true,candidate,retainedFiles:retained.length,unpackedFiles:unpacked,asarSha256}));
}
const stages={'--freeze':freeze,'--validate':validate,'--package':pack};
(async()=>{const stage=process.argv[2];if(stage){assert(stages[stage]);await stages[stage]()}else{await freeze();await validate();await pack()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
