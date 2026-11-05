const fs = require('node:fs/promises');
const path = require('node:path');
const { atomic, read, hash, id, within } = require('./service-storage.cjs');
const resources = require('./resource-path.cjs');
const pending = new Map();
// One immutable program+Python snapshot per release. Updates never rewrite a running contract.
async function ensureSkillRuntime(profile, version) {
  id(version);
  const root = path.join(profile, 'skill-runtimes', version);
  if (pending.has(root)) return pending.get(root);
  const task = (async () => {
    const installed = await read(path.join(root, 'manifest.json'));
    const source = resources(), manifest = await read(path.join(source, 'skills-manifest.json'));
    if (installed?.version === version) {
      if (manifest?.version === version && hash(installed.files) !== hash(manifest.files)) throw new Error('同一技能版本的程序内容已变化，请发布新版本而不是覆盖已有合同');
      return root;
    }
    if (manifest?.version !== version) throw new Error('项目固定的技能运行版本不可用：' + version);
    await fs.mkdir(root, { recursive: true });
    for (const [relative, expected] of Object.entries(manifest.files)) {
      const bytes = await fs.readFile(within(source, relative));
      if (hash(bytes) !== expected) throw new Error('内置技能完整性检查失败：' + relative);
      const output = within(root, relative); await fs.mkdir(path.dirname(output), { recursive: true }); await fs.writeFile(output, bytes);
    }
    await fs.cp(path.join(source, 'runtime', 'python'), path.join(root, 'python'), { recursive: true, force: true });
    await atomic(path.join(root, 'manifest.json'), manifest);
    return root;
  })().finally(() => pending.delete(root));
  pending.set(root, task); return task;
}
module.exports = { ensureSkillRuntime };
