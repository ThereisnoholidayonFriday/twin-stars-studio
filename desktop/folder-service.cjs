const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { createAgentRpc } = require('./agent-rpc.cjs');
const { ocr, configureOcr } = require('./glm-ocr.cjs');
const METHODS = ['grant', 'tool', 'manage', 'resolve', 'close'];

if (!isMainThread && workerData?.service === 'studio-folder-reader') {
  const reader = require('./folder-reader.cjs').createFolderReader(workerData.profile);
  const rpc = createAgentRpc(message => parentPort.postMessage(message),
    Object.fromEntries(METHODS.map(method => [method, (...args) => reader[method](...args)])));
  // Credentials stay in the main process; permission checks remain in this worker.
  configureOcr((...args) => rpc.call('ocr.recognize', args));
  parentPort.on('message', message => void rpc.receive(message));
} else {
  function createFolderService(profile) {
    const worker = new Worker(__filename, { workerData: { service: 'studio-folder-reader', profile } });
    let stopped = false;
    const rpc = createAgentRpc(message => worker.postMessage(message), {
      'ocr.recognize': (bytes, options = {}) => ocr(bytes, { check: async () => {
        if (stopped) throw new Error('资料后台已停止');
        await options.check?.();
      } }),
    });
    const close = () => { stopped = true; rpc.close(); };
    worker.on('error', close);
    worker.on('exit', close);
    worker.on('message', message => void rpc.receive(message));
    return {
      ...Object.fromEntries(METHODS.filter(method => method !== 'close').map(method => [method, (...args) => rpc.call(method, args)])),
      close: () => { close(); return worker.terminate(); },
    };
  }
  module.exports = { createFolderService };
}
