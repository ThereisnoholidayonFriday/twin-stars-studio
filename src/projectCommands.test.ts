import { expect, it, vi } from "vitest";
import { executeProjectCommand, projectCommand } from "./projectCommands";
import { studioCall } from './studioServices';
import { makeProject } from './data';
vi.mock('./studioServices', () => ({ studioCall: vi.fn(), extractMaxProject: vi.fn(), prepareSkillProject: vi.fn() }));
it('resumes a hidden paused confirmation while leaving a visible waiting card unapproved', async () => {
  const project = { ...makeProject('test'), skillRunId: 'run' };
  const call = vi.mocked(studioCall);
  call.mockReset();
  call.mockResolvedValueOnce({ id: 'run', status: 'paused', waiting: { kind: 'options' } });
  call.mockResolvedValueOnce({ label: '请完成当前确认' });
  expect(await executeProjectCommand(project, [], '继续', () => {})).toBe('请完成当前确认');
  expect(call).toHaveBeenLastCalledWith('runs.resume', { id: 'run' });
  call.mockReset(); call.mockResolvedValueOnce({ id: 'run', status: 'waiting', waiting: { kind: 'options' } });
  expect(await executeProjectCommand(project, [], '继续', () => {})).toContain('确认卡');
  expect(call).toHaveBeenCalledTimes(1);
});
it("recognizes scoped project controls without treating discussion as generation authority", () => {
  expect(projectCommand("@项目 暂停")).toBe("pause");
  expect(projectCommand("@项目总管 恢复执行")).toBe("resume");
  expect(projectCommand("当前进度？")).toBe("status");
  expect(projectCommand("修改 D1-hero 的背景")).toBe("revise");
  expect(projectCommand("暂停后还会收费吗？")).toBe(null);
  expect(projectCommand("为什么方案采用蓝色")).toBe(null);
  expect(projectCommand("方案挺好")).toBe(null);
});
