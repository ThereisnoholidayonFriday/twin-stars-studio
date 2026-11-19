const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { atomic, read, id, hash } = require('./service-storage.cjs');
function normalizedUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const values = { inputTokens: raw.inputTokens ?? raw.input_tokens ?? raw.prompt_tokens ?? raw.promptTokenCount, outputTokens: raw.outputTokens ?? raw.output_tokens ?? raw.completion_tokens ?? raw.candidatesTokenCount, totalTokens: raw.totalTokens ?? raw.total_tokens ?? raw.totalTokenCount,
    cachedInputTokens: raw.cachedInputTokens ?? raw.input_tokens_details?.cached_tokens ?? raw.prompt_tokens_details?.cached_tokens ?? raw.cachedContentTokenCount,
    reasoningTokens: raw.reasoningTokens ?? raw.output_tokens_details?.reasoning_tokens ?? raw.completion_tokens_details?.reasoning_tokens ?? raw.thoughtsTokenCount };
  const usage = Object.fromEntries(Object.entries(values).filter(([, v]) => Number.isSafeInteger(v) && v >= 0));
  return Object.keys(usage).length ? usage : null;
}
function normalizedCost(raw) {
  return raw && typeof raw.amount === 'number' && Number.isFinite(raw.amount) && raw.amount >= 0 && /^[A-Z]{3}$/.test(raw.currency || '') && raw.source === 'provider'
    ? { amount: raw.amount, currency: raw.currency, source: 'provider' } : null;
}
function createCallLedger(profile) {
  const directory = path.join(profile, 'call-ledger'), active = new Map(), claims = new Set();
  async function run(config, action, trace = {}, invoke, onProgress) {
    trace = { ...trace, callId: trace.callId || crypto.randomUUID() };
    if (claims.has(trace.callId)) throw new Error('该外部调用已登记，请查询原请求；不会重复提交');
    claims.add(trace.callId);
    try { return await execute(config, action, trace, invoke, onProgress); }
    finally { claims.delete(trace.callId); }
  }
  async function execute(config, action, trace, invoke, onProgress) {
    const callId = id(trace.callId || crypto.randomUUID()), runId = trace.runId ? id(trace.runId) : null;
    const attemptId = trace.attemptId ? id(trace.attemptId) : null;
    const file = path.join(directory, callId + '.json');
    const root = runId && path.join(profile, 'skill-runs', runId);
    if (attemptId) {
      if (!root) throw new Error('生成调用缺少运行编号');
      const job = await read(path.join(root, 'studio-job.json'));
      const dispatch = await read(path.join(root, 'dispatch', attemptId + '.json'));
      const flight = require('./generation-flights.cjs').findFlight(job, { attemptId, callId });
      if (!flight || dispatch?.callId !== callId || flight.phase !== 'submitting') throw new Error('外部调用没有匹配的持久预占与提交记录');
    }
    // Once a call crossed this boundary it may have been billed. Never replay it.
    if (active.has(callId) || await read(file)) throw new Error('该外部调用已登记，请查询原请求；不会重复提交');
    if (action === 'chat' && runId) await require('./analysis-budget.cjs').reserveAnalysis(profile, runId, callId, {
      // Deliberately conservative scheduling allowance, not a provider token or money guarantee.
      tokens: (trace.requestShape?.textCharacters || 0) + (trace.requestShape?.images || 0) * 8192 + (Number.isSafeInteger(config?.maxOutputTokens) && config.maxOutputTokens > 0 ? config.maxOutputTokens : 32768),
      retry: !!trace.retryKind,
    });
    const row = { callId, runId, attemptId, action, role: String(trace.role || action).slice(0, 80), model: String(config?.modelId || 'lovart').slice(0, 200), providerKey: hash(String(config?.baseUrl || 'lovart')), startedAt: new Date().toISOString(), status: 'requesting', usage: null, cost: null };
    if (trace.retryKind) row.retryKind = String(trace.retryKind).slice(0, 40);
    if (trace.requestShape && /^[a-f0-9]{64}$/.test(trace.requestShape.fingerprint)) {
      row.requestShape = { fingerprint: trace.requestShape.fingerprint };
      for (const key of ['messages', 'textCharacters', 'images']) if (Number.isSafeInteger(trace.requestShape[key]) && trace.requestShape[key] >= 0) row.requestShape[key] = trace.requestShape[key];
    }
    active.set(callId, row);
    let writes = Promise.resolve();
    const receipt = () => attemptId ? atomic(path.join(root, 'provider', attemptId + '-transport.json'), { callId, attemptId, taskId: row.taskId || null, status: row.status, updatedAt: new Date().toISOString() }) : Promise.resolve();
    try {
      await atomic(file, row); await receipt();
      const result = await invoke(event => {
        // Persist provider identity even if the worker has exited. A dead consumer
        // must not discard a provider result that the main process still receives.
        writes = writes.then(async () => {
          if (event.taskId) { row.taskId = String(event.taskId); await receipt(); await atomic(file, row); }
          onProgress?.(event);
        });
        writes.catch(() => {}); // surface durable-write failures after transport settles
      });
      if (result?.taskId) row.taskId = String(result.taskId);
      if (attemptId) await atomic(path.join(root, 'provider', attemptId + '.json'), result);
      if (root && action === 'chat' && result?.ok && typeof result.text === 'string') await atomic(path.join(root, 'text-results', callId + '-part.json'), { requestId: callId, text: result.text, outputTruncated: !!result.outputTruncated });
      await writes;
      row.status = result?.ok === false ? 'uncertain' : 'completed';
      row.usage = normalizedUsage(result?.usage);
      row.cost = normalizedCost(result?.cost);
      if (action === 'chat' && runId) await require('./analysis-budget.cjs').recordAnalysis(profile, runId, callId, row.usage);
      return result;
    } catch (error) {
      await writes.catch(() => {});
      row.status = 'uncertain'; if (error.taskId) row.taskId = String(error.taskId);
      throw error;
    } finally {
      row.finishedAt = new Date().toISOString(); row.durationMs = Date.parse(row.finishedAt) - Date.parse(row.startedAt);
      try { await receipt(); await atomic(file, row); } finally { active.delete(callId); }
    }
  }
  async function list(runId) {
    if (runId) id(runId);
    const rows = [], issues = [];
    for (const name of await fs.readdir(directory).catch(e => { if (e.code === 'ENOENT') return []; throw e; })) {
      if (!name.endsWith('.json')) continue;
      try {
        const row = await read(path.join(directory, name));
        if (!row || row.callId + '.json' !== name || !['requesting', 'completed', 'uncertain'].includes(row.status) || typeof row.action !== 'string' || typeof row.startedAt !== 'string' || !Number.isFinite(Date.parse(row.startedAt))) throw new Error('无效调用记录');
        if (runId && row.runId !== runId) continue;
        rows.push({ ...row, usage: normalizedUsage(row.usage), status: row.status === 'requesting' && !active.has(row.callId) ? 'uncertain' : row.status });
      } catch { issues.push(name); }
    }
    rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const knownCosts = {};
    for (const row of rows) { const cost = normalizedCost(row.cost); if (cost) knownCosts[cost.currency] = (knownCosts[cost.currency] || 0) + cost.amount; }
    return { total: rows.length, active: rows.filter(r => r.status === 'requesting').length, uncertain: rows.filter(r => r.status === 'uncertain').length, images: rows.filter(r => r.action === 'image').length, queries: rows.filter(r => r.action === 'query').length, tokens: rows.reduce((n, r) => n + (r.usage?.totalTokens || 0), 0), missingUsage: rows.filter(r => r.action !== 'connection' && !r.usage).length, missingTotalUsage: rows.filter(r => r.action !== 'connection' && !Number.isSafeInteger(r.usage?.totalTokens)).length, cost: null, knownCosts, missingCost: rows.filter(row => row.action !== 'connection' && !normalizedCost(row.cost)).length, rows: rows.slice(0, 100), issues };
  }
  async function completeText(trace, text) {
    if (!trace?.runId || !trace.callId) return;
    if (typeof text !== 'string' || !text.trim()) throw new Error('文字结果为空，不能记为已完成');
    await atomic(path.join(profile, 'skill-runs', id(trace.runId), 'text-results', id(trace.callId) + '.json'), { requestId: trace.callId, complete: true, text, completedAt: new Date().toISOString() });
  }
  return { run, list, completeText, hasActiveRun: runId => [...active.values()].some(row => row.runId === runId) };
}
module.exports = { createCallLedger, normalizedUsage, normalizedCost };
