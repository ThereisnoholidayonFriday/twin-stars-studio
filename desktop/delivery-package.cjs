const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomic, id, within } = require('./service-storage.cjs');
const { boundedMap } = require('./bounded-work.cjs');

async function digest(file) {
  const hasher = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hasher.update(chunk);
  return hasher.digest('hex');
}
async function verifiedPath(root, binding, knownRoot) {
  if (!binding?.path || !/^[a-f0-9]{64}$/.test(binding.sha256)) throw new Error('交付记录缺少有效的文件指纹');
  const file = within(root, binding.path), realRoot = knownRoot || await fs.realpath(root), realFile = await fs.realpath(file);
  within(realRoot, realFile);
  if (!(await fs.stat(realFile)).isFile() || await digest(realFile) !== binding.sha256) throw new Error('交付文件已改变或损坏：' + path.basename(file));
  return realFile;
}
function createDeliveryPackage(controller, guard = async () => {}) {
  async function manifest(runId) {
    const { state } = await controller.snapshot(runId);
    const candidates = [];
    for (const binding of [state.delivery, state.unreviewed_delivery, state.partial_delivery].filter(Boolean)) {
      const file = await verifiedPath(controller.root(runId), binding);
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      const revision = Math.max(0, ...[binding.path, ...(data.assets || []).map(a => a.path)].map(name => Number(name.replaceAll('\\', '/').match(/(?:^|\/)(?:(?:partial|delivered_unreviewed)-)?r(\d+)(?:\/|$)/)?.[1] || 0)));
      candidates.push({ binding, data, revision });
    }
    if (!candidates.length) return null;
    // Revisions may retain historical complete packages. A later partial export
    // must be usable without confusing it with that old complete delivery.
    candidates.sort((a, b) => b.revision - a.revision || String(b.data.created_at || '').localeCompare(String(a.data.created_at || '')));
    const { binding, data } = candidates[0];
    const approval = state.approvals.production;
    const issues = [];
    if (!['complete', 'partial', 'delivered_unreviewed'].includes(data.status) || !data.assets?.length) issues.push('交付清单无效');
    if (!approval?.valid || approval.scope_hash !== data.approval?.scope_hash) issues.push('制作范围已修订');
    if (data.status === 'complete' && state.state !== 'complete') issues.push('项目正在修订，原完整交付已过期');
    for (const asset of data.assets || []) {
      const attempt = state.attempts.find(a => a.attempt_id === state.selected_candidates[asset.asset_id]);
      const review = state.reviews[asset.asset_id];
      if (!approval?.asset_ids.includes(asset.asset_id) || attempt?.image?.sha256 !== asset.sha256) issues.push(asset.asset_id + ' 的当前版本已改变');
      if (data.status !== 'delivered_unreviewed' && (!review?.passed || review.stale || review.attempt_id !== attempt?.attempt_id || review.image?.sha256 !== asset.sha256 || review.reviewer_id === attempt?.producer_id)) issues.push(asset.asset_id + ' 需要重新审核');
    }
    return { binding, data, issues };
  }
  async function summary(runId) {
    try {
      const value = await manifest(runId);
      if (!value) return null;
      const { binding, data, issues } = value;
      const support = (data.support_files || []).map(row => path.basename(row.path));
      const contents = ['成图', ...[['完整提示词', name => name.endsWith('.prompt.txt')], ['产品身份图', name => name.includes('.product-reference.')], ['质量记录', name => name.endsWith('.review.json')], ['套图总览', name => name === 'overview.html'], ['风格规范', name => name === 'style-guide.md'], ['版本记录', name => name === 'version-record.json']].filter(([, matches]) => support.some(matches)).map(([label]) => label)];
      return { version: binding.sha256, status: data.status, createdAt: data.created_at, assetIds: data.assets.map(a => a.asset_id), unfinished: data.unfinished_assets || [], contents, fileCount: data.assets.length + support.length + 1, stale: issues.length > 0, issues };
    } catch (error) { return { stale: true, issues: [error.message] }; }
  }
  async function inspect(runId, expectedVersion) {
    const value = await manifest(runId);
    if (!value) throw new Error('尚未生成交付包，请先完成审核或导出当前合格图片');
    if (expectedVersion && expectedVersion !== value.binding.sha256) throw new Error('交付版本已更新，请查看最新清单');
    if (value.issues.length) throw new Error(value.issues.join('；'));
    await guard(runId, value.data);
    const root = controller.root(runId), names = new Set(['delivery-manifest.json']);
    const bindings = [...value.data.assets, ...(value.data.support_files || [])];
    for (const binding of bindings) {
      const name = path.basename(binding.path);
      if (names.has(name.toLowerCase())) throw new Error('交付文件名冲突：' + name);
      names.add(name.toLowerCase());
    }
    const realRoot = await fs.realpath(root), outputsRoot = await fs.realpath(path.join(root, 'outputs'));
    const files = await boundedMap(bindings, 4, async binding => {
      const file = await verifiedPath(root, binding, realRoot);
      within(outputsRoot, file);
      return { name: path.basename(binding.path), sha256: binding.sha256, file };
    });
    return { ...value, files, directory: path.dirname(files[0].file) };
  }
  async function exportTo(runId, directory, expectedVersion) {
    id(runId);
    const value = await inspect(runId, expectedVersion);
    const parent = await fs.realpath(directory);
    if (!(await fs.stat(parent)).isDirectory()) throw new Error('请选择保存文件夹');
    // Never overwrite an existing delivery or unrelated user file.
    const staging = await fs.mkdtemp(path.join(parent, '.twin-stars-incomplete-'));
    try {
      await boundedMap(value.files, 3, async file => {
        const target = path.join(staging, file.name);
        await fs.copyFile(file.file, target, require('node:fs').constants.COPYFILE_EXCL);
        if (await digest(target) !== file.sha256) throw new Error('交付文件在复制时发生改变：' + file.name);
      });
      // Reject a concurrent revision while the native folder picker/copy was open.
      const latest = await manifest(runId);
      if (!latest || latest.binding.sha256 !== value.binding.sha256 || latest.issues.length) throw new Error('复制期间项目已修订，请重新导出当前版本');
      await guard(runId, latest.data);
      await atomic(path.join(staging, 'delivery-manifest.json'), {
        schema_version: 'studio-delivery-1', run_id: runId, project_id: value.data.project_id,
        status: value.data.status, created_at: value.data.created_at, exported_at: new Date().toISOString(),
        source_manifest_sha256: value.binding.sha256,
        assets: value.data.assets.map(a => ({ asset_id: a.asset_id, path: path.basename(a.path), sha256: a.sha256 })),
        unfinished_assets: value.data.unfinished_assets || [],
        set_qa_status: value.data.status === 'complete' ? 'passed' : value.data.set_qa_status,
        files: value.files.map(({ name, sha256 }) => ({ path: name, sha256 })),
      });
      const destination = path.join(parent, 'Twin-Stars-' + runId + '-' + crypto.randomUUID().slice(0, 8));
      await fs.rename(staging, destination);
      return { directory: destination, status: value.data.status, assetCount: value.data.assets.length, version: value.binding.sha256 };
    } catch (error) {
      // Keep failed copies visibly incomplete for diagnosis; never present them as delivered.
      throw new Error('导出未完成：' + error.message + '。未完成副本保留在 ' + staging);
    }
  }
  async function image(runId, assetId, expectedVersion) {
    if (!expectedVersion) throw new Error('下载需要当前交付版本');
    const value = await inspect(runId, expectedVersion);
    const asset = value.data.assets.find(a => a.asset_id === assetId);
    if (!asset) throw new Error('图片不在当前交付范围');
    const file = value.files.find(row => row.name === path.basename(asset.path)).file;
    const bytes = await fs.readFile(file);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw new Error('读取期间图片已改变');
    // Recheck the current scope, rules and bytes being returned. Other support
    // files were already verified by inspect; none are included in this reply.
    const latest = await manifest(runId);
    if (!latest || latest.binding.sha256 !== value.binding.sha256 || latest.issues.length) throw new Error('读取期间交付版本已更新，请重新下载');
    await guard(runId, latest.data);
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[path.extname(file).toLowerCase()];
    if (!mime) throw new Error('当前交付图片格式不支持单张下载，请导出完整交付包');
    return { name: path.basename(file), source: `data:${mime};base64,${bytes.toString('base64')}` };
  }
  return { summary, inspect, exportTo, image };
}
module.exports = { createDeliveryPackage };
