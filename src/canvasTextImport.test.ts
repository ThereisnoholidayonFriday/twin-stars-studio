import { describe, expect, it } from 'vitest';
import { decodeCanvasText, isCanvasTextFile, readCanvasTextFile } from './canvasTextImport';

describe('canvas TXT import', () => {
  it('imports a complete multiline UTF-8 prompt as a text node', async () => {
    const prompt = '【任务定义】\n最终 1464×600 像素。\n\n保留产品颜色和结构。';
    const file = new File(['\uFEFF' + prompt], '方案.TXT', { type: '' });
    expect(isCanvasTextFile(file)).toBe(true);
    expect(await readCanvasTextFile(file)).toEqual({ kind: 'prompt', label: '方案', prompt });
  });
  it('supports Windows Unicode text and Chinese ANSI text without replacement characters', () => {
    expect(decodeCanvasText(new Uint8Array([0xff, 0xfe, 0x2d, 0x4e, 0x87, 0x65]))).toBe('中文');
    expect(decodeCanvasText(new Uint8Array([0xfe, 0xff, 0x4e, 0x2d, 0x65, 0x87]))).toBe('中文');
    expect(decodeCanvasText(new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]))).toBe('中文');
  });
  it('rejects empty and oversized text without adding unusable nodes', async () => {
    await expect(readCanvasTextFile(new File(['\n '], '空白.txt'))).rejects.toThrow('没有文字');
    await expect(readCanvasTextFile({ name: '大文件.txt', size: 3 * 1024 * 1024 } as File)).rejects.toThrow('2 MB');
    expect(isCanvasTextFile({ name: 'photo.png', type: 'image/png' })).toBe(false);
  });
});
