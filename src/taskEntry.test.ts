import { expect, it } from 'vitest';
import { classifyTaskEntry } from './taskEntry';
import { wantsProjectWorkflow } from './projectWorkflowEntry';
import { makeProject } from './data';

it.each([
  ['先帮我看方案可不可行', 'discussion'], ['只出提示词', 'discussion'], ['先分析不要生图', 'discussion'],
  ['用这张白底图做一张 21:9 黑五横幅', 'single'], ['只把扶手换成灰色科技皮革', 'single'],
  ['我要拉节点自己试三种光线', 'canvas'], ['给四种颜色做主图和 A+，英文和德文', 'set'],
  ['按这个方案做第一张', 'single'], ['这个设计', 'undecided'],
])('routes the current goal: %s', (text, intent) => expect(classifyTaskEntry(text)).toBe(intent));
it('starts an explicit set request before material intake and honors a discussion veto', () => {
  const project = makeProject('empty', 'fine');
  expect(wantsProjectWorkflow(project, '给四种颜色做主图和 A+，英文和德文')).toBe(true);
  expect(wantsProjectWorkflow(project, '不要生图，先分析', { explicit: true })).toBe(false);
});
