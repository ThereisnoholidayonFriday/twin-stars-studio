const { id, atomic, read } = require('./service-storage.cjs');
const path = require('node:path');
function buildLovartArguments(config, tool, input) {
  if (!config?.fields?.prompt || !config.fields.image || !tool) throw new Error('请先连接 Lovart 并配置生成工具');
  const args = { ...config.defaults }, images = input.images || [input.image];
  if (!images.length || images.some(image => typeof image !== 'string' || !image)) throw new Error('Lovart 缺少实际参考图');
  for (const [key, value] of Object.entries({ prompt: input.prompt, image: images, width: input.width, height: input.height, model: 'vertex/nano-banana-2-1', resolution: '2K', project: input.projectId })) {
    if (!config.fields[key] || value === undefined) continue;
    const field = config.fields[key], schema = tool.inputSchema?.properties?.[field];
    if (!schema) throw new Error('配置字段不在真实工具定义中：' + field);
    if (key === 'image') {
      if (schema.type !== 'array' && images.length > 1) throw new Error('当前 Lovart 工具只支持一张参考图，无法同时提交当前画布与产品身份图；请配置支持多参考图的工具后重试');
      if (schema.maxItems && images.length > schema.maxItems) throw new Error('Lovart 参考图数量超过工具上限');
      args[field] = schema.type === 'array' ? images : images[0];
    } else args[field] = schema.type === 'array' ? [value] : value;
  }
  if (!config.fields.model && !Object.values(args).includes('vertex/nano-banana-2-1')) throw new Error('Lovart 必须明确配置 Nano Banana 2.1 模型字段');
  if (!config.fields.resolution && !Object.values(args).includes('2K')) throw new Error('Lovart 必须明确配置 2K 分辨率字段');
  return args;
}
function createLovartAdapter(profile, credentials) {
  const file = path.join(profile, 'lovart-connection.json');
  const active = new Set();
  async function connect(config, action, signal) {
    signal?.throwIfAborted();
    const endpoint = new URL(config.endpoint);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Lovart MCP 需要 HTTPS 服务地址');
    const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/client/streamableHttp.js')]);
    signal?.throwIfAborted();
    const key = (await credentials.list()).find(k => k.id === 'studio-lovart' && k.baseUrl === config.endpoint)?.key;
    const client = new Client({ name: 'twin-stars-studio', version: '0.1.28' });
    const abort = () => { void client.close().catch(() => {}); };
    signal?.throwIfAborted(); signal?.addEventListener('abort', abort, { once: true });
    try {
      await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { signal, headers: key ? { Authorization: `Bearer ${key}` } : {} } }));
      signal?.throwIfAborted();
      return await action(client);
    } finally { signal?.removeEventListener('abort', abort); await client.close().catch(() => {}); }
  }
  async function configure(value) {
    if (value.token) await credentials.save({ id: 'studio-lovart', baseUrl: value.endpoint, key: value.token });
    const result = await connect(value, client => client.listTools());
    const selected = result.tools.find(t => t.name === value.toolName);
    if (value.toolName && !selected) throw new Error('指定生成工具不存在');
    if (selected && !/image|图片|图像|generate/i.test(selected.name + ' ' + selected.description)) throw new Error('请选择图片生成工具');
    const queryTool = result.tools.find(t => t.name === value.queryTool);
    if (value.queryTool && (!queryTool || !queryTool.annotations?.readOnlyHint && !/get|query|status|查询/i.test(queryTool.name))) throw new Error('任务查询必须选择实际的只读查询工具');
    const config = { endpoint: value.endpoint, toolName: value.toolName || '', queryTool: value.queryTool || '', queryField: value.queryField || 'task_id', resultPaths: value.resultPaths || {}, fields: value.fields || {}, defaults: value.defaults || {}, tools: result.tools, verifiedAt: new Date().toISOString() };
    await atomic(file, config); return config;
  }
  async function generate(input, trace = {}) {
    const abort = new AbortController(), request = { runId: trace.runId, abort };
    active.add(request);
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(360000)]);
    try { return await generateRequest(input, signal); } finally { active.delete(request); }
  }
  async function generateRequest(input, signal) {
    signal.throwIfAborted();
    const config = await read(file);
    signal.throwIfAborted();
    if (!config?.toolName || !config.fields.prompt || !config.fields.image) throw new Error('请先连接 Lovart 并配置生成工具的提示词、参考图字段');
    return connect(config, async client => {
      const tools = await client.listTools(undefined, { signal, timeout: 30000 });
      const tool = tools.tools.find(t => t.name === config.toolName);
      if (!tool) throw new Error('Lovart 生成工具已不可用');
      const args = buildLovartArguments(config, tool, input);
      const result = await client.callTool({ name: config.toolName, arguments: args }, undefined, { timeout: 300000, signal });
      signal.throwIfAborted();
      if (result.isError) throw new Error('Lovart 返回工具错误：' + JSON.stringify(result.content));
      return normalizeLovartResult(result, config);
    }, signal);
  }
  async function query(taskId) {
    const config = await read(file);
    if (!taskId || !config?.queryTool) throw new Error('Lovart 未配置任务查询工具或未返回任务 ID，请核对服务商；不会重新生图');
    return connect(config, async client => {
      const schema = config.tools.find(t => t.name === config.queryTool)?.inputSchema;
      const args = { [config.queryField]: taskId, ...(schema?.properties?.include_images ? { include_images: true } : {}) };
      return normalizeLovartResult(await client.callTool({ name: config.queryTool, arguments: args }, undefined, { timeout: 30000 }), config);
    });
  }
  function abortRun(runId) { if (runId) for (const request of active) if (request.runId === runId) request.abort.abort(new DOMException('已停止本地等待，Lovart 远端结果待核对', 'AbortError')); }
  async function available() {
    const config=await read(file);
    if(!config?.endpoint||!config.verifiedAt||!config.toolName||!config.fields?.prompt||!config.fields?.image)return {ready:false};
    try{return await connect(config,async client=>{
      const result=await client.listTools(undefined,{timeout:10000});
      const tool=result.tools.find(t=>t.name===config.toolName);
      buildLovartArguments(config,tool,{prompt:'connection-check',images:['data:image/png;base64,connection-check'],width:1024,height:1024,projectId:'connection-check'});
      return {ready:true,checkedAt:new Date().toISOString(),provider:'lovart',model:'vertex/nano-banana-2-1',resolution:'2K'};
    },AbortSignal.timeout(15000));}catch{return {ready:false};}
  }
  return { configure, generate, query, available, abortRun, status: () => read(file) };
}
function normalizeLovartResult(result, config) {
  if (result.isError) throw new Error('Lovart 查询返回错误：' + JSON.stringify(result.content));
  let structured = result.structuredContent;
  if (!structured) for (const block of result.content || []) if (block.type === 'text') { try { structured = JSON.parse(block.text); break; } catch {} }
  const readPath = field => {
    const keys = (config.resultPaths?.[field] || field).split('.');
    if (keys.some(k => ['__proto__', 'prototype', 'constructor'].includes(k))) throw new Error('无效结果字段');
    return keys.reduce((value, key) => value?.[key], structured);
  };
  const lovartResult = Object.fromEntries(['task_id', 'artifact_id', 'tool_result_reference', 'status', 'url', 'project_id', 'model', 'resolution'].map(k => [k, readPath(k)]));
  const images = (result.content || []).filter(c => c.type === 'image').map(c => `data:${c.mimeType};base64,${c.data}`);
  const imageUrl = readPath('image_url');
  if (!images.length && typeof imageUrl === 'string' && /^https:\/\//.test(imageUrl)) images.push(imageUrl);
  return { raw: result, images, lovartResult, status: lovartResult.status, taskId: lovartResult.task_id, toolName: config.toolName, verifiedAt: config.verifiedAt };
}
module.exports = { createLovartAdapter, normalizeLovartResult, buildLovartArguments };
