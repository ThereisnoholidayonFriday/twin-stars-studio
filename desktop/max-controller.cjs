const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { hash, id, within, atomic, atomicBytes, read } = require('./service-storage.cjs');
const resources = require('./resource-path.cjs');
const { ensureSkillRuntime } = require('./skill-runtime.cjs');
const { BUILTIN_VERSION } = require('./skill-registry.cjs');
const run = promisify(execFile);
const COMMANDS = new Set(['init', 'status', 'validate', 'bind-bundle', 'prepare-plan', 'approve-plan', 'approve-production', 'reserve-attempt', 'record-attempt', 'review-packet', 'review-packets', 'record-review', 'record-final-review', 'revise', 'finalize', 'export-partial', 'export-unreviewed', 'extend-budget', 'export-controls', 'approve-source-export', 'reserve-source-operation', 'record-source-operation', 'record-source-delivery']);
function createMaxController(profile) {
  // Python resolves Windows short names; compare the same canonical root in JS.
  require('node:fs').mkdirSync(profile, { recursive: true });
  profile = require('node:fs').realpathSync.native(profile);
  const queues = new Map();
  const root = runId => path.join(profile, 'skill-runs', id(runId));
  const journal = require('./control-journal.cjs').createControlJournal(root);
  async function runtime(runId) {
    const pin = await read(path.join(root(runId), 'studio-runtime.json'));
    if (!pin) throw new Error('项目缺少固定运行版本，不能静默迁移');
    return ensureSkillRuntime(profile, pin.version);
  }
  const skillRoot = async runId => path.join(await runtime(runId), 'skills');
  async function execute(script, args, cwd) {
    const pin = await read(path.join(cwd, 'studio-runtime.json'));
    const python = pin ? path.join(await ensureSkillRuntime(profile, pin.version), 'python', 'python.exe') : path.join(resources(), 'runtime', 'python', 'python.exe');
    try { const result = await run(python, ['-B', '-X', 'utf8', script, ...args], { cwd, windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' } }); return result.stdout; }
    catch (e) { throw new Error((e.stdout || e.stderr || e.message).slice(-12000)); }
  }
  async function command(runId, action, payload, params = {}) {
    if (!COMMANDS.has(action)) throw new Error('不支持的 Max 控制命令');
    const previous = queues.get(runId) || Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      const directory = root(runId); await fs.mkdir(directory, { recursive: true });
      const state = await read(path.join(directory, 'control', 'workflow_state.json'));
      const args = ['v6', action, '--project-root', directory];
      if (action === 'init') {
        if (state) return state;
        await ensureSkillRuntime(profile, params.version || BUILTIN_VERSION);
        await atomic(path.join(directory, 'studio-runtime.json'), { version: params.version || BUILTIN_VERSION });
        args.push('--project-id', id(params.projectId), '--brand-id', id(params.brandId || 'studio-brand'));
      } else if (!['status', 'validate', 'export-controls'].includes(action)) args.push('--expect-revision', String(state.state_revision));
      if (payload !== undefined) { const file = path.join(directory, 'inputs', hash(payload) + '.json'); await atomic(file, payload); args.push('--file', file); }
      for (const [field, flag] of Object.entries({ asset: '--asset', producerId: '--producer-id', attemptId: '--attempt-id' })) if (params[field]) args.push(flag, id(params[field]));
      const invoke = async () => {
        const script = path.join(await skillRoot(runId), 'twin-stars-agent-max', 'scripts', 'twin_stars.py');
        const stdout = await execute(path.join(resources(), 'adapters', 'max_control_v1.py'), [script, ...args], directory);
        return JSON.parse(stdout.trim());
      };
      if (['status', 'validate', 'export-controls'].includes(action)) return invoke();
      return journal.execute(runId, { operationId: params.operationId, action, payload, params: Object.fromEntries(['asset', 'producerId', 'attemptId', 'projectId', 'brandId', 'version'].filter(key => params[key] !== undefined).map(key => [key, params[key]])), revision: state?.state_revision ?? null }, invoke);
    });
    queues.set(runId, task); try { return await task; } finally { if (queues.get(runId) === task) queues.delete(runId); }
  }
  async function snapshot(runId) {
    const directory = root(runId), state = await read(path.join(directory, 'control', 'workflow_state.json'));
    if (!state) return null;
    const controls = {};
    for (const [role, binding] of Object.entries(state.artifacts)) {
      const file = within(directory, binding.path), bytes = await fs.readFile(file);
      if (hash(bytes) !== binding.sha256) throw new Error('控制文件已改变：' + role);
      controls[role] = JSON.parse(bytes.toString('utf8'));
    }
    // init writes an unbound policy template; explicit options are bound later.
    if (!controls.policy) controls.policy = await read(path.join(directory, 'control', 'project_policy.json'));
    return { state, controls };
  }
  async function write(runId, relative, value) {
    const file = within(root(runId), relative); await fs.mkdir(path.dirname(file), { recursive: true });
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    await atomicBytes(file, bytes); return { path: relative, sha256: hash(bytes) };
  }
  async function compile(runId) {
    const { state } = await snapshot(runId), directory = root(runId);
    const exported = await command(runId, 'export-controls');
    const flags = { plan: 'plan', prompt_source: 'prompt-source', revision_ledger: 'revision-ledger', prompt_package: 'package-draft', policy: 'project-policy', product_master: 'product-master', requirements: 'requirements-matrix', copy_master: 'copy-master', research: 'research', aesthetics: 'aesthetics', directions: 'directions', typography: 'typography', cast_presence: 'cast-presence', scene_truth: 'scene-truth', physical_logic: 'physical-logic' };
    const args = [];
    for (const [role, flag] of Object.entries(flags)) if (state.artifacts[role]) args.push('--' + flag, ['prompt_source', 'revision_ledger', 'prompt_package', 'plan'].includes(role) ? within(directory, state.artifacts[role].path) : within(directory, path.relative(directory, path.join(exported.path, role + '.json'))));
    const output = path.join(directory, 'control', 'compiled-prompts.json');
    args.push('--output', output);
    const compiler = path.join(await skillRoot(runId), 'commerce-visual-strategy', 'scripts', 'compile_prompt_package.py');
    const adapter = path.join(resources(), 'adapters', 'compile_prompt_v1.py');
    await execute(adapter, [compiler, ...args], directory);
    const audit = { version: 'studio-prompt-origin-adapter-1', pinnedCompilerSha256: hash(await fs.readFile(compiler)), adapterSha256: hash(await fs.readFile(adapter)), controlAdapterSha256: hash(await fs.readFile(path.join(resources(), 'adapters', 'max_control_v1.py'))), outputSha256: hash(await fs.readFile(output)) };
    await write(runId, 'control/studio-prompt-adapter-' + hash(audit) + '.json', audit);
    await write(runId, 'control/studio-prompt-adapter.json', audit);
    return read(output);
  }
  async function effective(runId) {
    const snapshotValue = await snapshot(runId);
    if (!snapshotValue.state.approvals.plan?.valid) return snapshotValue;
    const result = await command(runId, 'export-controls');
    for (const role of Object.keys(snapshotValue.controls)) snapshotValue.controls[role] = await read(within(root(runId), path.relative(root(runId), path.join(result.path, role + '.json'))));
    return snapshotValue;
  }
  async function planProposals(runId, scopeHash) {
    const script = path.join(await skillRoot(runId), 'twin-stars-agent-max', 'scripts', 'twin_stars.py');
    const result = JSON.parse(await execute(path.join(resources(), 'adapters', 'max_control_v1.py'), [script, 'studio-plan-proposals', '--project-root', root(runId)], root(runId)));
    if (!scopeHash || result.scope_hash !== scopeHash || !Array.isArray(result.requirement_ids)) throw new Error('方案范围已更新，不能复用待确认需求清单');
    return result.requirement_ids;
  }
  async function convertImage(runId, source, target, format, size = []) {
    within(root(runId), source); within(root(runId), target);
    await execute(path.join(await runtime(runId), 'adapters', 'image_convert.py'), [root(runId), source, target, format, ...size.map(String)], root(runId));
    return { path: target, sha256: hash(await fs.readFile(within(root(runId), target))) };
  }
  return { root, skillRoot, command, snapshot, effective, planProposals, write, compile, execute, convertImage, read: (runId, relative) => read(within(root(runId), relative)) };
}
module.exports = { createMaxController };
