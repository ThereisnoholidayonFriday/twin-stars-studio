// Read-only inspection of timing and material metadata. Never opens credentials or sends requests.
const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const profile = path.resolve(process.argv[2] || path.join(process.env.APPDATA, 'Twin Stars Studio'));
const output = path.resolve('build-cache/workflow-latency-audit');
const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const names = async directory => fs.readdir(directory).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const pick = (value, fields) => Object.fromEntries(fields.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const stats = values => { const v = [...values].sort((a,b) => a-b); return { count: v.length, sum: v.reduce((a,b) => a+b,0), median: v[Math.floor(v.length/2)] || 0, p90: v[Math.min(v.length-1, Math.floor(v.length*.9))] || 0, max: v.at(-1) || 0 }; };
async function main() {
  const tasks = [];
  for (const name of (await names(path.join(profile, 'agent-tasks'))).filter(n => /^[a-f0-9]{48}\.json$/.test(n))) {
    const file = path.join(profile, 'agent-tasks', name), stat = await fs.stat(file);
    if (stat.size > 32 * 1024 * 1024) { tasks.push({ id: name.slice(0,-5), bytes: stat.size, skippedLargePayload: true, modifiedAt: stat.mtime.toISOString() }); continue; }
    const task = await read(file), input = task.input || {};
    const events = [];
    for (const eventFile of await names(path.join(profile, 'agent-tasks', task.id, 'studio-events'))) if (/^\d+\.json$/.test(eventFile)) {
      const event = await read(path.join(profile, 'agent-tasks', task.id, 'studio-events', eventFile));
      events.push(pick(event, ['sequence','type','time','summary','status']));
    }
    tasks.push({ ...pick(task, ['id','kind','status','createdAt','startedAt','updatedAt','runId']), bytes: stat.size, inputKeys: Object.keys(input), model: pick(input.model,['name','modelId','concurrency','maxOutputTokens','reasoning','reasoningEffort']), folders: (input.folders || []).map(f=>pick(f,['id','name'])), eventCount: events.length, firstEvents: events.slice(0,5), lastEvents: events.slice(-4) });
  }
  const allCalls = [];
  for (const name of await names(path.join(profile, 'call-ledger'))) if (name.endsWith('.json') && !name.endsWith('.pending-write.json')) {
    const call = await read(path.join(profile,'call-ledger',name));
    if (call.startedAt?.startsWith('2026-11-11')) allCalls.push(pick(call,['callId','runId','action','role','model','startedAt','finishedAt','durationMs','status','usage']));
  }
  const calls = [];
  for (const runId of [...new Set(allCalls.map(c=>c.runId))]) {
    const rows = allCalls.filter(c=>c.runId===runId).sort((a,b)=>a.startedAt.localeCompare(b.startedAt));
    const complete = rows.filter(c=>c.finishedAt), gaps = complete.slice(1).map((c,i)=>Math.max(0, Date.parse(c.startedAt)-Date.parse(complete[i].finishedAt)));
    calls.push({ runId, total:rows.length, finished:complete.length, completed:rows.filter(c=>c.status==='completed').length, statuses:rows.reduce((r,c)=>(r[c.status]=(r[c.status]||0)+1,r),{}), models:[...new Set(rows.map(c=>c.model))], first:rows[0]?.startedAt, last:rows.at(-1)?.finishedAt || rows.at(-1)?.startedAt, durationMs:stats(complete.map(c=>c.durationMs)), interCallGapMs:stats(gaps), inputTokens:stats(complete.map(c=>c.usage?.inputTokens).filter(Number.isFinite)), outputTokens:stats(complete.map(c=>c.usage?.outputTokens).filter(Number.isFinite)), missingUsage:complete.filter(c=>!c.usage).length, rows });
  }
  const materials = [];
  for (const folderId of await names(path.join(profile,'material-tasks'))) {
    const dir = path.join(profile,'material-tasks',folderId);
    const manifestFile = path.join(dir,'manifest.json');
    const stat = await fs.stat(manifestFile).catch(()=>null); if (!stat || stat.mtime < new Date('2026-11-09')) continue;
    const manifest = await read(manifestFile), files=[];
    const noteFiles = (await names(dir)).filter(name=>/^notes-[a-f0-9]+\.json$/.test(name));
    const notes = await Promise.all(noteFiles.map(async name=>({name,body:await read(path.join(dir,name))})));
    for (const file of manifest.files) {
      const cache = file.version ? await read(path.join(dir,file.version+'.json')).catch(()=>null) : null;
      const images=(cache?.fragments || []).filter(f=>f.kind==='image');
      const imageHashes=images.map(f=>digest(f.image.source));
      files.push({ ...pick(file,['relativePath','sha256','version','status','size','fragments','images','characters']), imageNames:images.map(f=>f.image.name), imageBytes:stats(images.map(f=>Math.floor(f.image.source.length*.75))), uniqueImageCount:new Set(imageHashes).size, cacheBytes:cache ? (await fs.stat(path.join(dir,file.version+'.json'))).size : null, notes:notes.map(n=>({name:n.name,matched:Object.keys(n.body).filter(k=>k.startsWith(file.version+':')).length, chars:Object.entries(n.body).filter(([k])=>k.startsWith(file.version+':')).reduce((s,[,v])=>s+(typeof v==='string'?v:v.observation||'').length,0)})) });
    }
    materials.push({folderId,name:manifest.name,status:manifest.status,updatedAt:manifest.updatedAt,files});
  }
  const report={capturedAt:new Date().toISOString(),readOnly:true,paidCalls:0,tasks,calls,materials};
  await fs.mkdir(output,{recursive:true}); await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({ report:path.join(output,'report.json'), tasks, calls:calls.map(({rows,...r})=>r), materials:materials.map(m=>({...m,files:m.files.map(({imageNames,...f})=>f)})) },null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
