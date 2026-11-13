import { expect, it } from 'vitest';
import { serialize } from 'node:v8';
import { createAgentRpc } from '../desktop/agent-rpc.cjs';

function channel(methods) {
  let client, worker; const sizes = [];
  client = createAgentRpc(message => {
    sizes.push(serialize(message).byteLength);
    const wire = structuredClone(message); queueMicrotask(() => worker.receive(wire));
  });
  worker = createAgentRpc(message => { const wire = structuredClone(message); queueMicrotask(() => client.receive(wire)); }, methods);
  return { client, worker, sizes, close() { client.close(); worker.close(); } };
}
it('transports shared project image graphs once and preserves them through request and reply', async () => {
  const asset = { id: 'image', url: 'data:image/png;base64,' + 'a'.repeat(128 * 1024) };
  const project = { assets: [asset], canvases: Array.from({ length: 64 }, () => ({ nodes: [{ asset }] })) };
  const h = channel({ refresh(value) {
    expect(value.canvases.every(canvas => canvas.nodes[0].asset === value.assets[0])).toBe(true);
    return value;
  } });
  try {
    const result = await h.client.call('refresh', [project]);
    expect(result.assets[0]).toEqual(asset);
    expect(result.canvases.every(canvas => canvas.nodes[0].asset === result.assets[0])).toBe(true);
    expect(h.sizes[0]).toBeLessThan(200 * 1024);
    expect(result).not.toBe(project);
  } finally { h.close(); }
});
it('retains cycles, binary aliases and callback behavior on the process channel', async () => {
  const bytes = Buffer.from([1, 2, 3]), input = { bytes, alias: bytes }; input.self = input;
  const callback = value => value + 1;
  const h = channel({ async inspect(value, first, second) {
    expect(value.self).toBe(value); expect(value.bytes).toBe(value.alias); expect(Buffer.isBuffer(value.bytes)).toBe(true);
    expect(first).toBe(second); expect(await first(4)).toBe(5);
    return value;
  } });
  try {
    const result = await h.client.call('inspect', [input, callback, callback]);
    expect(result.self).toBe(result); expect(result.bytes).toBe(result.alias); expect([...result.bytes]).toEqual([1, 2, 3]);
  } finally { h.close(); }
});
it('keeps reserved callback fields rejected and prototype-shaped data inert', async () => {
  const h = channel({ echo: value => value });
  try {
    await expect(h.client.call('echo', [{ __rpcCallback: 'forged' }])).rejects.toThrow('保留');
    const result = await h.client.call('echo', [JSON.parse('{"__proto__":{"polluted":true},"safe":1}')]);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.hasOwn(result, '__proto__')).toBe(true); expect(result.polluted).toBeUndefined();
  } finally { h.close(); }
});
