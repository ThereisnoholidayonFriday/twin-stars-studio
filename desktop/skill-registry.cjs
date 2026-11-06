const fs = require('node:fs/promises');
const path = require('node:path');
const { hash, id, within, atomic, read } = require('./service-storage.cjs');
const { archive } = require('./material-formats.cjs');
const resources = require('./resource-path.cjs');
const BUILTIN_VERSION = '6.0-commercial-v1-studio.2';
function createSkillRegistry(profile) {
  const base = path.join(profile, 'skills'), index = path.join(base, 'index.json');
  async function inspect(root, entry) {
    const text = await fs.readFile(within(root, entry), 'utf8');
    if (text.length > 500000) throw new Error('SKILL.md 过大');
    const name = /^name:\s*["']?([^\r\n"']+)/m.exec(text)?.[1]?.trim() || path.basename(path.dirname(entry));
    const description = /^description:\s*["']?([^\r\n]+)/m.exec(text)?.[1]?.replace(/["']$/, '') || '';
    const missing = [], scripts = [], documents = [], visited = new Set();
    async function follow(relative) {
      if (visited.has(relative)) return; visited.add(relative);
      let content;
      try { content = await fs.readFile(within(root, relative), 'utf8'); } catch { missing.push(relative); return; }
      documents.push({ path: relative, content });
      for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
        const target = match[1].split('#')[0]; if (!target || /^(?:https?:|mailto:)/i.test(target)) continue;
        const linked = path.normalize(path.join(path.dirname(relative), target));
        try { within(root, linked); } catch { missing.push(target); continue; }
        if (!await fs.stat(within(root, linked)).catch(() => null)) missing.push(linked);
        else if (/\.md$/i.test(linked)) await follow(linked);
        else if (/\.(py|ps1|js|sh|exe|bat)$/i.test(linked)) scripts.push(linked);
      }
      if (/\b(?:python|powershell|bash|node)\s+[^\n]*\.(?:py|ps1|js|sh)\b/i.test(content)) scripts.push(relative + ' 中的脚本命令');
    }
    await follow(entry);
    const allText = documents.map(d => d.content).join('\n');
    const toolMentions = [...new Set((allText.match(/(?:\$[a-z][\w-]+|\bmcp__[\w_]+|\b[A-Za-z][\w-]*\s+MCP\b|\b(?:exec_command|run_command|execute_command|powershell|bash|cmd\.exe)\b)/gi) || []))];
    return { name, description, documents, missing: [...new Set(missing)], scripts: [...new Set(scripts)], toolMentions, status: missing.length ? 'missing' : scripts.length || toolMentions.length ? 'partial' : 'ready' };
  }
  async function list(includeDeleted = false) {
    const imports = await read(index, []);
    return [{ id: 'twin-stars-agent-max', name: 'Twin Stars Agent Max', version: BUILTIN_VERSION, builtin: true, enabled: true, status: 'ready', description: '完整 V6 商业视觉程序；自动推进，保留必要确认、预算与独立终检。' }, ...imports.filter(item => includeDeleted || !item.deletedAt)];
  }
  async function importPackage(source) {
    const stat = await fs.lstat(source);
    if (stat.isSymbolicLink()) throw new Error('不支持链接形式的技能包');
    const entries = {};
    if (stat.isDirectory()) {
      let total = 0;
      async function walk(dir) {
        for (const item of await fs.readdir(dir, { withFileTypes: true })) {
          if (item.isSymbolicLink()) throw new Error('技能包不可包含符号链接');
          if (['.git', 'node_modules', '__pycache__'].includes(item.name)) continue;
          const full = path.join(dir, item.name);
          if (item.isDirectory()) await walk(full);
          else { const bytes = await fs.readFile(full); total += bytes.length; if (total > 64 * 1024 * 1024) throw new Error('技能包超过 64 MB'); entries[path.relative(source, full).replaceAll('\\', '/')] = bytes; }
        }
      }
      await walk(source);
    } else if (/\.md$/i.test(source)) {
      if (stat.size > 500000) throw new Error('SKILL.md 过大');
      entries['SKILL.md'] = await fs.readFile(source);
    } else { if (stat.size > 64 * 1024 * 1024) throw new Error('技能包超过 64 MB'); Object.assign(entries, archive(await fs.readFile(source))); }
    const candidates = Object.keys(entries).filter(name => /(^|\/)SKILL\.md$/i.test(name)).sort((a, b) => a.split('/').length - b.split('/').length);
    if (!candidates.length) throw new Error('技能包缺少 SKILL.md');
    if (candidates.length > 1 && candidates[0].split('/').length === candidates[1].split('/').length) throw new Error('技能包包含多个主入口，请选择一个主技能文件夹');
    const version = hash(Object.keys(entries).sort().map(name => [name, hash(Buffer.from(entries[name]))]));
    const destination = path.join(base, version);
    for (const [name, bytes] of Object.entries(entries)) { const target = within(destination, name); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, bytes); }
    const report = await inspect(destination, candidates[0]);
    report.scripts = [...new Set([...report.scripts, ...Object.keys(entries).filter(name => /\.(py|ps1|js|mjs|cjs|sh|exe|bat|cmd)$/i.test(name))])];
    if (report.status === 'ready' && report.scripts.length) report.status = 'partial';
    const item = { ...report, documents: undefined, id: 'import-' + hash(report.name).slice(0, 16), version, entry: candidates[0], builtin: false, enabled: true, importedAt: new Date().toISOString() };
    const current = await read(index, []);
    await atomic(index, [...current.filter(s => !(s.id === item.id && s.version === version)), item]); return item;
  }
  async function content(binding, allowDisabled = false) {
    if (binding.id === 'twin-stars-agent-max') {
      if (binding.version === BUILTIN_VERSION) return inspect(path.join(resources(), 'skills'), 'twin-stars-agent-max/SKILL.md');
      const pinned = path.join(profile, 'skill-runtimes', id(binding.version));
      if (!(await read(path.join(pinned, 'manifest.json')))?.version) throw new Error('项目固定的技能版本不可用');
      return inspect(path.join(pinned, 'skills'), 'twin-stars-agent-max/SKILL.md');
    }
    const item = (await list(allowDisabled)).find(s => s.id === binding.id && s.version === binding.version && (s.enabled || allowDisabled));
    if (!item) throw new Error('技能版本不存在或已停用');
    const inspected = await inspect(path.join(base, id(item.version)), item.entry);
    inspected.scripts = [...new Set([...(item.scripts || []), ...inspected.scripts])];
    if (inspected.status === 'ready' && inspected.scripts.length) inspected.status = 'partial';
    return inspected;
  }
  async function enable(binding, enabled) { const rows = await read(index, []); const item = rows.find(s => s.id === binding.id && s.version === binding.version); if (!item) throw new Error('技能不存在'); item.enabled = !!enabled; await atomic(index, rows); }
  async function checkVersions(binding) {
    const rows = (await list()).filter(s => s.id === binding.id);
    const latest = rows.find(s => s.builtin) || rows.sort((a, b) => (b.importedAt || '').localeCompare(a.importedAt || ''))[0];
    return { current: binding.version, latest: latest?.version || null, updateAvailable: !!latest && binding.version !== latest.version, scope: 'installed_packages_only' };
  }
  const categoryPath = path.join(base, 'categories.json');
  async function categories() { return read(categoryPath, []); }
  async function saveCategory(input) {
    const name = String(input.name || '').trim().slice(0, 60);
    if (!name) throw new Error('请输入分类名称');
    const rows = await categories();
    if (rows.some(c => c.name === name && c.id !== input.id)) throw new Error('分类名称已存在');
    const item = { id: input.id ? id(input.id) : 'category-' + require('node:crypto').randomUUID(), name };
    await atomic(categoryPath, [...rows.filter(c => c.id !== item.id), item]); return item;
  }
  async function removeCategory(input) {
    await atomic(categoryPath, (await categories()).filter(c => c.id !== input.id));
    await atomic(index, (await read(index, [])).map(s => s.categoryId === input.id ? { ...s, categoryId: undefined } : s));
  }
  async function categorize(input) {
    if (input.categoryId && !(await categories()).some(c => c.id === input.categoryId)) throw new Error('分类不存在');
    const rows = await read(index, []), item = rows.find(s => s.id === input.id && s.version === input.version && !s.deletedAt);
    if (!item) throw new Error('Skill 不存在'); item.categoryId = input.categoryId || undefined; await atomic(index, rows);
  }
  async function remove(input) {
    if (input.id === 'twin-stars-agent-max') throw new Error('内置流程不可删除');
    const rows = await read(index, []), item = rows.find(s => s.id === input.id && s.version === input.version);
    if (!item) throw new Error('Skill 不存在');
    // Keep immutable bytes for pinned projects and recovery; never touch the import source.
    item.deletedAt = new Date().toISOString(); item.enabled = false; await atomic(index, rows);
    return { removed: true, retainedForRecovery: true };
  }
  return { list, importPackage, content, enable, checkVersions, categories, saveCategory, removeCategory, categorize, remove };
}
module.exports = { createSkillRegistry, BUILTIN_VERSION };
