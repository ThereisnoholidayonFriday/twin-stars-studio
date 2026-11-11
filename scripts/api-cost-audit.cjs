// Read-only local audit. Emits counts and usage, never prompts, credentials or images.
const fs = require('node:fs/promises');
const path = require('node:path');
async function main() {
  const profile = path.resolve(process.argv[2]);
  const directory = path.join(profile, 'call-ledger');
  const rows = [];
  for (const name of await fs.readdir(directory)) if (name.endsWith('.json')) rows.push(JSON.parse(await fs.readFile(path.join(directory, name), 'utf8')));
  const summarize = records => ({ calls: records.length, input: records.reduce((n,r)=>n+(r.usage?.inputTokens||0),0), output: records.reduce((n,r)=>n+(r.usage?.outputTokens||0),0), reportedTotal:records.reduce((n,r)=>n+(r.usage?.totalTokens||0),0), unclassifiedInTotal:records.reduce((n,r)=>n+Math.max(0,(r.usage?.totalTokens||0)-(r.usage?.inputTokens||0)-(r.usage?.outputTokens||0)),0), missingUsage: records.filter(r=>!r.usage).length, zeroReportedUsage: records.filter(r=>r.usage && !(r.usage.inputTokens || r.usage.outputTokens || r.usage.totalTokens)).length, missingCost: records.filter(r=>!r.cost).length, uncertain: records.filter(r=>r.status!=='completed').length, seconds: Math.round(records.reduce((n,r)=>n+(r.durationMs||0),0)/1000) });
  const group = (records,key) => Object.entries(Object.groupBy(records,key)).map(([key,rs])=>({key,...summarize(rs)})).sort((a,b)=>b.reportedTotal-a.reportedTotal);
  const localDay = row => new Date(Date.parse(row.startedAt)+8*3600000).toISOString().slice(0,10);
  const today = rows.filter(r=>localDay(r)==='2026-11-11');
  const report = { generatedAt:new Date().toISOString(), timezone:'Asia/Shanghai', total:summarize(rows), byDay:group(rows,localDay), today: { ...summarize(today), models:group(today,r=>r.model), roles:group(today,r=>r.role), actions:group(today,r=>r.action), runs:group(today,r=>r.runId||'none') }, note:'Provider ledger only; missing costs and zero reported usage do not establish that a request was free. Read-only; no model calls.' };
  const out=path.resolve('build-cache','api-cost-audit-20261111.json'); await fs.mkdir(path.dirname(out),{recursive:true}); await fs.writeFile(out,JSON.stringify(report,null,2)); console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
