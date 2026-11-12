function unknownResult(error) {
  const category = error?.category || error?.errorCategory || error?.providerResult?.errorCategory;
  const status = Number(error?.httpStatus || error?.status || error?.providerResult?.httpStatus);
  return !!error?.taskId || ['unknown_submit', 'provider_timeout', 'network', 'timeout'].includes(category) || [408, 504, 524].includes(status) || ['AGENT_DISCONNECTED', 'ETIMEDOUT', 'ECONNRESET', 'UND_ERR_SOCKET', 'TEXT_RESULT_UNKNOWN'].includes(error?.code);
}
function runFailure(error) {
  const category = error?.category || error?.errorCategory || error?.providerResult?.errorCategory;
  const kind = category === 'storage' ? 'storage' : category === 'authorization' ? 'authorization' : category === 'parse' ? 'parse' : unknownResult(error) ? 'model_unknown' : ['response', 'validation', 'content'].includes(category) || error instanceof SyntaxError ? 'validation' : category || error?.httpStatus ? 'model' : 'execution';
  return { kind, message: error?.message || '任务未能完成', ...(error?.code ? { code: error.code } : {}), ...(error?.httpStatus ? { httpStatus: error.httpStatus } : {}), ...(error?.requestId ? { requestId: error.requestId } : {}), recovery: kind === 'storage' ? 'retry-save' : kind === 'model_unknown' ? 'review-request' : error?.code === 'SOURCE_PARSE_OUTDATED' ? 'refresh-inputs' : ['parse', 'authorization'].includes(kind) ? 'check-source' : 'resume' };
}
module.exports = { unknownResult, runFailure };
