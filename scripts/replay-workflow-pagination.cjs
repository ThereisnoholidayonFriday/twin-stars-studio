// Read-only replay of saved responses. Never imports a model, runner or RPC.
const fs = require('node:fs/promises');
const path = require('node:path');
const { hash } = require('../desktop/service-storage.cjs');
const { reservePage, observePage, contentDigest, pageContext } = require('../desktop/control-progress.cjs');
const roles = ['product_master', 'requirements', 'copy_master'];
async function tree(root) {
  const result = {};
  async function walk(dir) {
    for (const item of await fs.readdir(dir, { withFileTypes: true })) {
      if (item.isSymbolicLink()) continue;
      const name = path.join(dir, item.name);
      if (item.isDirectory()) await walk(name);
      else if (item.isFile()) result[path.relative(root, name)] = hash(await fs.readFile(name));
    }
  }
  await walk(root); return result;
}
function parse(text) {
  try { return JSON.parse(text.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '')); } catch { return null; }
}
function emptyArrays(value) {
  if (Array.isArray(value)) return value.length === 0;
  if (value && typeof value === 'object') return Object.entries(value).every(([key, item]) => ['schema_version', 'project_id'].includes(key) || emptyArrays(item));
  return value === null || value === '' || value === undefined;
}
async function main() {
  const [profileArg, runId, checkpointName, outputArg] = process.argv.slice(2);
  if (!profileArg || !/^[\w-]+$/.test(runId || '') || !/^source-controls-[a-f0-9]{64}\.json$/.test(checkpointName || '') || !outputArg) throw Error('Usage: profile runId checkpointName workspaceOutput');
  const profile = path.resolve(profileArg), run = path.join(profile, 'skill-runs', runId), output = path.resolve(outputArg);
  if (output === profile || output.startsWith(profile + path.sep)) throw Error('Output must be outside production profile');
  const before = await tree(run), ledgerBefore = await tree(path.join(profile, 'call-ledger'));
  const checkpoint = JSON.parse(await fs.readFile(path.join(run, 'checkpoints', checkpointName), 'utf8'));
  const samples = [];
  for (const file of await fs.readdir(path.join(run, 'text-results'))) {
    if (!file.endsWith('.json') || file.endsWith('-part.json')) continue;
    const receipt = JSON.parse(await fs.readFile(path.join(run, 'text-results', file), 'utf8'));
    const value = typeof receipt.text === 'string' && parse(receipt.text);
    if (!receipt.complete || !value?._page || value._page.complete !== false || !roles.some(role => role in value) || !roles.every(role => emptyArrays(value[role]))) continue;
    samples.push({ receipt: file, receiptHash: before[path.join('text-results', file)], completedAt: receipt.completedAt || '', responseHash: hash(receipt.text), cursor: value._page.next || '', hasCoverage: Array.isArray(value._coverage) });
  }
  samples.sort((a,b)=>a.completedAt.localeCompare(b.completedAt)||a.receipt.localeCompare(b.receipt));
  // A bounded real-response fixture: the latest 87 empty pages from this run.
  // Keep the pool count explicit rather than claiming these were all its calls.
  const selected = samples.slice(-87);
  let state = { page:0, result:checkpoint.result }, consumed=0, stopped=null;
  for (const sample of selected) {
    state.guard = reservePage(state);
    const observation = observePage(state, state.result, sample.cursor, false);
    state.guard = observation.guard; consumed++;
    state = JSON.parse(JSON.stringify(state)); // disk/restart serialization boundary
    if (state.guard.stopped) { stopped=state.guard.stopped; break; }
  }
  let historicalBlocked=false, resumeBlocked=false;
  try { reservePage(checkpoint); } catch(error) { historicalBlocked=error.code==='CONTROL_PAGE_LIMIT'; }
  try { reservePage(state); } catch(error) { resumeBlocked=error.code==='CONTROL_NO_PROGRESS'; }
  const after=await tree(run),ledgerAfter=await tree(path.join(profile,'call-ledger'));
  const unchanged=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([key,value])=>b[key]===value);
  const report={version:1,runId,checkpoint:checkpointName,historicalPages:checkpoint.page,emptyResponseCount:samples.length,selectedResponses:selected.length,selection:'latest 87 empty completed responses, ordered by completion time',replayedUntilStop:consumed,stopped,resumeBlocked,historicalBlocked,
    fullContextCharacters:pageContext({result:checkpoint.result}).length,controlDigest:contentDigest(checkpoint.result),
    proof:{runFiles:Object.keys(before).length,ledgerFiles:Object.keys(ledgerBefore).length,runUnchanged:unchanged(before,after),ledgerUnchanged:unchanged(ledgerBefore,ledgerAfter),runManifestHash:hash(before),ledgerManifestHash:hash(ledgerBefore)},
    paidCalls:0,productionWrites:0,fixture:selected.map(({cursor,...row})=>({...row,cursorHash:hash(cursor)}))};
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(report,null,2));
  if(!samples.length||!stopped||!resumeBlocked||!historicalBlocked||!report.proof.runUnchanged||!report.proof.ledgerUnchanged)throw Error('Replay or production integrity check failed');
  console.log(JSON.stringify({...report,fixture:undefined}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
