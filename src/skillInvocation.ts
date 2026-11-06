import { compileInline } from './inlineContent';
import { studioCall } from './studioServices';

export type InvocableSkill = {
  id: string; version: string; name: string; description?: string;
  enabled: boolean; builtin?: boolean; status: string; importedAt?: string;
};
export type SkillQuery = { start: number; end: number; prefix: '/' | '$'; query: string };
export function skillQueryAt(text: string, caret: number): SkillQuery | null {
  const before = text.slice(0, caret);
  if ((before.match(/```/g)?.length || 0) % 2) return null;
  const line = before.slice(before.lastIndexOf('\n') + 1);
  if ((line.match(/`/g)?.length || 0) % 2) return null;
  const match = /(^|\s)([$/])([^\s/$`"]*)$/.exec(before);
  return match ? { start: match.index + match[1].length, end: caret, prefix: match[2] as '/' | '$', query: match[3] } : null;
}
export function invocableSkills(skills: InvocableSkill[]) {
  const seen = new Set<string>();
  return [...skills].sort((a, b) => (b.importedAt || '').localeCompare(a.importedAt || '')).filter(skill => {
    const key = skill.id;
    if (!skill.enabled || skill.status === 'missing' || seen.has(key)) return false;
    seen.add(key); return true;
  });
}
export function insertSkill(text: string, query: SkillQuery, name: string) {
  const token = /[\s"`\\]/.test(name) ? JSON.stringify(name) : name;
  const insertion = query.prefix + token + ' ';
  return { text: text.slice(0, query.start) + insertion + text.slice(query.end), caret: query.start + insertion.length };
}
export function parseSkillInvocations(text: string, skills: InvocableSkill[]) {
  const chosen: InvocableSkill[] = [];
  const available = invocableSkills(skills);
  const prompt = text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*(?:`|$))/g).map((part, index) => index % 2 ? part : part.replace(/(^|\s)([$/])("(?:[^"\\]|\\.)*"|[^\s`]+)/g, (whole, space: string, _prefix: string, token: string) => {
    let name = token;
    if (token.startsWith('"')) { try { name = JSON.parse(token); } catch { return whole; } }
    const matches = available.filter(s => s.name.toLowerCase() === name.toLowerCase());
    if (matches.length > 1) throw new Error(`有多个同名 Skill「${name}」，请从候选列表选择具体版本。`);
    const skill = matches[0];
    if (!skill) {
      const installed = skills.find(s => !s.builtin && s.name.toLowerCase() === name.toLowerCase());
      if (installed) throw new Error(`「${installed.name}」${installed.enabled ? '引用不完整，请先在 Skill 管理中修复' : '已停用，请先在 Skill 管理中启用'}。`);
      return whole;
    }
    if (!chosen.some(s => s.id === skill.id && s.version === skill.version)) chosen.push(skill);
    return space;
  })).join('').trim();
  return { prompt, skills: chosen };
}
export async function resolveSkillPrompt(text: string, fallback?: { id: string; version: string }) {
  const compiled = compileInline(text);
  const list = compiled.skills.length || /(^|\s)[$/]/.test(text) ? await studioCall<InvocableSkill[]>('skills.list') : [];
  const parsed = parseSkillInvocations(compiled.text, list);
  for (const part of compiled.skills) {
    if (part.type !== 'skill') continue;
    const installed = list.find(s => s.id === part.id && s.version === part.version && s.enabled);
    if (!installed) throw new Error(`Skill「${part.label}」已删除或停用，请重新选择。`);
    if (installed.builtin || ['twin-stars','twin-stars-agent-max'].includes(installed.name.toLowerCase())) throw new Error('完整流程请从项目总管启动；自由对话请先点击「升级为方案决策」。');
    if (!parsed.skills.some(s => s.id === installed.id && s.version === installed.version)) parsed.skills.push(installed);
  }
  if (parsed.skills.some(s => s.builtin || ['twin-stars','twin-stars-agent-max'].includes(s.name.toLowerCase()))) throw new Error('请在项目总管中启动完整流程；自由对话请先升级为方案决策。');
  const bindings = parsed.skills.length ? parsed.skills : fallback && fallback.id !== 'twin-stars-agent-max' ? [fallback] : [];
  let partial = false;
  const sections: string[] = [];
  for (const binding of bindings) {
    const skill = await studioCall<{ name: string; status: string; missing: string[]; documents: { path: string; content: string }[] }>('skills.contentForRun', binding);
    if (skill.status === 'missing') throw new Error(`技能「${skill.name}」引用缺失：${skill.missing.join('、')}`);
    partial ||= skill.status === 'partial';
    sections.push(`技能：${skill.name}\n` + skill.documents.map(d => `[${d.path}]\n${d.content}`).join('\n'));
  }
  return {
    bindings: parsed.skills.map(({ id, version }) => ({ id, version })),
    prompt: parsed.prompt || (bindings.length ? '请按所选 Skill 开始工作；如需更多资料，请先向我说明。' : compiled.text),
    instructions: sections.length ? '\n用户本次明确选择的 Skill（当前用户要求优先；保持应用的工具、确认与返回格式要求；附带脚本及未注册工具不可执行）：\n' + sections.join('\n\n') : '',
    partial,
  };
}
