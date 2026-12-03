const sharp = require('sharp');
const { uuid, stamp, digest } = require('./workflow-store.cjs');
const { readImageSource } = require('./image-files.cjs');

async function prepareChatMessage(p, input, { store }) {
  const text = String(input.text || '').trim();
  if (!text || text.length > 32000) throw new Error('请输入 1–32000 个字符');
  const session = p.sessions.find(s => s.id === p.activeSessionId && !s.deleted && !s.archived);
  if (!session) throw new Error('请先新建对话');
  const mode = input.chatMode === 'image' ? 'image' : 'text';
  const options = (await import('../server/chatImageOptions.mjs')).chatImageOptions(input.imageOptions);
  const attachments = input.attachments || [], referenceIds = input.referenceIds || [];
  if (!Array.isArray(attachments) || !Array.isArray(referenceIds) || attachments.length + referenceIds.length > 6) throw new Error('最多添加 6 张参考图');
  if (referenceIds.some(id => !p.files.some(f => f.id === id && f.mime.startsWith('image/')))) throw new Error('参考图不存在');
  const prepared = [];
  for (const item of attachments) {
    if (typeof item.data !== 'string' || item.data.length > 12 * 1024 * 1024) throw new Error('单张参考图不能超过 8 MB');
    const bytes = Buffer.from(item.data, 'base64');
    if (bytes.length > 8 * 1024 * 1024) throw new Error('单张参考图不能超过 8 MB');
    // Decode before committing any user message; arbitrary file bytes never reach a model.
    const png = await sharp(bytes, { limitInputPixels: 40000000 }).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    prepared.push({ name: `${uuid()}.png`, content: png });
  }
  const refs = [...referenceIds];
  for (const item of prepared) {
    const file = await store.put(p, { ...item, kind: 'original', mime: 'image/png', role: 'reference' });
    refs.push(file.id);
  }
  const request = { id: uuid(), sessionId: session.id, text, mode, options, referenceIds: refs };
  session.messages.push({ id: request.id, role: 'user', text, at: stamp(), referenceIds: refs, ...(mode === 'image' ? { imageOptions: options } : {}) });
  p.chatPreferences = { mode, ratio: options.ratio, resolution: options.resolution };
  return request;
}

async function runChat(p, input, signal, { store, models, configuration, persist }) {
  const session = p.sessions.find(s => s.id === input.sessionId);
  if (!session) throw new Error('对话不存在');
  // A completed request is never replayed by Resume.
  if (session.messages.some(m => m.replyTo === input.id)) return;
  p.run.state = input.mode === 'image' ? 'producing' : 'planning';
  const role = input.mode === 'image' ? 'image' : 'analysis';
  const selected = await configuration(p, role);
  p.run.request = { stage: 'queued', startedAt: stamp(), modelName: selected.name || selected.modelId };
  await persist(p, input.mode === 'image' ? '正在生成图片' : '正在回复');
  const imageData = async id => {
    const file = p.files.find(f => f.id === id);
    if (!file) throw new Error('参考图不存在');
    const bytes = await sharp(await store.bytes(file), { limitInputPixels: 40000000 }).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${bytes.toString('base64')}`;
  };
  const progress = async event => {
    p.run.request = { ...p.run.request, stage: event.stage, modelName: event.modelName || p.run.request.modelName, retryAt: event.retryAt, outputCharacters: event.outputCharacters };
    await persist(p);
  };
  const reply = data => session.messages.push({ id: uuid(), role: 'assistant', at: stamp(), replyTo: input.id, ...data });
  try {
    if (input.mode !== 'image') {
      const history = session.messages.filter(m => ['user', 'assistant'].includes(m.role) && m.kind !== 'error' && m.text).slice(-20);
      let total = 0;
      const retained = [];
      for (const m of [...history].reverse()) {
        if (retained.length && total + m.text.length > 32000) break;
        total += m.text.length; retained.unshift(m);
      }
      const messages = [];
      for (const m of retained) messages.push({ role: m.role, content: m.text, ...(m.id === input.id && input.referenceIds.length ? { images: await Promise.all(input.referenceIds.map(imageData)) } : {}) });
      const callId = uuid(); (p.run.calls ||= []).push(callId);
      const result = await models.invoke({ projectId: p.id, taskId: p.run.id, model: selected, resolveModel: () => configuration(p, role), action: 'text', callId, signal, progress,
        payload: { prompt: input.text, messages, system: '你是 Twin Stars 对话助手。直接回应用户，结合当前对话上下文。仅讨论和回答问题；图片生成由用户在输入框明确选择后执行，不要声称生成了实际未调用的图片。' } });
      if (!result.text?.trim()) throw new Error('模型没有返回正文，请重试');
      reply({ text: result.text });
    } else {
      p.run.chatJobs ||= [];
      let job = p.run.chatJobs.find(j => j.requestId === input.id), result;
      if (job && ['submitting', 'unknown', 'received'].includes(job.status)) {
        // Only query the accepted request. A timeout is not proof of rejection.
        result = job.result || await models.reconcile(job.callId, job.model);
        if (!result?.ok) throw new Error('原生图任务尚未完成，请稍后查询结果；不会重复提交');
      } else {
        if (job?.status === 'completed') return;
        job ||= { id: uuid(), requestId: input.id, sessionId: input.sessionId };
        if (!p.run.chatJobs.includes(job)) p.run.chatJobs.push(job);
        Object.assign(job, { callId: uuid(), model: structuredClone(selected), status: 'submitting', options: input.options, prompt: input.text });
        (p.run.calls ||= []).push(job.callId);
        await persist(p);
        try {
          result = await models.invoke({ projectId: p.id, taskId: p.run.id, model: selected, resolveModel: () => configuration(p, role), action: 'image', callId: job.callId, signal,
            payload: { prompt: input.text, images: await Promise.all(input.referenceIds.map(imageData)), size: input.options.size, aspectRatio: input.options.ratio, imageResolution: input.options.resolution, count: 1 },
            progress: async event => { if (event.model) job.model = structuredClone(event.model); if (event.taskId) job.providerTaskId = event.taskId; await progress(event); } });
          // Retain provider result before decoding/sizing; a local processing error must not bill twice.
          job.result = result; job.status = 'received'; await persist(p);
        } catch (error) {
          job.status = job.result ? 'received' : error.outcome === 'failed' || (error.httpStatus >= 400 && error.httpStatus < 500 && !error.taskId && !job.providerTaskId) ? 'failed' : 'unknown';
          job.error = error.message; await persist(p); throw error;
        }
      }
      if (!result.images?.length) throw new Error('服务商没有返回图片');
      const raw = await readImageSource(result.images[0]);
      const original = await sharp(raw.bytes, { limitInputPixels: 80000000 }).rotate().png().toBuffer();
      const native = await sharp(original).metadata();
      const { width, height } = input.options;
      const adjusted = native.width !== width || native.height !== height;
      // Preserve every pixel of the supplied canvas, never stretch/crop to force a ratio.
      const bytes = adjusted ? await sharp(original).resize(width, height, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer() : original;
      const putImage = async (name, content) => {
        const existing = p.files.find(f => f.name === name && f.kind === 'output');
        if (existing) {
          if (existing.versions.at(-1).hash !== digest(content)) throw new Error('已保存图片与原请求结果不一致，请核对');
          return existing;
        }
        return store.put(p, { name, content, kind: 'output', mime: 'image/png' });
      };
      const originalFile = adjusted ? await putImage(`对话图片/${job.id}-原图.png`, original) : null;
      const file = await putImage(`对话图片/${job.id}.png`, bytes);
      job.status = 'completed'; job.fileId = file.id; delete job.result;
      reply({ text: adjusted ? '图片已生成，已保留完整画面并适配所选尺寸。' : '图片已生成。', imageIds: [file.id], originalImageId: originalFile?.id, imageOptions: input.options, prompt: input.text });
    }
    p.run.state = 'intake'; p.run.error = ''; await persist(p, '就绪');
  } finally {
    p.run.request.finishedAt = stamp(); await persist(p);
  }
}
module.exports = { prepareChatMessage, runChat };
