import { expect, it } from 'vitest';
import { createStudioModels } from '../desktop/studio-models.cjs';

it('bounds summary inputs, preserves every input character, and keeps exact text out of the summary contract', async () => {
  const input = 'BEGIN\n' + 'a'.repeat(18000) + '\nTAIL-EXACT-COPY';
  const calls = [];
  const models = createStudioModels({ list: async () => [] });
  const summary = await models.summarize({}, [input], undefined, async prompt => {
    expect(prompt).toContain('本摘要不替代准确文案');
    const body = prompt.slice(prompt.indexOf('\n') + 1);
    expect(body.length).toBeLessThanOrEqual(6000);
    calls.push(body);
    return '导航 ' + (body.includes('TAIL-EXACT-COPY') ? '末尾资料' : '正文资料');
  });
  expect(calls.join('')).toBe(input);
  expect(summary).toContain('末尾资料');
  expect(summary.length).toBeLessThanOrEqual(12000);
});

it('rejects empty summaries and a model that does not reduce input instead of looping', async () => {
  const models = createStudioModels({ list: async () => [] });
  await expect(models.summarize({}, ['x'.repeat(13000)], undefined, async () => '')).rejects.toThrow('空内容');
  await expect(models.summarize({}, ['x'.repeat(13000)], undefined, async prompt => prompt)).rejects.toThrow('未压缩');
});
