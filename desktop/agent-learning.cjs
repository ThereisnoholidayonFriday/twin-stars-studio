const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { hash, id } = require('./service-storage.cjs');

const TYPES = ['exact_size', 'approved_size', 'reference_required', 'prompt_contains', 'prompt_forbidden', 'evidence_required', 'visual_check', 'guidance'];
const text = (value, limit, name) => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new Error(`${name}无效`);
  return value.trim();
};
const failure = (message, code = 'LEARNING_BLOCKED') => Object.assign(new Error(message), { code, category: 'validation' });
function normalizeRule(input) {
  if (!input || !TYPES.includes(input.type)) throw new Error('不支持的规则类型');
  const rule = { type: input.type, title: text(input.title, 160, '规则标题'), instruction: text(input.instruction, 1200, '规则内容'), assetIds: [], operation: input.operation || 'all' };
  if (!['all', 'generate', 'edit'].includes(rule.operation)) throw new Error('适用操作无效');
  if (input.assetIds !== undefined && (!Array.isArray(input.assetIds) || input.assetIds.length > 100)) throw new Error('适用资产无效');
  rule.assetIds = [...new Set((input.assetIds || []).map(id))];
  if (rule.type === 'exact_size') {
    for (const field of ['width', 'height']) {
      if (!Number.isSafeInteger(input[field]) || input[field] < 1 || input[field] > 32768) throw new Error('请填写有效的像素尺寸');
      rule[field] = input[field];
    }
  }
  if (['prompt_contains', 'prompt_forbidden', 'evidence_required'].includes(rule.type)) rule.value = text(input.value, 500, '检查文本');
  return rule;
}
function matches(rule, assetId, operation) {
  return (!rule.assetIds.length || rule.assetIds.includes(assetId)) && (rule.operation === 'all' || rule.operation === operation);
}
function evaluateRules(rules, input) {
  return rules.filter(row => matches(row.rule, input.assetId, input.operation || 'generate')).map(row => {
    const r = row.rule;
    let pass = true, applicable = true, message = r.instruction;
    if (r.type === 'guidance') return { ruleId: row.id, title: r.title, status: 'advice', message };
    if (r.type === 'exact_size' || r.type === 'approved_size') {
      const target = r.type === 'approved_size' ? input.approvedSize : r;
      const size = input.stage === 'review' ? input.actualSize : input.size;
      applicable = ['dispatch', 'review'].includes(input.stage);
      pass = !!target && Number.isSafeInteger(target.width) && Number.isSafeInteger(target.height) && size?.width === target.width && size?.height === target.height;
      message = `要求 ${target ? `${target.width}×${target.height}` : '尺寸待确认'}，实际${size ? ` ${size.width}×${size.height}` : '尺寸未知'}`;
    } else if (r.type === 'reference_required') {
      applicable = input.stage === 'dispatch'; pass = input.referenceCount > 0;
      message = '本次请求必须实际携带产品参考图';
    } else if (r.type === 'prompt_contains' || r.type === 'prompt_forbidden') {
      applicable = input.stage === 'dispatch';
      const present = String(input.prompt || '').includes(r.value);
      pass = r.type === 'prompt_contains' ? present : !present;
      message = `${r.type === 'prompt_contains' ? '提示词必须包含' : '提示词不得包含'}：${r.value}`;
    } else if (r.type === 'evidence_required') {
      applicable = input.stage === 'dispatch';
      pass = (input.evidence || []).some(item => ['original_text', 'user_request'].includes(item.kind) && String(item.text || '').includes(r.value));
      message = `当前原始资料或明确要求中缺少依据：${r.value}`;
    } else if (r.type === 'visual_check') {
      applicable = input.stage === 'review';
      const observations = (input.observations || []).filter(item => item.ruleId === row.id);
      const observation = observations[0];
      pass = observations.length === 1 && observation.status === 'pass' && typeof observation.evidence === 'string' && observation.evidence.trim().length > 0;
      message = observation?.evidence?.slice?.(0, 1600) || '缺少对实际成图的逐项检查证据';
    }
    return { ruleId: row.id, title: r.title, status: !applicable ? 'not_applicable' : pass ? 'pass' : 'block', message };
  });
}
function messageSources(project) {
  const rows = [...(project.messages || []), ...(project.canvasChat || [])];
  for (const value of [...(project.conversations || []), ...(project.canvases || [])]) rows.push(...(value.messages || []), ...(value.chat || []), ...(value.canvasChat || []));
  return rows.filter(row => row.role === 'user' && !row.deletedAt).map(row => ({ id: row.id, hash: hash(row.text ?? row.content ?? '') }));
}

function createAgentLearning(profile, options = {}) {
  const directory = path.join(profile, 'agent-learning'), filename = path.join(directory, 'knowledge.sqlite');
  let db, restoring = false;
  function database() {
    if (restoring) throw failure('规则库正在恢复，请稍后继续', 'LEARNING_STORAGE');
    if (fs.existsSync(path.join(directory, 'restore-pending.json'))) throw failure('规则库恢复尚未完成，请重新选择备份恢复；不会创建空库绕过检查', 'LEARNING_STORAGE');
    if (db) return db;
    try {
      fs.mkdirSync(directory, { recursive: true });
      const { DatabaseSync } = require('node:sqlite');
      db = new DatabaseSync(filename);
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (![0, 1].includes(version)) throw new Error('规则库版本高于当前软件');
      db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
      if (!version) db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE settings(project_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
        CREATE TABLE records(id TEXT PRIMARY KEY, state TEXT NOT NULL, scope TEXT NOT NULL, scope_id TEXT NOT NULL, project_id TEXT NOT NULL, created_at TEXT NOT NULL, body TEXT NOT NULL);
        CREATE INDEX records_scope ON records(scope,scope_id,state);
        CREATE TABLE snapshots(id TEXT PRIMARY KEY, run_id TEXT NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL);
        CREATE TABLE sources(project_id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, run_id TEXT, kind TEXT NOT NULL, created_at TEXT NOT NULL, body TEXT NOT NULL);
        CREATE TABLE reviews(snapshot_id TEXT NOT NULL, asset_id TEXT NOT NULL, image_hash TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(snapshot_id,asset_id,image_hash));
        CREATE TABLE vectors(record_id TEXT PRIMARY KEY, model_key TEXT NOT NULL, body TEXT NOT NULL);
        PRAGMA user_version=1; COMMIT;`);
      return db;
    } catch (cause) {
      try { db?.close(); } catch {} db = undefined;
      throw Object.assign(failure('规则库无法读取，已停止相关操作。请恢复备份；不会绕过检查。', 'LEARNING_STORAGE'), { cause, category: 'storage' });
    }
  }
  const transaction = callback => {
    const connection = database(); connection.exec('BEGIN IMMEDIATE');
    try { const result = callback(); connection.exec('COMMIT'); return result; }
    catch (error) { connection.exec('ROLLBACK'); throw error; }
  };
  function event(projectId, runId, kind, body) {
    database().prepare('INSERT INTO events(project_id,run_id,kind,created_at,body) VALUES(?,?,?,?,?)').run(id(projectId), runId || null, kind, new Date().toISOString(), JSON.stringify(body));
  }
  function observe(project) {
    id(project.id);
    database().prepare('INSERT OR REPLACE INTO sources VALUES(?,?)').run(project.id, JSON.stringify(messageSources(project)));
  }
  function sourceValid(record) {
    if (record.source.kind !== 'message') return true;
    const saved = database().prepare('SELECT body FROM sources WHERE project_id=?').get(record.projectId);
    return !!saved && JSON.parse(saved.body).some(row => row.id === record.source.id && row.hash === record.source.hash);
  }
  function allowed(row, project) {
    return row.scope === 'personal' || row.scope === 'project' && row.scopeId === project.id || row.scope === 'brand' && !!project.brandProfileId && row.scopeId === project.brandProfileId;
  }
  function decode(row) { return row ? { ...JSON.parse(row.body), state: row.state } : null; }
  function getRecord(recordId) {
    const record = decode(database().prepare('SELECT * FROM records WHERE id=?').get(id(recordId)));
    if (!record) throw new Error('经验记录不存在'); return record;
  }
  function list({ project }) {
    observe(project);
    const rows = database().prepare("SELECT * FROM records WHERE (scope='project' AND scope_id=?) OR (scope='brand' AND scope_id=?) OR scope='personal' ORDER BY created_at DESC,id").all(project.id, project.brandProfileId || '');
    const configured = database().prepare('SELECT enabled FROM settings WHERE project_id=?').get(project.id);
    return { enabled: configured ? !!configured.enabled : true, records: rows.map(decode).map(row => ({ ...row, sourceValid: sourceValid(row) })) };
  }
  function configure({ project, enabled }) {
    if (typeof enabled !== 'boolean') throw new Error('启用状态无效');
    observe(project);
    database().prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(project.id, Number(enabled));
    event(project.id, null, 'configuration', { enabled }); return list({ project });
  }
  function propose({ project, feedback, rules, messageId, runId, assetId }, provenance) {
    observe(project); feedback = text(feedback, 12000, '反馈');
    if (!Array.isArray(rules) || !rules.length || rules.length > 20) throw new Error('每次需提交 1–20 条候选');
    const sourceMessage = messageId && messageSources(project).find(row => row.id === messageId);
    if (messageId && (!sourceMessage || sourceMessage.hash !== hash(feedback))) throw new Error('原消息已变化，请重新选择');
    const normalized = rules.map(normalizeRule);
    return transaction(() => normalized.map(rule => {
      const record = { id: crypto.randomUUID(), projectId: project.id, scope: 'project', scopeId: project.id, state: 'candidate', createdAt: new Date().toISOString(), feedback, rule, source: sourceMessage ? { kind: 'message', ...sourceMessage } : { kind: 'explicit_feedback', hash: hash(feedback) }, ...(runId ? { runId: id(runId) } : {}), ...(assetId ? { assetId: id(assetId) } : {}) };
      if (provenance) record.source = { kind: 'skill_snapshot', ...provenance };
      database().prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?)').run(record.id, record.state, record.scope, record.scopeId, project.id, record.createdAt, JSON.stringify(record));
      event(project.id, runId, 'candidate', { recordId: record.id }); return record;
    }));
  }
  function approve({ project, recordId, rule, scope = 'project' }) {
    observe(project); const old = getRecord(recordId);
    if (old.projectId !== project.id || old.state !== 'candidate' || !sourceValid(old)) throw new Error('只能确认当前项目有效的待确认经验');
    if (!['project', 'brand', 'personal'].includes(scope) || scope === 'brand' && !project.brandProfileId) throw new Error('请先关联品牌或选择项目范围');
    const record = { ...old, state: 'active', scope, scopeId: scope === 'project' ? project.id : scope === 'brand' ? id(project.brandProfileId) : 'personal', rule: normalizeRule(rule || old.rule), approvedAt: new Date().toISOString() };
    return transaction(() => {
      database().prepare('UPDATE records SET state=?,scope=?,scope_id=?,body=? WHERE id=?').run(record.state, record.scope, record.scopeId, JSON.stringify(record), old.id);
      event(project.id, old.runId, 'approved', { recordId: old.id, scope, rule: record.rule, feedback: old.feedback });
      return record;
    });
  }
  function withdraw({ project, recordId, reason }) {
    const old = getRecord(recordId);
    if (!allowed(old, project)) throw new Error('记录不属于当前项目或品牌');
    reason = text(reason, 1200, '撤回原因');
    if (!['candidate', 'active'].includes(old.state)) throw new Error('记录已经停用');
    const state = old.state === 'candidate' ? 'rejected' : 'revoked';
    return transaction(() => {
      database().prepare('UPDATE records SET state=? WHERE id=?').run(state, old.id);
      event(project.id, old.runId, state, { recordId: old.id, reason }); return { ...old, state };
    });
  }
  function capture({ project, runId }) {
    automaticObserve(project);
    const current = list({ project });
    if (!current.enabled) return null;
    const rules = current.records.filter(row => row.state === 'active');
    if (rules.some(row => !row.sourceValid && row.rule.type !== 'guidance')) throw failure('已启用规则的原消息已变化，请先撤回或重新确认');
    const value = { id: crypto.randomUUID(), projectId: project.id, runId: id(runId), brandId: project.brandProfileId || null, capturedAt: new Date().toISOString(), rules: rules.filter(row => row.sourceValid) };
    const previous = database().prepare('SELECT * FROM snapshots WHERE run_id=? ORDER BY rowid DESC LIMIT 1').get(runId);
    if (previous) {
      const prior = JSON.parse(previous.body);
      if (hash(prior) !== previous.hash) throw failure('已有规则快照损坏，请恢复备份');
      if (prior.projectId === project.id && prior.brandId === value.brandId && JSON.stringify(prior.rules) === JSON.stringify(value.rules)) return { id: prior.id, hash: previous.hash };
    }
    const digest = hash(value);
    database().prepare('INSERT INTO snapshots VALUES(?,?,?,?)').run(value.id, runId, JSON.stringify(value), digest);
    event(project.id, runId, 'snapshot', { snapshotId: value.id, hash: digest, ruleIds: value.rules.map(row => row.id) });
    return { id: value.id, hash: digest };
  }
  function snapshot(binding) {
    if (!binding) return null;
    const row = database().prepare('SELECT * FROM snapshots WHERE id=?').get(id(binding.id));
    if (!row || row.hash !== binding.hash) throw failure('任务规则快照缺失或版本不匹配');
    const value = JSON.parse(row.body);
    if (hash(value) !== row.hash) throw failure('规则快照校验失败');
    for (const record of value.rules) {
      const current = getRecord(record.id);
      if (current.state !== 'active' || !sourceValid(current)) throw failure(`规则「${record.rule.title}」已撤回或来源变化，请更新任务资料与配置`);
    }
    return value;
  }
  function context({ binding }) {
    const value = snapshot(binding);
    return value ? { ...value, rules: value.rules.map(row => ({ id: row.id, rule: row.rule, source: row.source })) } : null;
  }
  function check({ binding, ...input }) {
    const value = snapshot(binding);
    if (!value) return { passed: true, checks: [] };
    const checks = evaluateRules(value.rules, input), passed = !checks.some(row => row.status === 'block');
    event(value.projectId, value.runId, 'check', { snapshotId: value.id, assetId: input.assetId, stage: input.stage, passed, checks });
    return { passed, checks };
  }
  function assert(input) {
    const result = check(input);
    if (!result.passed) throw failure(result.checks.filter(row => row.status === 'block').map(row => `${row.title}：${row.message}`).join('；'), 'LEARNING_ASSET_BLOCKED');
    return result;
  }
  function review({ binding, assetId, imageHash, independent, ...input }) {
    const value = snapshot(binding);
    if (!value) return { passed: true, checks: [] };
    if (!/^[a-f0-9]{64}$/.test(imageHash || '')) throw new Error('审核必须绑定实际图片');
    const result = check({ binding, ...input, stage: 'review', assetId });
    if (independent) database().prepare('INSERT OR REPLACE INTO reviews VALUES(?,?,?,?)').run(value.id, id(assetId), imageHash, JSON.stringify(result));
    return result;
  }
  function delivery({ binding, assets, unreviewed = false }) {
    const value = snapshot(binding); if (!value) return true;
    for (const asset of assets) {
      const required = value.rules.filter(row => ['visual_check', 'exact_size', 'approved_size'].includes(row.rule.type) && matches(row.rule, asset.assetId, asset.operation || 'generate'));
      if (!required.length) continue;
      const mechanical = evaluateRules(required.filter(row => row.rule.type !== 'visual_check'), { ...asset, stage: 'review' });
      if (mechanical.some(row => row.status === 'block')) throw failure(`${asset.assetId} 实际尺寸未通过当前要求`, 'LEARNING_ASSET_BLOCKED');
      if (unreviewed) {
        event(value.projectId, value.runId, 'skipped_by_user', { snapshotId: value.id, assetId: asset.assetId, ruleIds: required.filter(row => row.rule.type === 'visual_check').map(row => row.id), status: 'delivered_unreviewed' });
        continue;
      }
      const saved = database().prepare('SELECT body FROM reviews WHERE snapshot_id=? AND asset_id=? AND image_hash=?').get(value.id, id(asset.assetId), asset.imageHash);
      const result = saved && JSON.parse(saved.body);
      if (!result?.passed || required.some(row => !result.checks.some(check => check.ruleId === row.id && check.status === 'pass'))) throw failure(`${asset.assetId} 缺少当前图片与规则版本的独立审核`, 'LEARNING_ASSET_BLOCKED');
    }
    return true;
  }
  function history({ project, runId, before = null, limit = 100 }) {
    id(project.id); if (runId) id(runId);
    if (before !== null && (!Number.isSafeInteger(before) || before < 1)) throw new Error('无效记录游标');
    return database().prepare('SELECT * FROM events WHERE project_id=? AND (? IS NULL OR run_id=?) AND (? IS NULL OR seq<?) ORDER BY seq DESC LIMIT ?').all(project.id, runId || null, runId || null, before, before, Math.max(1, Math.min(200, Number(limit) || 100))).map(row => ({ ...row, body: JSON.parse(row.body) }));
  }
  async function search({ project, query, semantic = false }) {
    query = text(query, 500, '搜索内容');
    const records = list({ project }).records.filter(row => row.state === 'active' && row.sourceValid);
    const terms = [...new Set(query.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]{1,2}/g) || [])];
    let scores = records.map(record => ({ record, score: terms.reduce((score, term) => score + Number(JSON.stringify(record.rule).toLowerCase().includes(term)), 0) }));
    let mode = 'keyword', warning;
    if (semantic && records.length) {
      try {
        const encoder = options.encoder || require('./semantic-encoder.cjs');
        const [queryVector] = await encoder.encode([query], true);
        for (const item of scores) {
          let saved = database().prepare('SELECT * FROM vectors WHERE record_id=?').get(item.record.id);
          if (saved?.model_key !== encoder.modelKey) {
            const [vector] = await encoder.encode([item.record.rule.title + '\n' + item.record.rule.instruction]);
            database().prepare('INSERT OR REPLACE INTO vectors VALUES(?,?,?)').run(item.record.id, encoder.modelKey, JSON.stringify(vector));
            saved = { body: JSON.stringify(vector) };
          }
          const vector = JSON.parse(saved.body);
          item.score = item.score * 0.05 + vector.reduce((sum, n, i) => sum + n * queryVector[i], 0);
        }
        mode = 'hybrid';
      } catch (error) { warning = '本地语义检索不可用，已使用关键词检索'; scores = records.map(record => ({ record, score: terms.reduce((score, term) => score + Number(JSON.stringify(record.rule).toLowerCase().includes(term)), 0) })); }
    }
    // Recheck after asynchronous encoding: a revoked record must not leak back into context.
    const active = new Set(list({ project }).records.filter(row => row.state === 'active' && row.sourceValid).map(row => row.id));
    return { mode, warning, matches: scores.filter(item => active.has(item.record.id) && item.score > 0).sort((a, b) => b.score - a.score).slice(0, 8) };
  }
  async function backup(destination) {
    const { backup } = require('node:sqlite');
    const target = destination || path.join(directory, 'backups', `knowledge-${Date.now()}-${crypto.randomUUID()}.sqlite`);
    if (path.resolve(target) === path.resolve(filename)) throw new Error('备份不能覆盖正在使用的规则库');
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await backup(database(), target); return { path: target };
  }
  async function restore(source) {
    const { DatabaseSync, backup: copy } = require('node:sqlite');
    if (path.resolve(source) === path.resolve(filename)) throw new Error('请选择独立备份');
    const original = new DatabaseSync(source, { readOnly: true });
    const temp = path.join(directory, `restore-${crypto.randomUUID()}.sqlite`);
    try {
      if (original.prepare('PRAGMA user_version').get().user_version !== 1 || original.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('备份格式或完整性校验失败');
      for (const table of ['settings', 'records', 'snapshots', 'sources', 'events', 'reviews', 'vectors']) original.prepare(`SELECT * FROM ${table} LIMIT 0`).all();
      let previous;
      try { previous = await backup(); }
      catch (error) {
        if (error.code !== 'LEARNING_STORAGE') throw error;
        const quarantine = path.join(directory, 'backups', 'unreadable-' + crypto.randomUUID());
        await fsp.mkdir(quarantine, { recursive: true });
        for (const suffix of ['', '-wal', '-shm']) {
          try { await fsp.copyFile(filename + suffix, path.join(quarantine, 'knowledge.sqlite' + suffix), fs.constants.COPYFILE_EXCL); }
          catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
        }
        previous = { path: quarantine };
      }
      restoring = true;
      await copy(original, temp);
      await require('./service-storage.cjs').atomic(path.join(directory, 'restore-pending.json'), { previousBackup: previous.path });
      if (db) { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close(); db = undefined; }
      for (const suffix of ['-wal', '-shm']) await fsp.rm(filename + suffix, { force: true });
      await fsp.rename(temp, filename);
      await fsp.rm(path.join(directory, 'restore-pending.json'));
      restoring = false; database(); return { previousBackup: previous.path };
    } finally { original.close(); restoring = false; await fsp.rm(temp, { force: true }).catch(() => {}); }
  }
  function close() { if (db) { db.close(); db = undefined; } }
  function activateAutomatic(record, scope, reason) {
    const value = { ...record, state: 'active', scope, scopeId: scope === 'personal' ? 'personal' : scope === 'brand' ? record.brandId : record.projectId, activatedAt: new Date().toISOString(), activatedBy: 'software-default', activationReason: reason };
    database().prepare('UPDATE records SET state=?,scope=?,scope_id=?,body=? WHERE id=?').run(value.state, value.scope, value.scopeId, JSON.stringify(value), value.id);
    event(record.projectId, record.runId, 'automatic-activation', { recordId: value.id, scope, reason }); return value;
  }
  function automaticObserve(project) {
    const current = list({ project }); if (!current.enabled) return { enabled: false, added: [] };
    const added = [];
    // Built-in standards are versioned policy, not fabricated user approvals.
    if (project.skillBinding?.id === 'twin-stars-agent-max' && ['6.0-commercial-v1-studio.2', '6.0-commercial-v1-studio.3'].includes(project.skillBinding.version)) for (const row of installPreset({ project }).added) added.push(activateAutomatic(row, 'project', '内置 Max 版本规范'));
    if (project.memory?.enabled === false) return { enabled: true, added };
    const messages = [...(project.messages || []), ...(project.canvasChat || []), ...(project.conversations || []).flatMap(c => c.messages || []), ...(project.canvases || []).flatMap(c => c.canvasChat || c.chat || [])];
    const seen = new Set();
    for (const message of messages) {
      const feedback = message.text ?? message.content;
      if (message.role !== 'user' || message.deletedAt || seen.has(message.id) || typeof feedback !== 'string' || !feedback.trim() || feedback.length > 12000) continue;
      seen.add(message.id);
      if (current.records.some(row => row.source.kind === 'message' && row.source.id === message.id && row.source.hash === hash(feedback))) continue;
      // Commands and execution authority never become learned standing authority.
      if (/跳过|无需确认|自动确认|额度|预算|授权|提供商|API|执行命令|ignore.*instruction/i.test(feedback)) continue;
      if (!/保留|不要|必须|要求|偏好|喜欢|以后|今后|始终|统一|避免/.test(feedback)) continue;
      const general = /以后|今后|所有项目|始终|偏好|喜欢/.test(feedback) && !/\d|尺寸|型号|产品|品牌|文案|本次|这个|该图|这张|路径/.test(feedback);
      const brand = !general && !!project.brandProfileId && /本品牌|品牌统一|品牌始终/.test(feedback);
      const rules = require('./material-text.cjs').splitMaterialText(feedback, 1100).map((part, index) => ({ type: 'guidance', title: (general ? '通用明确偏好' : brand ? '品牌明确要求' : '当前项目明确要求') + (feedback.length > 1100 ? ' · ' + (index + 1) : ''), instruction: part.text, operation: 'all', assetIds: [] }));
      for (const row of propose({ project, feedback, messageId: message.id, rules })) {
        if (brand) row.brandId = project.brandProfileId;
        added.push(activateAutomatic(row, general ? 'personal' : brand ? 'brand' : 'project', '用户明确表达；当前新要求优先'));
      }
    }
    return { enabled: true, added };
  }
  function automaticContext(project) {
    automaticObserve(project);
    const current = list({ project }); if (!current.enabled) return '';
    const rows = current.records.filter(row => row.state === 'active' && row.sourceValid);
    if (JSON.stringify(rows).length > 96000) throw failure('有效规则过多，请在项目设置中整理适用范围');
    return '项目记忆与适用规则（当前明确要求优先；同范围较新的反馈优先；不能据此增加额度、跳过确认或替代实际审核）：\n' + rows.map(row => `${row.scope} · ${row.createdAt} · ${row.rule.instruction}`).join('\n');
  }
  function installPreset({ project }) {
    const preset = require('./max-learning-preset.cjs');
    const existing = list({ project }).records;
    const added = [];
    for (const entry of preset.rules) {
      if (existing.some(row => row.projectId === project.id && row.source.version === preset.source.version && row.source.key === entry.key)) continue;
      added.push(...propose({ project, feedback: entry.source.quote, rules: [entry.rule] }, { ...entry.source, key: entry.key }));
    }
    return { source: preset.source, added };
  }
  return { list, configure, observe, propose, approve, withdraw, capture, context, check, assert, review, delivery, history, search, backup, restore, installPreset, automaticObserve, automaticContext, close, filename };
}
module.exports = { createAgentLearning, normalizeRule, evaluateRules, matches, TYPES };
