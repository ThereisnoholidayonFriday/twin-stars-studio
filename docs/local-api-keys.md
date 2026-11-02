# 0.1.12：API Key 本机保存

2026-11-02 起，桌面版在模型设置中点击「保存配置」后，将 API Key 加密写入软件的本机数据目录，下次启动或刷新自动读取。可以直接替换密钥，或点「清除密钥」删除；删除模型配置也会删除对应的密钥。

密钥单独存放在 `%APPDATA%\Twin Stars Studio\model-keys.enc`，使用 Electron safeStorage 的异步加密接口，在 Windows 下由系统账户保护。不会写进项目 JSON、模型配置或项目导出文件，也不以明文写入磁盘。不要在软件关闭后把这个文件复制到其他 Windows 账户来迁移密钥。

读取密钥时核对保存的接口地址；编辑接口地址会清空输入框中的旧密钥，避免将自动恢复的密钥发往新服务。写入失败不会替换原文件，也不会显示保存成功。暂时无法解密时保留原文件。

浏览器预览仍使用当前会话暂存，界面会明确提示；本次持久化功能用于桌面安装版。旧版本没有保存到磁盘、且已经随退出清除的密钥无法恢复，需要在新版输入并保存一次。

验证：262 项测试通过，包含加密文件重读、替换/删除、并发写入、写入失败与损坏文件保护，以及首次模型请求前自动恢复密钥。桌面隔离验收使用无效测试密钥，连续关闭、重新启动同一测试数据目录，确认系统加密的文件可以自动解密恢复；不会读取用户真实密钥或调用付费服务商。

实现依据：[Electron safeStorage 官方文档](https://www.electronjs.org/docs/latest/api/safe-storage)。

已安装 0.1.12 至 `E:\Twin Stars studio`。安装后的自检确认 `credentialBridgeAvailable=true`、`credentialsRecoveredAfterRestart=true`、`errors=[]`；原数据备份位于 `release/local-update-backup-20261102-094204`。正常软件窗口响应正常。
