// Bound the decoded response before concatenating or converting it to a string.
// Fetch transparently decompresses HTTP bodies, so Content-Length alone is insufficient.
function abortReason(signal) {
  return signal?.reason || new DOMException('请求已停止', 'AbortError');
}

function cancelBody(body, reason) {
  try { void Promise.resolve(body?.cancel(reason)).catch(() => {}); } catch {}
}

async function readLimitedBody(response, { maxBytes, signal, label = '响应', code = 'RESPONSE_TOO_LARGE' }) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('Invalid response byte limit');
  const tooLarge = () => Object.assign(new Error(`${label}超过 ${maxBytes / (1024 * 1024)} MB 限制`), {
    status: 502, category: 'response', code, limitBytes: maxBytes,
  });
  if (signal?.aborted) { cancelBody(response.body, abortReason(signal)); throw abortReason(signal); }
  const declared = Number(response.headers?.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    const error = tooLarge(); cancelBody(response.body, error); throw error;
  }
  const reader = response.body?.getReader();
  if (!reader) throw Object.assign(new Error(`${label}为空`), { status: 502, category: 'response' });
  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = reject; });
  const onAbort = () => { const error = abortReason(signal); rejectAbort(error); cancelBody(reader, error); };
  signal?.addEventListener('abort', onAbort, { once: true });
  const chunks = [];
  let bytes = 0;
  try {
    // Check after subscribing as well, including signals aborted by custom stream implementations.
    if (signal?.aborted) onAbort();
    while (true) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (signal?.aborted) throw abortReason(signal);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw tooLarge();
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, bytes);
  } catch (error) {
    cancelBody(reader, error);
    throw error;
  } finally {
    chunks.length = 0;
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
}

module.exports = { readLimitedBody, cancelBody };
