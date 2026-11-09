import { Agent } from "undici";

// Long inference remains supported, but an abandoned transport cannot wait forever.
// Abort is an unknown remote outcome, never permission to replay a paid request.
const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
export const modelFetch = (url, options = {}) =>
  globalThis.fetch(url, { ...options, dispatcher, signal: AbortSignal.any([
    AbortSignal.timeout(30 * 60 * 1000), ...(options.signal ? [options.signal] : []),
  ]) });
