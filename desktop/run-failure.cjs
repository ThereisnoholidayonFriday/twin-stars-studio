function unknownResult(error) {
  const category = error?.category || error?.errorCategory || error?.providerResult?.errorCategory;
  const status = Number(error?.httpStatus || error?.status || error?.providerResult?.httpStatus);
  return !!error?.taskId || ['unknown_submit', 'provider_timeout', 'network', 'timeout'].includes(category) || [408, 500, 502, 503, 504, 524].includes(status) || ['AGENT_DISCONNECTED', 'ETIMEDOUT', 'ECONNRESET', 'UND_ERR_SOCKET', 'TEXT_RESULT_UNKNOWN'].includes(error?.code);
}
function runFailure(error) {
  const {CONFLICT_CODES,conflictDetails}=require('./conflict-diagnostics.cjs');
  const category = error?.category || error?.errorCategory || error?.providerResult?.errorCategory;
  const kind = category === 'storage' ? 'storage' : category === 'authorization' ? 'authorization' : category === 'parse' ? 'parse' : unknownResult(error) ? 'model_unknown' : ['response', 'validation', 'content'].includes(category) || error instanceof SyntaxError ? 'validation' : category || error?.httpStatus ? 'model' : 'execution';
  return { kind, message: error?.message || '任务未能完成', ...Object.fromEntries(['code','httpStatus','requestId','ownerRunId','ownerProjectId','consumerRunId','consumerProjectId','sourceTextKey','details'].filter(key=>error?.[key]!==undefined).map(key=>[key,key === 'details' ? conflictDetails(error) : error[key]])), recovery: CONFLICT_CODES.has(error?.code) ? 'review-source-conflict' : error?.code === 'CONTROL_BIND_REJECTED' ? 'review-controls' : error?.code === 'ANALYSIS_BUDGET_EXHAUSTED' ? 'extend-analysis-budget' : kind === 'storage' ? 'retry-save' : kind === 'model_unknown' ? 'review-request' : ['SOURCE_PARSE_OUTDATED', 'SOURCE_REFRESH_PREVIEW_STALE'].includes(error?.code) ? 'refresh-inputs' : ['parse', 'authorization'].includes(kind) ? 'check-source' : 'resume' };
}
module.exports = { unknownResult, runFailure };
