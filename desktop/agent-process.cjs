const path = require('node:path');
const { id } = require('./service-storage.cjs');
const { createAgentRpc } = require('./agent-rpc.cjs');
const TASK_METHODS = ['submit', 'get', 'wait', 'list', 'control', 'recover', 'events', 'detail', 'record'];
const RUN_METHODS = ['start', 'forProject', 'get', 'confirm', 'pause', 'cancel', 'resume', 'retrySave', 'recover', 'image', 'control', 'refreshInputs', 'previewInputs', 'sourceDelivery', 'events', 'whenIdle', 'shutdown', ...TASK_METHODS.map(name => 'task' + name[0].toUpperCase() + name.slice(1))];
const SERVICES = { models: ['call', 'text', 'sourceText', 'retrySourceText', 'summarize', 'query'], materials: ['analyze', 'status', 'fragment', 'fragments', 'preflight', 'prepare'], registry: ['content'], web: ['tool'], lovart: ['status', 'generate', 'query'], memory: ['context'], learning: ['capture', 'context', 'assert', 'review', 'delivery'] };

function createAgentProcess(options) {
  let current, starting, closed = false, lastExit = null;
  const spawn = options.spawn || (() => require('electron').utilityProcess.fork(path.join(__dirname, 'agent-worker.cjs'), [], { serviceName: 'Twin Stars Agent', stdio: 'ignore' }));
  function health() {
    return { mode: 'process', state: closed ? 'closed' : !current ? lastExit ? 'exited' : 'idle' : current.ready ? Date.now() - current.heartbeat > 15000 ? 'unresponsive' : 'running' : 'starting', pid: current?.child.pid, heartbeatAt: current?.heartbeat ? new Date(current.heartbeat).toISOString() : null, lastExit, taskRecovery: current?.recovery || null };
  }
  async function ensure() {
    if (closed) throw new Error('Agent 正在关闭');
    if (starting) return starting;
    if (current?.ready) return current;
    starting = (async () => {
      const child = spawn(), slot = { child, heartbeat: Date.now(), ready: false };
      current = slot;
      const methods = { notify: value => options.notify?.(value) };
      for (const [name, entries] of Object.entries(SERVICES)) for (const method of entries) methods[name + '.' + method] = (...args) => options[name][method](...args);
      for (const method of ['execute', 'stop', 'controlRun', 'reconcile']) methods['operations.' + method] = (...args) => options.operations[method](...args);
      slot.rpc = createAgentRpc(message => child.postMessage ? child.postMessage(message) : child.send(message), methods);
      child.on('message', message => { if (message?.type === 'heartbeat') slot.heartbeat = Date.now(); else void slot.rpc.receive(message); });
      child.on('error', () => { /* exit is the only authority to replace a process */ });
      slot.exited = new Promise(resolve => child.once('exit', code => {
        slot.rpc.close(); if (current === slot) current = null;
        lastExit = { code, at: new Date().toISOString() };
        options.notify?.({ service: 'runtime', state: 'exited' }); resolve();
      }));
      const timer = setTimeout(() => child.kill(), 30000); timer.unref?.();
      try {
        const initialized = await slot.rpc.call('initialize', [{ profile: options.profile, resourcesPath: require('./resource-path.cjs')() }]);
        slot.recovery = initialized?.recovery || null;
        slot.ready = true; return slot;
      } catch (error) {
        slot.child.kill(); await slot.exited; throw error;
      } finally { clearTimeout(timer); }
    })().finally(() => { starting = null; });
    return starting;
  }
  const runner = Object.fromEntries(RUN_METHODS.map(method => [method, async (...args) => {
    const slot = await ensure(); return slot.rpc.call('runner.' + method, args);
  }]));
  return { ...runner, root: runId => path.join(options.profile, 'skill-runs', id(runId)), health,
    async close() {
      closed = true;
      if (starting) await starting.catch(() => {});
      const slot = current; if (!slot) return;
      // Allow pending checkpoints to drain, then let restart reconcile ambiguous calls.
      const timer = setTimeout(() => slot.child.kill(), 5000);
      try { await slot.rpc.call('runner.shutdown').catch(() => {}); slot.child.kill(); await slot.exited; }
      finally { clearTimeout(timer); }
    },
  };
}
module.exports = { createAgentProcess, RUN_METHODS, SERVICES, TASK_METHODS };

