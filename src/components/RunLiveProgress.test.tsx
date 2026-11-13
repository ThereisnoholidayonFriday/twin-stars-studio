import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RunConversationContent from './RunConversationContent';
import RunLiveProgress from './RunLiveProgress';
import { runLiveProgress } from '../runLiveProgress';
import type { Project } from '../types';

const now = Date.parse('2026-11-12T04:05:00Z');
const reading = { folderName: '户外伞', file: '图需/HY21.xlsx', completedFiles: 3, totalFiles: 55, completed: 12, total: 68 };
const run = { id: 'run-progress', status: 'running', workerActive: true, stages: [{ key: 'intake', status: 'active' }], activity: { label: '读取资料', reading, model: { stage: 'requesting', startedAt: '2026-11-12T04:02:00Z' } } };
afterEach(() => vi.useRealTimers());

it('replaces blind continue with explicit material refresh for old Office evidence', () => {
  const html = renderToStaticMarkup(<RunConversationContent project={{ assets: [] } as unknown as Project} models={[]} run={{ id: 'legacy-office', status: 'blocked', failure: { kind: 'validation', code: 'SOURCE_PARSE_OUTDATED', recovery: 'refresh-inputs', message: '旧版 Office 解析记录需要更新' } }} busy={false} error="" pendingAction="" onRun={vi.fn()} perform={vi.fn()}/>);
  expect(html).toContain('更新资料并恢复');
  expect(html).toContain('包含源文件的新增或修改');
  expect(html).not.toContain('>继续执行<');
  expect(html).not.toContain('修复校验问题后再恢复当前步骤');
});

it('shows live file progress inside the actual conversation before final coverage exists', () => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  const perform = vi.fn();
  const html = renderToStaticMarkup(<RunConversationContent project={{ assets: [] } as unknown as Project} models={[]} run={run} busy={false} error="" pendingAction="" onRun={vi.fn()} perform={perform} receivedAt={now}/>);
  expect(html).toContain('实时执行进度');
  expect(html).toContain('文件 3/55');
  expect(html).toContain('已读片段 12/68');
  expect(html).toContain('图需/HY21.xlsx');
  expect(html).toContain('value="12" max="68"');
  expect(html).toContain('等待模型返回，尚未收到完整结果');
  expect(html).toContain('3 分 0 秒');
  expect(perform).not.toHaveBeenCalled();
});

it('keeps scanning and summary visible without inventing a percentage', () => {
  for (const label of ['扫描并解析关联资料', '汇总已完成的资料阅读记录']) {
    const view = runLiveProgress({ ...run, activity: { label } }, now, now)!;
    expect(view.detail).toBe(label);
    expect(view.total).toBeUndefined();
    expect(view.status).toBe('正在处理');
  }
});

it('shows stale progress as disconnected and stops implying work is still advancing', () => {
  const view = runLiveProgress(run, now - 21000, now)!;
  expect(view.status).toContain('进度连接未更新');
  expect(view.active).toBe(false);
  expect(view.timing).toBe('');
  expect(view.completed).toBe(12);
  expect(runLiveProgress({ ...run, workerActive: false }, now, now)?.status).toBe('等待后台恢复');
});

it('freezes paused and blocked records and hides old activity at confirmation or completion', () => {
  for (const status of ['paused', 'blocked']) {
    const view = runLiveProgress({ ...run, status }, now, now)!;
    expect(view.active).toBe(false);
    expect(view.timing).toBe('');
    expect(view.status).toBe('');
    expect(view.completed).toBe(12);
  }
  for (const status of ['waiting', 'complete', 'cancelled', 'delivered_unreviewed']) {
    expect(renderToStaticMarkup(<RunLiveProgress run={{ ...run, status }} receivedAt={now}/>)).toBe('');
  }
});

it('keeps current-folder counts scoped and exposes text subparts without counting the active request as complete', () => {
  const view = runLiveProgress({ ...run, activity: { reading: { ...reading, completed: 0, completedFiles: 0, textPart: { completed: 2, total: 7 } } } }, now, now)!;
  expect(view.counts).toBe('户外伞 · 文件 0/55 · 已读片段 0/68');
  expect(view.subparts).toBe('文字子段 2/7');
  expect(view.completed).toBe(0);
});

it('does not show invalid measurements or NaN timers from legacy records', () => {
  const view = runLiveProgress({ ...run, activity: { reading: { completed: 10, total: 0 }, model: { stage: 'requesting', startedAt: 'invalid' } } }, now, now)!;
  expect(view.total).toBeUndefined();
  expect(view.counts).toBe('');
  expect(view.timing).toBe('');
});
it('separates complete file reading from unfinished controls and does not show a completed progress bar for controls', () => {
  const current = { ...run, activity: { phase: 'source_controls', phaseLabel: '整理产品控制与准确文案', label: '核对第 2 个资料包', reading: { ...reading, completedFiles: 34, totalFiles: 34, completed: 68, total: 68 } } };
  const html = renderToStaticMarkup(<RunLiveProgress run={current} receivedAt={now}/>);
  expect(html).toContain('文件 34/34'); expect(html).toContain('整理产品控制与准确文案');
  expect(html).toContain('文件读完不代表'); expect(html).not.toContain('<progress');
  expect(html).toContain('核对第 2 个资料包'); expect(html).not.toContain('当前文件：');
});
