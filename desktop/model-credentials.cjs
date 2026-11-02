const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function credential(value) {
  if (
    !value ||
    typeof value.id !== "string" ||
    !value.id.trim() ||
    value.id.length > 200 ||
    typeof value.baseUrl !== "string" ||
    value.baseUrl.length > 2048 ||
    typeof value.key !== "string" ||
    !value.key.trim() ||
    value.key.length > 8192 ||
    /[\r\n\0]/.test(value.key)
  )
    throw new Error("密钥或模型配置格式无效。");
  const url = new URL(value.baseUrl.trim());
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw new Error("密钥需要绑定有效的模型接口地址。");
  return { id: value.id, baseUrl: value.baseUrl.trim(), key: value.key.trim() };
}

/** A separate encrypted file: never include credentials in workspace/project exports. */
function createCredentialStore(directory, safeStorage, io = fs) {
  const filename = path.join(directory, "model-keys.enc");
  let pending = Promise.resolve();
  const serial = (fn) => {
    const task = pending.then(fn);
    pending = task.catch(() => {});
    return task;
  };
  const available = async () => {
    if (!(await safeStorage.isAsyncEncryptionAvailable()))
      throw new Error("系统加密服务暂不可用，密钥未保存；请稍后重试。");
  };
  const read = async () => {
    let bytes;
    try {
      const stat = await io.stat(filename);
      if (stat.size > 2 * 1024 * 1024) throw new Error("oversized");
      bytes = await io.readFile(filename);
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw new Error("本机密钥文件无法读取，未覆盖原文件。");
    }
    await available();
    try {
      const decrypted = await safeStorage.decryptStringAsync(bytes);
      const saved = JSON.parse(decrypted.result);
      if (
        saved.version !== 1 ||
        !Array.isArray(saved.entries) ||
        saved.entries.length > 100
      )
        throw new Error("invalid");
      const entries = saved.entries.map(credential);
      if (new Set(entries.map((item) => item.id)).size !== entries.length)
        throw new Error("duplicate");
      return entries;
    } catch {
      throw new Error(
        "本机密钥无法解密，原文件已保留。请使用保存密钥时的 Windows 账户。",
      );
    }
  };
  const write = async (entries) => {
    await available();
    if (entries.length > 100) throw new Error("最多保存 100 个模型密钥。");
    const encrypted = await safeStorage.encryptStringAsync(
      JSON.stringify({ version: 1, entries }),
    );
    const temporary = path.join(directory, `.model-keys-${randomUUID()}.tmp`);
    try {
      await io.mkdir(directory, { recursive: true });
      await io.writeFile(temporary, encrypted, { mode: 0o600, flag: "wx" });
      await io.rename(temporary, filename);
    } catch {
      await io.unlink(temporary).catch(() => {});
      throw new Error("密钥未能写入本机，原密钥保持不变，请检查磁盘后重试。");
    }
  };
  return {
    list: () => serial(read),
    save: (value) =>
      serial(async () => {
        const next = credential(value);
        const entries = await read();
        await write([...entries.filter((item) => item.id !== next.id), next]);
      }),
    remove: (id) =>
      serial(async () => {
        if (typeof id !== "string" || !id || id.length > 200)
          throw new Error("模型标识无效。");
        const entries = await read();
        if (entries.some((item) => item.id === id))
          await write(entries.filter((item) => item.id !== id));
      }),
  };
}
module.exports = { createCredentialStore };
