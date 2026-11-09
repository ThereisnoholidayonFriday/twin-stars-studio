const crypto = require('node:crypto');
function endpoint(value) {
  const url = new URL(value);
  if (url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol) || url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw Error('远程连接须使用 HTTPS；本机可用 HTTP。令牌请填写专用输入框。');
  return url;
}
function createConnectorService() {
  const sessions = new Map(), connecting = new Map();
  let closed = false;
  async function disconnect(input) {
    const pending = connecting.get(input.id); connecting.delete(input.id);
    const session = sessions.get(input.id); sessions.delete(input.id);
    session?.abort?.abort();
    await pending?.client?.close().catch(() => {});
    await session?.client?.close().catch(() => {}); return true;
  }
  async function connect(input) {
    if (closed) throw Error('连接服务已关闭。');
    const config = input.connector;
    if (!config || !['MCP', 'API'].includes(config.type) || typeof config.id !== 'string') throw Error('请选择 MCP 或 HTTP API 连接器。消息通道请在微信连接设置中配置。');
    if (connecting.has(config.id)) throw Error('正在连接，请稍候。');
    if (sessions.get(config.id)?.busy) throw Error('工具仍在执行，请等待结果再重新连接。');
    const token = String(input.token || '');
    if (token.length > 8192 || /[\r\n]/.test(token)) throw Error('令牌格式无效。');
    const previous = sessions.get(config.id); sessions.delete(config.id);
    const attempt = {}; connecting.set(config.id, attempt); let client;
    try {
      await previous?.client?.close().catch(() => {});
      if (closed || connecting.get(config.id) !== attempt) throw Error('连接已取消。');
      const signature = crypto.createHash('sha256').update(JSON.stringify(config)).digest('hex');
      if (config.type === 'API') {
        const url = endpoint(config.endpoint);
        sessions.set(config.id, { type: 'API', url, token, signature });
        return { status: 'ready', tools: [{ name: 'GET', description: '读取配置的固定 URL' }, { name: 'POST', description: '向配置的固定 URL 提交 JSON' }], note: '地址已校验，尚未发送请求。点击执行后才访问服务。' };
      }
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
      client = new Client({ name: 'twin-stars-studio', version: require('../package.json').version });
      attempt.client = client;
      if (closed || connecting.get(config.id) !== attempt) throw Error('连接已取消。');
      let transport;
      if (config.endpoint.trim().startsWith('{')) {
        const value = JSON.parse(config.endpoint);
        if (typeof value.command !== 'string' || !value.command.trim() || value.command.includes('\0') || value.args !== undefined && (!Array.isArray(value.args) || value.args.some(v => typeof v !== 'string')) || value.env || value.cwd) throw Error('stdio 支持 command 和字符串 args；请勿在配置中嵌入环境密钥。');
        const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
        transport = new StdioClientTransport({ command: value.command, args: value.args || [], stderr: 'ignore' });
      } else {
        const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
        transport = new StreamableHTTPClientTransport(endpoint(config.endpoint), { requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} } });
      }
      if (closed || connecting.get(config.id) !== attempt) throw Error('连接已取消。');
      const timeout = setTimeout(() => { void client.close().catch(() => {}); }, 30000);
      let tools = [], cursor;
      try {
        await client.connect(transport);
        for (let page = 0; page < 20; page++) {
          const result = await client.listTools(cursor ? { cursor } : undefined, { timeout: 10000 });
          tools.push(...result.tools); cursor = result.nextCursor;
          if (!cursor) break;
        }
        if (cursor) throw Error('工具清单超过支持范围，请缩小服务工具集。');
      } finally { clearTimeout(timeout); }
      if (closed || connecting.get(config.id) !== attempt) throw Error('连接已取消。');
      sessions.set(config.id, { type: 'MCP', client, tools, signature, token });
      return { status: 'connected', tools };
    } catch (error) { await client?.close().catch(() => {}); throw Error('连接未完成：' + String(error.message).replaceAll(token || '\0', '[令牌]')); }
    finally { if (connecting.get(config.id) === attempt) connecting.delete(config.id); }
  }
  async function execute(input) {
    const session = sessions.get(input.connector?.id);
    if (!session || session.signature !== crypto.createHash('sha256').update(JSON.stringify(input.connector)).digest('hex')) throw Error('连接已失效或配置已改变，请重新连接。');
    if (input.confirmed !== true) throw Error('执行前请确认工具名称和参数。');
    if (session.busy) throw Error('上一个请求仍在执行，请勿重复提交。');
    if (!input.arguments || typeof input.arguments !== 'object' || Array.isArray(input.arguments) || JSON.stringify(input.arguments).length > 256 * 1024) throw Error('参数必须为不超过 256 KB 的 JSON 对象。');
    session.busy = true;
    session.abort = new AbortController();
    try {
      if (session.type === 'MCP') {
        if (!session.tools.some(tool => tool.name === input.tool)) throw Error('工具不在当前连接的发现清单中。');
        const result = await session.client.callTool({ name: input.tool, arguments: input.arguments }, undefined, { timeout: 120000, signal: session.abort.signal });
        session.abort.signal.throwIfAborted();
        return session.token ? JSON.parse(JSON.stringify(result).replaceAll(session.token, '[令牌]')) : result;
      }
      if (!['GET', 'POST'].includes(input.tool)) throw Error('API 仅支持 GET / POST。');
      const url = new URL(session.url);
      if (input.tool === 'GET') for (const [key, value] of Object.entries(input.arguments)) {
        if (value !== null && typeof value === 'object') throw Error('GET 查询参数须为文本、数字或布尔值。');
        url.searchParams.set(key, String(value));
      }
      const response = await fetch(url, { method: input.tool, redirect: 'error', signal: AbortSignal.any([session.abort.signal, AbortSignal.timeout(30000)]), headers: { Accept: 'application/json', ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}), ...(input.tool === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, ...(input.tool === 'POST' ? { body: JSON.stringify(input.arguments) } : {}) });
      let text = '', bytes = 0; const decoder = new TextDecoder();
      for await (const chunk of response.body || []) { bytes += chunk.length; if (bytes > 4 * 1024 * 1024) throw Error('响应超过 4 MB，请缩小请求范围。'); text += decoder.decode(chunk, { stream: true }); }
      text += decoder.decode();
      return { status: response.status, ok: response.ok, body: text.replaceAll(session.token || '\0', '[令牌]') };
    } catch (error) { throw Error('请求未正常完成，未自动重试；请核对服务端结果后再决定是否重试。' + String(error.message).replaceAll(session.token || '\0', '[令牌]')); }
    finally { session.busy = false; }
  }
  return { connect, execute, disconnect, close: () => { closed = true; return Promise.all([...new Set([...sessions.keys(), ...connecting.keys()])].map(id => disconnect({ id }))); } };
}
module.exports = { createConnectorService };
