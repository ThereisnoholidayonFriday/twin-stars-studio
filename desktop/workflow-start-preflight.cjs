const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { id } = require('./service-storage.cjs');
const { supportsModelTask, modelCapabilityStatus } = require('../server/modelCapabilities.mjs');
const { buildModelRequest } = require('../server/modelBridge.mjs');
const ROLES = { analysisModelId: ['chat', 'text'], visionModelId: ['vision', 'vision'], imageModelId: ['edit', 'edit'], reviewModelId: ['vision', 'vision'] };
function fail(message, code = 'WORKFLOW_START_PREFLIGHT') { throw Object.assign(new Error(message), { category: 'configuration', code }); }
async function checkStartupStorage(profile, folderIds = []) {
  for (const root of ['skill-runs', 'call-ledger', 'material-cache-v2', ...folderIds.map(key => path.join('material-tasks', id(key)))]) {
    const directory = path.join(profile, root); await fs.mkdir(directory, { recursive: true });
    const probe = path.join(directory, '.startup-check-' + crypto.randomUUID()), renamed = probe + '.confirmed'; let handle;
    try { handle = await fs.open(probe, 'wx'); await handle.writeFile('startup-check'); await handle.sync(); await handle.close(); handle = null; await fs.rename(probe, renamed); await fs.unlink(renamed); }
    catch (error) { throw Object.assign(new Error('启动前本地存储检查失败（' + (error.code || 'WRITE_FAILED') + '），未发送模型请求。请检查磁盘空间和目录权限。'), { category: 'storage', code: error.code || 'WRITE_FAILED' }); }
    finally { await handle?.close().catch(() => {}); await Promise.all([probe, renamed].map(file => fs.unlink(file).catch(() => {}))); }
  }
}
/** Local readiness only: never creates capability evidence or calls a provider. */
async function workflowStartPreflight({ profile, project, models = [], settings = {}, materials, credentials, checkStorage = checkStartupStorage }) {
  id(project?.id);
  const warnings = [], checks = [];
  require('./analysis-budget.cjs').validLimits(settings.analysisLimits);
  if (!credentials?.list) fail('凭证检查服务不可用，未启动工作流。');
  const keys = await credentials.list();
  if (!Array.isArray(keys)) fail('凭证检查结果无效，未启动工作流。');
  for (const [role, [task, capability]] of Object.entries(ROLES)) {
    const model = models.find(row => row.id === settings[role]);
    if (!model || model.status === 'demo' || !model.baseUrl?.trim() || !model.modelId?.trim() || !supportsModelTask(model, task) || role === 'imageModelId' && !supportsModelTask(model, 'generate')) fail('工作流成员配置不完整（' + role + '），请在项目成员中调整。');
    // Build a connection request locally for transport configuration validation only.
    // No request is sent; the returned headers and secrets never leave this scope.
    if (keys) {
      const token = keys.find(row => row.id === model.id && String(row.baseUrl).replace(/\/$/, '') === model.baseUrl.replace(/\/$/, ''))?.key;
      try { buildModelRequest({ config: model, token, action: 'models' }); }
      catch { fail('成员“' + (model.name || model.id) + '”的接口或凭证配置无效，请在模型设置中检查。'); }
    }
    for (const cap of role === 'imageModelId' ? ['image', 'edit'] : [capability]) {
      const status = modelCapabilityStatus(model, cap);
      if (status === 'failed') fail('成员“' + (model.name || model.id) + '”的 ' + cap + ' 能力此前验证失败，请修复配置后重新验证。');
      if (status === 'unverified') warnings.push({ code: 'CAPABILITY_UNVERIFIED', role, capability: cap, message: '能力尚未实测；本地配置检查不代表供应商能力通过。' });
    }
    checks.push({ role, status: 'locally-configured' });
  }
  const folders = project.linkedFolders?.length ? project.linkedFolders : project.linkedFolder ? [project.linkedFolder] : [];
  for (const folder of folders) { if (!materials?.preflight) fail('资料目录检查服务不可用，请重新启动软件。'); await materials.preflight(folder.id, project.id); }
  await checkStorage(profile, folders.map(folder => folder.id));
  return { kind: 'startup-readiness', status: 'ready-with-deferred-checks', checks, warnings, providerCalls: 0, credentialCheck: 'local-format-only', budget: 'limits-valid-not-a-cost-estimate', deferred: ['provider-availability', 'output-size', 'ocr', 'source-export', 'actual-cost'], checkedAt: new Date().toISOString() };
}
module.exports = { workflowStartPreflight, checkStartupStorage };
