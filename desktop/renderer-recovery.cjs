function createRendererRecovery({ ask, reload, alive, report }) {
  let recovering = false;
  return async details => {
    if (recovering || !alive()) return;
    recovering = true;
    try {
      const { response } = await ask({ type: 'warning', title: '工作界面意外停止',
        message: '工作界面已停止，可以重新载入已保存的项目。',
        detail: `原因：${details.reason}。最近尚未保存的编辑可能无法恢复。后台任务不会重新提交，结果未知的生成请先核对原请求。`,
        buttons: ['重新载入界面', '暂不恢复'], defaultId: 0, cancelId: 1, noLink: true });
      if (response === 0 && alive()) reload();
    } catch (error) { report(error); }
    finally { recovering = false; }
  };
}
module.exports = { createRendererRecovery };
