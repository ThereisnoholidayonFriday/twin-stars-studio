import { it, expect } from 'vitest';
import { analyzeMaterialText, splitMaterialText, materialTextPrompt, TEXT_PART_SIZE } from '../desktop/material-text.cjs';

it('partitions all text without dropping newlines, Unicode pairs, or source offsets', () => {
  const text = 'a'.repeat(2399) + '🌂' + '\r\n产品要求：'.repeat(850) + '保留末尾';
  const parts = splitMaterialText(text);
  expect(parts.map(p => p.text).join('')).toBe(text);
  expect(parts.every(p => p.text.length <= TEXT_PART_SIZE)).toBe(true);
  expect(parts.every(p => !/^[\uDC00-\uDFFF]/.test(p.text) && !/[\uD800-\uDBFF]$/.test(p.text))).toBe(true);
  expect(parts[0].start).toBe(0);
  expect(parts.at(-1).end).toBe(text.length);
  parts.slice(1).forEach((p, i) => expect(p.start).toBe(parts[i].end));
});

it('reuses completed parts on resume and commits no false parent completion on timeout', async () => {
  const fragment = { locator: '培训.pptx 字符 1–8898', text: '产品事实'.repeat(2224) + '尾部' };
  const cache = new Map(), requests = [], progress = [];
  let fail = true;
  const options = {
    readCheckpoint: async p => cache.get(p), onPart: async p => progress.push(p),
    ask: async p => {
      requests.push(p);
      if (fail && p.includes('文字子段 2/')) throw Object.assign(new Error('HTTP 524'), { httpStatus: 524 });
      const text = '观察 ' + requests.length; cache.set(p, { complete: true, text }); return text;
    },
  };
  await expect(analyzeMaterialText(fragment, options)).rejects.toMatchObject({ httpStatus: 524 });
  expect(requests).toHaveLength(2); expect(cache.size).toBe(1);
  fail = false;
  const result = await analyzeMaterialText(fragment, options);
  const parts = splitMaterialText(fragment.text);
  expect(requests.filter(p => p.includes('文字子段 1/'))).toHaveLength(1);
  expect(requests).toHaveLength(parts.length + 1);
  expect(requests.at(-1)).toContain('尾部');
  expect(result).toContain('观察 1');
  expect(progress.at(-1).completed).toBe(parts.length);
  const count = requests.length;
  expect(await analyzeMaterialText(fragment, options)).toBe(result);
  expect(requests).toHaveLength(count);
});

it('keeps old complete parent observations and resumes old partial text with its original prompt', async () => {
  const fragment = { locator: '原来源', text: '事实'.repeat(3000) };
  let calls = 0;
  expect(await analyzeMaterialText(fragment, { readCheckpoint: async () => ({ complete: true, text: '旧完整观察' }), ask: async () => { calls++; } })).toBe('旧完整观察');
  expect(calls).toBe(0);
  await analyzeMaterialText(fragment, { readCheckpoint: async () => ({ partialText: '旧正文', parts: 1 }), ask: async p => { expect(p).toBe(materialTextPrompt(fragment)); calls++; return '续写完整'; } });
  expect(calls).toBe(1);
});
