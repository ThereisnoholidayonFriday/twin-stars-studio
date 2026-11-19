const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { atomic, hash, read, within } = require('./service-storage.cjs');
const resources = require('./resource-path.cjs');
const { BUILTIN_VERSION } = require('./skill-registry.cjs');
const { usable } = require('./project-coordinator.cjs');

function localProbes(registry, credentials) {
  return {
    package: async () => {
      const root = resources(), manifest = await read(path.join(root, 'skills-manifest.json'));
      if (manifest?.version !== BUILTIN_VERSION || !Object.keys(manifest.files || {}).length) throw new Error('技能清单版本不匹配或为空');
      for (const [file, expected] of Object.entries(manifest.files)) if (hash(await fs.readFile(within(root, file))) !== expected) throw new Error('技能文件哈希不匹配：' + file);
      const content = await registry.content({ id: 'twin-stars-agent-max', version: BUILTIN_VERSION });
      if (content.missing.length) throw new Error('技能引用缺失：' + content.missing.join('、'));
      return `已校验 ${Object.keys(manifest.files).length} 个固定版本文件及技能引用`;
    },
    python: async () => {
      const result = await promisify(execFile)(path.join(resources(), 'runtime/python/python.exe'), ['-B', '-X', 'utf8', '-c', 'import sys, PIL; print(sys.version.split()[0])'], { windowsHide: true, timeout: 15000, maxBuffer: 10000 });
      return 'Python ' + result.stdout.trim() + ' 与 Pillow 可运行';
    },
    ocr: async () => {
      const configured = !!await require('./glm-ocr.cjs').credentialKey(credentials);
      return { status: configured ? 'configured' : 'missing', detail: configured ? 'GLM OCR 密钥已配置；未发送联网请求，识别能力待实际验证' : '请在设置 → 模型服务中配置 GLM OCR 密钥' };
    },
    documents: async () => {
      const result = await require('./material-formats.cjs').officePreview(Buffer.from('{\\rtf1\\ansi Local document FACT 87654}'), 'fixture.rtf', { ocrEnabled: false });
      if (!result.images?.length || !/87654/.test(result.content)) throw new Error('Office/PDF 测试文档未成功读取和渲染');
      return 'Office 转换及 PDF 页面渲染通过本地测试文档';
    },
  };
}

function createCapabilityAudit({ profile, registry, credentials, probes = localProbes(registry, credentials) }) {
  const reportFile = path.join(profile, 'diagnostics', 'agent-local.json');
  let checking;
  async function inspectLocal() {
    const checks = [];
    const labels = { package: '技能依赖与完整性', python: 'Python 控制运行环境', ocr: 'GLM OCR 配置', documents: '文档转换与页面读取' };
    for (const [key, label] of Object.entries(labels)) {
      try { const result = await probes[key](); checks.push({ id: key, label, ...(typeof result === 'string' ? { status: 'passed', detail: result } : result) }); }
      catch (error) { checks.push({ id: key, label, status: 'failed', detail: String(error.message).slice(0, 600) }); }
    }
    const report = { schemaVersion: 2, ocrEngine: 'glm-ocr', skillVersion: BUILTIN_VERSION, checkedAt: new Date().toISOString(), scope: 'local_only', checks, localPassed: checks.every(check => check.status === 'passed' || check.id === 'ocr' && check.status === 'configured') };
    await atomic(reportFile, report); return report;
  }
  async function check(input = {}) {
    if (!checking) checking = inspectLocal().finally(() => { checking = undefined; });
    const local = await checking;
    return { ...local, project: await projectChecks(input) };
  }
  async function projectChecks({ project = {}, models = [] } = {}) {
    const rows = [], members = models.filter(model => (project.participantModelIds || [project.activeChatModelId, project.generationModelId]).includes(model.id));
    let keys = [], credentialError = false;
    try { keys = await credentials.list(); } catch { credentialError = true; }
    for (const [role, label] of Object.entries({ analysisModelId: '推理与策划', visionModelId: '资料看图', imageModelId: '参考图生成与修正', reviewModelId: '独立终检看图' })) {
      const explicit = project.coordinator?.[role];
      const model = explicit ? members.find(model => model.id === explicit && usable(model, role)) : members.find(model => usable(model, role));
      let endpoint;
      try { endpoint = new URL(model?.baseUrl); if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !(endpoint.protocol === 'https:' || endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) endpoint = null; } catch { endpoint = null; }
      const keyAvailable = !!endpoint && keys.some(key => key.id === model.id && key.baseUrl.replace(/\/$/, '') === model.baseUrl.replace(/\/$/, '') && !!key.key);
      rows.push({ id: role, label, status: model && endpoint && keyAvailable ? 'configured' : 'missing', detail: !model ? '请配置具备该能力的项目成员' : !endpoint ? '模型接口地址无效' : credentialError ? '无法读取本机凭据，请检查密钥设置' : !keyAvailable ? '未找到绑定当前接口的密钥；无需密钥的本地服务请另行验证' : '配置和凭据存在；未发送模型请求，实际能力待验证' });
    }
    rows.push({ id: 'remote', label: '远程能力与商业成品验收', status: 'pending', detail: '需要另行验证联网、真实看图、生图尺寸、产品保真及整套审核；本地自检不替代验收' });
    return rows;
  }
  return { check, latest: async input => { const local = await read(reportFile); return local ? { ...local, project: await projectChecks(input), stale: local.skillVersion !== BUILTIN_VERSION || local.ocrEngine !== 'glm-ocr' } : null; } };
}
module.exports = { createCapabilityAudit, localProbes };
