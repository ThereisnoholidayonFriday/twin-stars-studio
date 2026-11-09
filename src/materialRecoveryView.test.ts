import { expect, it } from 'vitest';
import { materialRecoveryView, readingExecutionState } from './materialRecoveryView';

it('does not instruct rereading when the real failure is saving or an unknown request', () => {
  expect(readingExecutionState({ status: 'blocked', storage: { state: 'failed' } })).toBe('保存待恢复');
  expect(readingExecutionState({ status: 'paused', failure: { kind: 'model_unknown' } })).toBe('请求待核对');
  expect(readingExecutionState({ status: 'blocked', failure: { kind: 'parse' } })).toBe('文件待修复');
  expect(readingExecutionState({ status: 'blocked', failure: { kind: 'validation' } })).toBe('问题待处理');
  expect(readingExecutionState({ status: 'blocked', storage: { state: 'failed' } }, 'runs.retry-save')).toBe('正在恢复保存');
});

it('reports the two remaining fragments and keeps each saved HTTP failure locator', () => {
  const view = materialRecoveryView([
    { file: '产品培训.pptx', analyzed: 41, total: 42, readError: true, warnings: ['正文片段 1：HTTP 524 · 服务商网关响应超时'] },
    { file: '套图需求.xlsx', analyzed: 79, total: 80, readError: true, warnings: ['工作表正文片段 1：HTTP 524 · 服务商网关响应超时'] },
    { file: '其他资料', analyzed: 18, total: 18 },
  ]);
  expect(view).toMatchObject({ analyzed: 138, total: 140, remaining: 2, unparsed: 0, timeout: true });
  expect(view.unread.map(row => [row.file, row.remaining])).toEqual([['产品培训.pptx', 1], ['套图需求.xlsx', 1]]);
  expect(view.unread[1].warnings[0]).toContain('工作表正文片段 1');
});
it('does not classify an unreadable zero-fragment file as fully read or erase its parse error', () => {
  const view = materialRecoveryView([{ file: '未解析.xlsx', total: 0, analyzed: 0, readError: '读取失败：文件已移动', warnings: ['解析失败', '解析失败'] }]);
  expect(view).toMatchObject({ analyzed: 0, total: 0, remaining: 0, unparsed: 1, timeout: false });
  expect(view.unread[0].warnings).toEqual(['解析失败', '读取失败：文件已移动']);
});
it('distinguishes missing progress from a saved failure and waits for active work to finish pausing', () => {
  const view = materialRecoveryView([{ file: '正在读.docx', total: 3 }, { file: '已读.pdf', total: 2, analyzed: 2 }]);
  expect(view.unread).toHaveLength(1); expect(view.remaining).toBe(3); expect(view.timeout).toBe(false);
  expect(readingExecutionState({ status: 'running', workerActive: true })).toBe('执行中');
  expect(readingExecutionState({ status: 'running', workerActive: true }, 'runs.pause')).toBe('正在暂停');
  expect(readingExecutionState({ status: 'paused', workerActive: true })).toBe('正在暂停');
  expect(readingExecutionState({ status: 'paused', workerActive: false })).toBe('已暂停');
  expect(readingExecutionState({ status: 'blocked' }, 'runs.resume')).toBe('正在恢复');
});
