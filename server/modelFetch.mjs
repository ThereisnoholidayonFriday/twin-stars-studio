import { Agent } from "undici";

// Model inference may take minutes. Keep transport establishment safeguards, but
// do not impose a deadline on response headers or a pause in the response body.
// This dispatcher is model-scoped; other networking keeps its own limits.
const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
export const modelFetch = (url, options) =>
  globalThis.fetch(url, { ...options, dispatcher });
