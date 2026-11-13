/** Display backend observations, never an estimated overall completion percentage. */
export function runLiveProgress(run: any, receivedAt: number, now: number) {
  if (!run || !['running', 'queued', 'paused', 'blocked'].includes(run.status)) return null;
  const activity = run.activity;
  const controls = activity?.phase === 'source_controls';
  const phase = activity?.phaseLabel || (controls ? '资料控制与准确文案校验' : activity?.phase === 'reading' ? '资料读取' : '');
  const reading = activity?.reading;
  const model = activity?.model;
  const running = run.status === 'running';
  const disconnected = running && receivedAt > 0 && now - receivedAt > 20000;
  const active = running && run.workerActive && !run.waiting && !disconnected && run.storage?.state !== 'failed';
  const count = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const measured = count(reading?.completed) && count(reading?.total) && reading.total > 0 && reading.completed <= reading.total;
  const files = count(reading?.completedFiles) && count(reading?.totalFiles) && reading.totalFiles > 0 && reading.completedFiles <= reading.totalFiles
    ? `文件 ${reading.completedFiles}/${reading.totalFiles}` : '';
  const scope = reading?.folderName ? `${reading.folderName} · ` : '';
  const detail = controls ? activity?.label || '正在核对产品事实、图需与准确文案' : reading?.file ? `当前文件：${reading.file}` : active ? activity?.label || '正在准备项目资料' : '';
  const total = measured && !controls ? reading.total as number : undefined;
  const completed = measured ? reading.completed as number : undefined;
  const counts = [files, measured ? `已读片段 ${completed}/${reading.total}` : ''].filter(Boolean).join(' · ');
  const part = reading?.textPart;
  const subparts = count(part?.completed) && count(part?.total) && part.total > 0 && part.completed <= part.total
    ? `文字子段 ${part.completed}/${part.total}` : '';
  let status = '';
  let timing = '';
  if (disconnected) status = '进度连接未更新，显示最后记录';
  else if (run.storage?.state === 'failed') status = '保存待恢复，显示最后记录';
  else if (running && !run.workerActive) status = '等待后台恢复';
  else if (active) {
    status = ({ queued: '等待模型空闲', requesting: '等待模型返回', continuing: '继续接收分析结果', retrying: '服务暂时异常，正在重试' } as Record<string, string>)[model?.stage]
      || (reading?.cached ? '复用已读资料' : '正在处理');
    if (['queued', 'requesting', 'continuing', 'retrying'].includes(model?.stage)) {
      const start = Date.parse(model.requestedAt || model.startedAt);
      if (Number.isFinite(start)) {
        const seconds = Math.max(0, Math.floor((now - start) / 1000));
        timing = seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
        if (seconds >= 120 && model.stage !== 'retrying') status += '，尚未收到完整结果';
      }
    }
  }
  return { active, detail, counts: counts ? scope + counts : '', subparts, completed, total, status, timing, phase, controls };
}
