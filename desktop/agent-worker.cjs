const { createAgentRpc } = require('./agent-rpc.cjs');
const { RUN_METHODS, SERVICES, TASK_METHODS } = require('./agent-process.cjs');
const port = process.parentPort;
let runner;
const methods = { initialize: async ({ profile, resourcesPath }) => {
  if (runner) throw new Error('执行器已初始化');
  // This value comes only from the main process, never from project materials.
  require.cache[require.resolve('./resource-path.cjs')].exports = () => resourcesPath;
  require('./glm-ocr.cjs').configureOcr((...args) => rpc.call('ocr.recognize', args));
  const services = Object.fromEntries(Object.entries(SERVICES).map(([name, entries]) => [name, Object.fromEntries(entries.map(method => [method, (...args) => rpc.call(name + '.' + method, args)]))]));
  runner = require('./skill-runner.cjs').createSkillRunner({ profile, controller: require('./max-controller.cjs').createMaxController(profile), ...services, notify: value => { void rpc.call('notify', [value]).catch(() => {}); } });
  const operations = Object.fromEntries(['execute', 'stop', 'controlRun', 'reconcile'].map(method => [method, (...args) => rpc.call('operations.' + method, args)]));
  const tasks = require('./agent-tasks.cjs').createAgentTasks({ profile, operations, notify: value => { void rpc.call('notify', [value]).catch(() => {}); } });
  for (const method of TASK_METHODS) runner['task' + method[0].toUpperCase() + method.slice(1)] = (...args) => tasks[method](...args);
  await tasks.recover();
  return { pid: process.pid };
} };
require('./resource-path.cjs');
for (const method of RUN_METHODS) methods['runner.' + method] = (...args) => {
  if (!runner) throw new Error('执行器尚未初始化');
  return runner[method](...args);
};
const send = message => port ? port.postMessage(message) : process.send(message);
const rpc = createAgentRpc(send, methods);
if (port) port.on('message', event => void rpc.receive(event.data));
else { process.on('message', message => void rpc.receive(message)); process.on('disconnect', () => process.exit(0)); }
setInterval(() => send({ type: 'heartbeat' }), 3000).unref();
