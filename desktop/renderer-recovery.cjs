function createRendererRecovery({ ask, reload, alive, report }) {
  let recovering = false;
  return async details => {
    if (recovering || !alive()) return;
    recovering = true;
    try {
      const oom = details.reason === 'oom';
      const { response } = await ask({ type: 'warning', title: '工作界面意外停止',
        message: '工作界面已停止，可以重新载入已保存的项目。',
        detail: `${oom ? '界面进程内存耗尽。资料加载或图片处理可能超出单个进程的内存上限，电脑仍有空闲内存时也可能发生。若重新载入后再次停止，请暂不恢复并检查诊断记录。' : `原因：${details.reason}。`}最近尚未保存的编辑可能无法恢复。已完成的资料缓存仍保留；后台任务不会重新提交，结果未知的生成请先核对原请求。`,
        buttons: ['重新载入界面', '暂不恢复'], defaultId: oom ? 1 : 0, cancelId: 1, noLink: true });
      if (response === 0 && alive()) reload();
    } catch (error) { report(error); }
    finally { recovering = false; }
  };
}
module.exports = { createRendererRecovery };
