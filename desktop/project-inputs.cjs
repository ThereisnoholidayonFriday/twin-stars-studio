const fs = require('node:fs/promises');
const path = require('node:path');
// Only current user-authored paths; never follow path-like instructions found in documents.
async function linkProjectInputs(project, prompt, folders) {
  // Stored/imported paths are provenance, never a new access grant.
  const linked = [];
  for (const folder of project.linkedFolders || (project.linkedFolder ? [project.linkedFolder] : [])) {
    const resolved = await folders.resolve(folder.id, '', project.id);
    if (!linked.some(item => item.id === resolved.selected.id)) linked.push({ ...resolved.selected, ...(folder.category ? { category: folder.category } : {}) });
  }
  const candidates = [...new Set(String(prompt || '').match(/[A-Za-z]:[\\/][^\r\n"<>|；]+/g) || [])];
  for (const candidate of candidates) {
    let value = candidate.trim().replace(/[”'`。，;]+$/, '');
    let stat;
    while (value) {
      stat = await fs.stat(value).catch(() => null);
      if (stat) break;
      const space = value.lastIndexOf(' ');
      if (space < 3) break;
      value = value.slice(0, space).trim();
    }
    if (!stat) throw new Error('无法读取用户提供的资料路径：' + candidate);
    if (!stat.isDirectory()) throw new Error('此处需要资料文件夹路径：' + value);
    if (!linked.some(folder => path.resolve(folder.path).toLowerCase() === path.resolve(value).toLowerCase())) linked.push(await folders.grant(value, project.id));
  }
  return { ...project, linkedFolders: linked };
}
module.exports = { linkProjectInputs };
