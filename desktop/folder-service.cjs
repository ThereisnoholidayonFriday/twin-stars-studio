const {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} = require("node:worker_threads");
if (!isMainThread && workerData?.service === 'studio-folder-reader') {
  const reader = require("./folder-reader.cjs").createFolderReader(
    workerData.profile,
  );
  parentPort.on("message", async ({ id, method, args }) => {
    try {
      if (!["grant", "tool", "manage", "resolve", "close"].includes(method))
        throw new Error("不支持的资料操作");
      parentPort.postMessage({ id, value: await reader[method](...args) });
    } catch (error) {
      parentPort.postMessage({ id, error: { message: error.message, code: error.code, category: error.category } });
    }
  });
} else {
  function createFolderService(profile) {
    const worker = new Worker(__filename, { workerData: { service: 'studio-folder-reader', profile } }),
      pending = new Map();
    let count = 0,
      failure;
    const fail = (error) => {
      failure = error;
      for (const job of pending.values()) job.reject(error);
      pending.clear();
    };
    worker.on("error", fail);
    worker.on("exit", () =>
      fail(new Error("资料后台已停止，请重新打开软件。")),
    );
    worker.on("message", ({ id, value, error }) => {
      const job = pending.get(id);
      if (!job) return;
      pending.delete(id);
      error ? job.reject(typeof error === 'string' ? new Error(error) : Object.assign(new Error(error.message), error)) : job.resolve(value);
    });
    const call = (method, ...args) =>
      new Promise((resolve, reject) => {
        if (failure) return reject(failure);
        const id = ++count;
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, method, args });
      });
    return {
      grant: (...args) => call("grant", ...args),
      tool: (...args) => call("tool", ...args),
      manage: (...args) => call("manage", ...args),
      resolve: (...args) => call("resolve", ...args),
      close: () => worker.terminate(),
    };
  }
  module.exports = { createFolderService };
}
