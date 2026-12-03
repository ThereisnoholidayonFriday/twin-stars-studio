import { it, expect } from 'vitest';
import { createStudioModels } from '../desktop/studio-models.cjs';

it('reports queued separately from a request sent to the model', async () => {
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const sent = new Promise(resolve => { started = resolve; });
  let calls = 0;
  const models = createStudioModels({ list: async () => [] }, async () => {
    calls++;
    if (calls === 1) { started(); await gate; }
    return { ok: true, text: 'response' };
  });
  const config = { id: 'model', baseUrl: 'https://example.invalid/v1', modelId: 'test', concurrency: 1 };
  const firstEvents = [], secondEvents = [];
  const first = models.text(config, 'first', [], undefined, '', event => firstEvents.push(event.stage));
  await sent;
  const second = models.text(config, 'second', [], undefined, '', event => secondEvents.push(event.stage));
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(firstEvents).toEqual(['queued', 'requesting']);
  expect(secondEvents).toEqual(['queued']);
  expect(calls).toBe(1);
  release();
  expect(await first).toBe('response');
  expect(await second).toBe('response');
  expect(secondEvents.at(-1)).toBe('requesting');
  expect(secondEvents.slice(0, -1).every(stage => stage === 'queued')).toBe(true);
});
