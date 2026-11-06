import { beforeEach, expect, it, vi } from 'vitest';
import { invocableSkills, insertSkill, parseSkillInvocations, resolveSkillPrompt, skillQueryAt, type InvocableSkill } from './skillInvocation';
import { studioCall } from './studioServices';
import { encodePart } from './inlineContent';
vi.mock('./studioServices', () => ({ studioCall: vi.fn() }));
const skill = (name: string, extra: Partial<InvocableSkill> = {}): InvocableSkill => ({ id: name, name, version: 'v1', enabled: true, status: 'ready', ...extra });
beforeEach(() => vi.mocked(studioCall).mockReset());
it('routes explicit Max text and chips to the coordinator without treating skill documents as a chat prompt', async () => {
  vi.mocked(studioCall).mockResolvedValue([skill('twin-stars-agent-max', { builtin: true })]);
  expect(await resolveSkillPrompt('$twin-stars-agent-max 开始')).toMatchObject({ coordinator: true, prompt: '开始', instructions: '' });
  expect(await resolveSkillPrompt(encodePart({ type: 'skill', id: 'twin-stars-agent-max', version: 'v1', label: 'Twin Stars Agent Max' }) + '开始')).toMatchObject({ coordinator: true, prompt: '开始' });
  expect(vi.mocked(studioCall).mock.calls.every(([action]) => action === 'skills.list')).toBe(true);
});
it('opens slash and dollar suggestions at word boundaries, not URLs or code', () => {
  expect(skillQueryAt('/文案', 3)?.query).toBe('文案');
  expect(skillQueryAt('请用 $writer', 10)?.prefix).toBe('$');
  expect(skillQueryAt('https://example.com/test', 24)).toBeNull();
  expect(skillQueryAt('`$writer', 8)).toBeNull();
  expect(skillQueryAt('```\n/writer', 11)).toBeNull();
});
it('inserts quoted names without losing following text', () => {
  expect(insertSkill('请用 $w 然后继续', { start: 3, end: 5, prefix: '$', query: 'w' }, 'brand writer')).toEqual({ text: '请用 $"brand writer"  然后继续', caret: 19 });
});
it('resolves both prefixes, combines explicit skills and leaves paths, prices and code untouched', () => {
  const result = parseSkillInvocations('请用 /writer $"品牌 文案" $writer 分析 $20 /tmp/a `$writer`', [skill('writer'), skill('品牌 文案')]);
  expect(result.skills.map(s => s.name)).toEqual(['writer', '品牌 文案']);
  expect(result.prompt).toContain('分析 $20 /tmp/a `$writer`');
  expect(parseSkillInvocations('```\n$writer', [skill('writer')]).skills).toEqual([]);
});
it('uses the newest available version and rejects explicitly disabled or broken skills', () => {
  expect(invocableSkills([skill('writer'), skill('writer', { version: 'v2', importedAt: '2026-11-05' })])).toHaveLength(1);
  expect(parseSkillInvocations('$writer 写文案', [skill('writer'), skill('writer', { version: 'v2', importedAt: '2026-11-05' })]).skills[0].version).toBe('v2');
  expect(() => parseSkillInvocations('$writer 写文案', [skill('writer', { enabled: false })])).toThrow('已停用');
  expect(() => parseSkillInvocations('/writer 写文案', [skill('writer', { status: 'missing' })])).toThrow('引用不完整');
});
it('loads the explicitly named skill instead of the project default and never changes the binding', async () => {
  vi.mocked(studioCall).mockImplementation(async (action) => action === 'skills.list' ? [skill('writer')] : { name: 'writer', status: 'ready', documents: [{ path: 'SKILL.md', content: 'Write concise copy.' }] });
  const binding = { id: 'default', version: 'v0' };
  const result = await resolveSkillPrompt('$writer 写文案', binding);
  expect(result.prompt).toBe('写文案'); expect(result.instructions).toContain('Write concise copy.');
  expect(studioCall).toHaveBeenLastCalledWith('skills.contentForRun', skill('writer'));
  expect(binding).toEqual({ id: 'default', version: 'v0' });
  vi.mocked(studioCall).mockClear();
  expect((await resolveSkillPrompt('下一条普通消息')).instructions).toBe('');
  expect(studioCall).not.toHaveBeenCalled();
});
it('supports a skill-only invocation and propagates runtime permission errors', async () => {
  vi.mocked(studioCall).mockImplementation(async (action) => action === 'skills.list' ? [skill('writer')] : { name: 'writer', status: 'ready', documents: [] });
  expect((await resolveSkillPrompt('/writer')).prompt).toContain('开始工作');
  vi.mocked(studioCall).mockResolvedValueOnce([skill('writer')]).mockRejectedValueOnce(new Error('技能版本不存在或已停用'));
  const failure = await resolveSkillPrompt('$writer 写文案').then(() => '', error => error.message);
  expect(failure).toContain('已停用');
});
