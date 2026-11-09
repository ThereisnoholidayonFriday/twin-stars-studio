const http = require('node:http');
const crypto = require('node:crypto');
const { id } = require('./service-storage.cjs');
function createRemoteTaskBridge(runner) {
  let httpServer, token, allowed = new Set(), resumeAllowed = false, url = '';
  const receipts = new Map();
  let operation = Promise.resolve();
  const enqueue = action => { const next = operation.catch(() => {}).then(action); operation = next; return next; };
  const status = () => ({ enabled: !!httpServer, url, runIds: [...allowed], allowResume: resumeAllowed });
  async function stop() {
    const server = httpServer; httpServer = undefined; token = undefined; allowed = new Set(); url = ''; receipts.clear();
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    return status();
  }
  const summary = run => ({ id: run.id, projectId: run.projectId || run.project?.id, status: run.status, stage: run.stage, waiting: run.waiting ? { kind: run.waiting.kind, stage: run.waiting.stage } : null, updatedAt: run.updatedAt });
  async function invoke(name, args = {}) {
    const runId = id(args.runId);
    if (!allowed.has(runId)) throw Error('该任务没有授权给微信桥接。');
    if (name === 'studio_task_status') return summary(await runner.get(runId));
    if (!['studio_task_pause', 'studio_task_resume'].includes(name)) throw Error('未开放的任务操作。');
    if (name === 'studio_task_resume' && !resumeAllowed) throw Error('本次连接未授权恢复任务，请在桌面明确开启。');
    if (!/^[\w-]{8,100}$/.test(args.requestId || '')) throw Error('修改操作必须提供唯一 requestId；超时重试使用同一个值。');
    const key = args.requestId, signature = `${name}:${runId}`;
    if (receipts.has(key)) {
      const previous = receipts.get(key);
      if (previous.signature !== signature) throw Error('requestId 已用于另一项操作。');
      return previous.result;
    }
    if (receipts.size >= 1000) throw Error('本次会话操作记录已满，请在桌面重新开启桥接。');
    const authorization = token;
    const result = (async () => {
      const before = await runner.get(runId);
      if (!token || authorization !== token || !allowed.has(runId)) throw Error('桥接授权已撤销。');
      if (name === 'studio_task_resume' && before.status !== 'paused') throw Error('只有已暂停的现有任务可远程恢复；新任务及方案确认需在桌面完成。');
      await (name === 'studio_task_pause' ? runner.pause(runId) : runner.resume(runId));
      return summary(await runner.get(runId));
    })();
    receipts.set(key, { signature, result });
    return result;
  }
  async function start(input) {
    if (!Array.isArray(input.runIds) || !input.runIds.length || input.runIds.length > 50 || input.dmPolicy !== 'allowlist' || !String(input.allowedUsers || '').trim()) throw Error('请限定微信授权用户，并选择至少一个已有任务。');
    const runIds = [...new Set(input.runIds.map(id))];
    for (const runId of runIds) if (!await runner.get(runId)) throw Error('任务不存在，请刷新项目后重新选择。');
    await stop(); allowed = new Set(runIds); resumeAllowed = input.allowResume === true; token = crypto.randomBytes(32).toString('hex');
    const [{ Server }, { StreamableHTTPServerTransport }, { ListToolsRequestSchema, CallToolRequestSchema }] = await Promise.all([import('@modelcontextprotocol/sdk/server/index.js'), import('@modelcontextprotocol/sdk/server/streamableHttp.js'), import('@modelcontextprotocol/sdk/types.js')]);
    const tools = ['studio_task_status', 'studio_task_pause', ...(resumeAllowed ? ['studio_task_resume'] : [])].map(name => ({ name, description: name.endsWith('status') ? '查询已授权任务的状态，不返回项目正文或密钥' : name.endsWith('pause') ? '暂停已授权任务；requestId 用于避免重复执行' : '恢复已在桌面授权且暂停的任务，可能继续使用原有生成额度；不创建新任务', annotations: { readOnlyHint: name.endsWith('status'), destructiveHint: false, idempotentHint: true }, inputSchema: { type: 'object', properties: { runId: { type: 'string', enum: runIds }, ...(name.endsWith('status') ? {} : { requestId: { type: 'string', minLength: 8, description: '唯一操作标识；重试沿用原值' } }) }, required: ['runId', ...(name.endsWith('status') ? [] : ['requestId'])], additionalProperties: false } }));
    const server = http.createServer(async (req, res) => {
      const send = (statusCode, message) => { res.writeHead(statusCode, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: message })); };
      const provided = String(req.headers.authorization || '').replace(/^Bearer /, '');
      if (!token || Buffer.byteLength(provided) !== Buffer.byteLength(token) || !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(token))) return send(401, 'Unauthorized');
      if (req.headers.origin || req.url !== '/mcp' || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) return send(403, 'Forbidden');
      if (req.method !== 'POST') return send(405, 'Use MCP POST');
      let bytes = 0, chunks = [], mcp;
      try {
        for await (const chunk of req) { bytes += chunk.length; if (bytes > 256 * 1024) return send(413, 'Request too large'); chunks.push(chunk); }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        mcp = new Server({ name: 'twin-stars-local-tasks', version: '1.0.0' }, { capabilities: { tools: {} } });
        mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
        mcp.setRequestHandler(CallToolRequestSchema, async request => {
          try { return { content: [{ type: 'text', text: JSON.stringify(await invoke(request.params.name, request.params.arguments)) }] }; }
          catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
        });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => { void mcp.close(); });
        await mcp.connect(transport); await transport.handleRequest(req, res, body);
      } catch { if (!res.headersSent) send(400, 'Invalid MCP request'); else res.end(); await mcp?.close().catch(() => {}); }
    });
    server.requestTimeout = 15000; server.headersTimeout = 10000;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    httpServer = server; url = `http://127.0.0.1:${server.address().port}/mcp`;
    return { ...status(), token, config: `mcp_servers:\n  twin_stars:\n    url: "${url}"\n    headers:\n      Authorization: "Bearer \${TWIN_STARS_TASK_TOKEN}"\n    skip_preflight: true\n    trust: untrusted\n    supports_parallel_tool_calls: false\n` };
  }
  return { start: input => enqueue(() => start(input)), stop: () => enqueue(stop), status, close: () => enqueue(stop) };
}
module.exports = { createRemoteTaskBridge };
