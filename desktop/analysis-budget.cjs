const fs = require('node:fs/promises');
const path = require('node:path');
const { atomic, read, hash, id, storageError } = require('./service-storage.cjs');
const locks = new Map();
const DEFAULT_LIMITS = Object.freeze({ calls: 300, tokens: 12000000, retries: 60 });
function serial(file, work) { const task = (locks.get(file) || Promise.resolve()).catch(() => {}).then(work); locks.set(file, task); return task.finally(() => { if (locks.get(file) === task) locks.delete(file); }); }
const fileFor = (profile, runId) => path.join(profile, 'skill-runs', id(runId), 'analysis-budget.json');
function validLimits(value) {
  const invalid = () => { throw Object.assign(new Error('分析预算限制必须为普通对象，且额度必须为有效正整数；不会自动增加为默认额度'), {category:'configuration',code:'ANALYSIS_LIMITS_INVALID'}); };
  if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) invalid();
  return Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([key, fallback]) => {
    if (value?.[key] === undefined) return [key, fallback];
    if (!Number.isSafeInteger(value[key]) || value[key] <= 0) invalid();
    return [key, value[key]];
  }));
}
function validateState(state) {
  const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const invalid = () => { const error=storageError({code:'RECOVERY_INVALID'}, 'analysis-budget');error.message='分析预算记录结构或数值异常，已停止新调用并保留原记录。重新检查磁盘不会修复额度；请从可靠备份核对恢复，不能重置为默认额度。';throw error; };
  if (!object(state) || state.schema !== 1 || !object(state.limits) || !object(state.requests) || !Array.isArray(state.extensions)) invalid();
  if (Object.keys(DEFAULT_LIMITS).some(key => !Number.isSafeInteger(state.limits[key]) || state.limits[key] <= 0)) invalid();
  let total = 0, reported = 0;
  for (const row of Object.values(state.requests)) {
    if (!object(row) || !nonnegative(row.reservedTokens) || row.reportedTokens != null && !nonnegative(row.reportedTokens) || row.retry !== undefined && typeof row.retry !== 'boolean') invalid();
    if (row.legacy && row.reportedTokens == null && row.reservedTokens === 0) { row.reservedTokens = 32768; row.reservationEstimated = true; }
    total += Math.max(row.reservedTokens, row.reportedTokens || 0); reported += row.reportedTokens || 0;
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(reported)) invalid();
  }
  return state;
}
function summarize(state) {
  validateState(state);
  const rows = Object.values(state.requests || {}), used = { calls: rows.length, tokens: rows.reduce((n, r) => n + Math.max(r.reservedTokens || 0, r.reportedTokens || 0), 0), retries: rows.filter(r => r.retry).length };
  const limits = state.limits, reason = Object.keys(used).find(key => used[key] >= limits[key]);
  return { version: hash(state), limits, used, reportedTokens: rows.reduce((n,r)=>n+(r.reportedTokens||0),0), missingUsage: rows.filter(r=>r.reportedTokens===null || r.reportedTokens===undefined).length, reservedTokens: used.tokens, tokenAccounting: 'conservative_reservation', exhausted: !!reason, reason: reason || null };
}
async function load(profile, runId) {
  const file = fileFor(profile, runId), saved = await read(file);
  if (saved) return validateState(saved);
  const job = await read(path.join(path.dirname(file), 'studio-job.json'), {});
  const state = { schema: 1, limits: validLimits(job.settings?.analysisLimits), requests: {}, extensions: [], migrationIssues: [] };
  let ownedIds;
  // Older runs retain all recorded calls; upgrading/resuming cannot reset usage.
  for (const name of await fs.readdir(path.join(profile, 'call-ledger')).catch(e=>{if(e.code==='ENOENT')return [];throw e;})) {
    if (!/^[\w.-]+\.json$/.test(name)) continue;
    let row;
    try { row = await read(path.join(profile,'call-ledger',name)); }
    catch(error) {
      ownedIds ||= await require('./ledger-pending-scope.cjs').ownRequestIds(profile,{...job,id:runId});
      if(ownedIds.has(name.slice(0,-5)))throw storageError({code:'RECOVERY_INVALID'},'analysis-ledger');
      state.migrationIssues.push({file:name,reason:'unreadable_unattributed_ledger'}); continue;
    }
    if (row?.runId === runId && row.action === 'chat') {
      if (typeof row.callId !== 'string' || row.callId + '.json' !== name || ['__proto__','constructor','prototype'].includes(row.callId)) throw storageError({code:'RECOVERY_INVALID'}, 'analysis-ledger');
      const total = Number.isSafeInteger(row.usage?.totalTokens) && row.usage.totalTokens >= 0 ? row.usage.totalTokens : null;
      const text = Number.isSafeInteger(row.requestShape?.textCharacters) && row.requestShape.textCharacters >= 0 ? row.requestShape.textCharacters : 0;
      const images = Number.isSafeInteger(row.requestShape?.images) && row.requestShape.images >= 0 ? row.requestShape.images : 0;
      state.requests[row.callId] = { reservedTokens: total ?? text + images * 8192 + 32768, reportedTokens: total, retry: !!row.retryKind, legacy: true, ...(total === null ? {reservationEstimated:true} : {}) };
    }
  }
  return state;
}
async function reserveAnalysis(profile, runId, callId, { tokens, retry = false } = {}) {
  if (!runId) return;
  const file = fileFor(profile,runId);
  return serial(file, async()=>{
    const state=await load(profile,runId), summary=summarize(state);
    if (state.requests[callId]) throw Object.assign(new Error('分析请求已预占；请核对原结果'),{category:'unknown_submit',code:'ANALYSIS_ALREADY_RESERVED',requestId:callId});
    const count = Math.max(1, Number.isSafeInteger(tokens) ? tokens : 32768);
    if (summary.used.calls+1>state.limits.calls || summary.used.tokens+count>state.limits.tokens || summary.used.retries+Number(retry)>state.limits.retries) {
      await atomic(file,state);
      throw Object.assign(new Error('分析调用、Token 预占或重试额度不足。已保留已完成资料；需明确追加额度后继续。'),{category:'validation',code:'ANALYSIS_BUDGET_EXHAUSTED',details:summary});
    }
    state.requests[callId]={reservedTokens:count,reportedTokens:null,retry,startedAt:new Date().toISOString()};await atomic(file,state);
  });
}
async function recordAnalysis(profile,runId,callId,usage){
  if(!runId)return;const file=fileFor(profile,runId);
  return serial(file,async()=>{const state=await load(profile,runId);if(!state.requests[callId])return;state.requests[callId].reportedTokens=Number.isSafeInteger(usage?.totalTokens)&&usage.totalTokens>=0?usage.totalTokens:null;await atomic(file,state);});
}
async function analysisSummary(profile,runId){const state=await read(fileFor(profile,runId));return state?summarize(state):null;}
async function extendAnalysis(profile,runId,value,source){
  const file=fileFor(profile,runId);return serial(file,async()=>{const state=await load(profile,runId);if(value.version!==hash(state))throw new Error('分析额度已变化，请重新确认');let changed=false;for(const key of Object.keys(DEFAULT_LIMITS)){if(value[key]===undefined)continue;if(!Number.isSafeInteger(value[key])||value[key]<1||value[key]>100000000)throw new Error('追加额度必须是有效正整数');if(!Number.isSafeInteger(state.limits[key]+value[key]))throw new Error('追加后额度超出安全整数范围');state.limits[key]+=value[key];changed=true;}if(!changed)throw new Error('请选择追加额度');state.extensions.push({source,value,at:new Date().toISOString()});await atomic(file,state);return summarize(state);});
}
module.exports={ reserveAnalysis,recordAnalysis,analysisSummary,extendAnalysis,DEFAULT_LIMITS,validLimits };
