const crypto = require('node:crypto');

// A private process channel, with explicit methods and request-scoped callbacks.
// No timeout/retry of mutations: losing a reply never means a call did not run.
function createAgentRpc(send, methods = {}) {
  const pending = new Map(), callbacks = new Map();
  let closed = false;
  function encode(value, owned) {
    if (typeof value === 'function') {
      const key = crypto.randomUUID(); callbacks.set(key, value); owned.push(key);
      return { __rpcCallback: key };
    }
    if (Array.isArray(value)) return value.map(v => encode(v, owned));
    if (value && typeof value === 'object') {
      if (Object.hasOwn(value, '__rpcCallback')) throw new Error('保留的进程消息字段');
      if (Buffer.isBuffer(value) || value instanceof Uint8Array) return value;
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v, owned)]));
    }
    return value;
  }
  function decode(value) {
    if (value && typeof value === 'object' && Object.hasOwn(value, '__rpcCallback')) return (...args) => call('@callback', [value.__rpcCallback, ...args]);
    if (Array.isArray(value)) return value.map(decode);
    if (value instanceof Uint8Array) return Buffer.from(value);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
    return value;
  }
  function call(method, args = []) {
    if (closed) return Promise.reject(Object.assign(new Error('Agent 执行进程已断开；请核对已保存状态后继续'), { code: 'AGENT_DISCONNECTED' }));
    if (pending.size >= 512) return Promise.reject(new Error('Agent 通道请求过多'));
    const requestId = crypto.randomUUID(), owned = [];
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject, owned });
      try { send({ type: 'request', requestId, method, args: encode(args, owned) }); }
      catch (error) { pending.delete(requestId); owned.forEach(k => callbacks.delete(k)); reject(error); }
    });
  }
  async function receive(message) {
    if (closed || !message || typeof message.requestId !== 'string') return;
    if (message.type === 'reply') {
      const item = pending.get(message.requestId); if (!item) return;
      pending.delete(message.requestId); item.owned.forEach(k => callbacks.delete(k));
      if (message.error) item.reject(Object.assign(new Error(message.error.message), message.error));
      else item.resolve(decode(message.value));
      return;
    }
    if (message.type !== 'request') return;
    let reply;
    try {
      const args = decode(message.args);
      if (!Array.isArray(args)) throw new Error('无效 Agent 参数');
      const fn = message.method === '@callback' ? callbacks.get(args.shift()) : Object.hasOwn(methods, message.method) ? methods[message.method] : null;
      if (typeof fn !== 'function') throw new Error('未注册的 Agent 方法');
      reply = { value: await fn(...args) };
    } catch (error) {
      // Keep model recovery metadata across both calls and callbacks without
      // serializing arbitrary error properties (configuration, credentials, stack).
      reply = { error: Object.fromEntries(['message', 'code', 'requestId', 'stage', 'recoverable', 'taskId', 'outputTruncated', 'partialText', 'parts', 'httpStatus', 'status', 'category', 'errorCategory', 'providerResult'].filter(k => error[k] !== undefined).map(k => [k, error[k]])) };
    }
    if (!closed) { try { send({ type: 'reply', requestId: message.requestId, ...reply }); } catch { /* exit handler rejects callers */ } }
  }
  function close() {
    closed = true;
    for (const item of pending.values()) item.reject(Object.assign(new Error('Agent 执行进程已断开；请求未自动重试'), { code: 'AGENT_DISCONNECTED' }));
    pending.clear(); callbacks.clear();
  }
  return { call, receive, close, get closed() { return closed; } };
}
module.exports = { createAgentRpc };
