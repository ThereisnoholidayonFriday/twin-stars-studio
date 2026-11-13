import { expect, it } from 'vitest';
import { evidenceRecords, verifySourceQuotes } from '../desktop/evidence-package.cjs';
import { quoteDifference } from '../desktop/quote-diagnostics.cjs';

it('locates the actual quote character and cell rather than comparing the requirement explanation to a whole file', () => {
  const prefix = 'A1: 产品信息\n';
  const original = 'A10: 02 | E10: 白底首图\n按照图1的角度来 | F10: / | G10: [内嵌图片，见同名单元格的图片引用]';
  const quote = original.replace('同名单元格', '同单元格');
  const g10 = prefix.length + original.indexOf('G10:');
  const records = evidenceRecords([{ source: '图需.xlsx', text: prefix + original + '\nA11: 03', locations: [
    { offset: 0, end: prefix.length, label: 'A1' }, { offset: g10, end: prefix.length + original.length, label: 'G10' },
  ] }]);
  const row = { requirement_id: 'R1', text: '需求解释并不是被校验的引文', origin: 'user_document', source: { locator: records[0].id, quote } };
  try { verifySourceQuotes({ requirements: { requirements: [row] } }, records); throw Error('must reject'); }
  catch (error) {
    expect(error.code).toBe('COPY_SOURCE_MISMATCH');
    expect(error.details).toMatchObject({ comparedField: 'source.quote', actual: quote, expected: original, recordText: row.text,
      expectedStart: prefix.length, firstDifference: original.indexOf('名单元格'), expectedCharacter: '名', actualCharacter: '单', locations: [{ label: 'G10' }] });
  }
  expect(row.source.quote).toBe(quote);
});

it.each(['Size: 13 cm', 'Size: 12 mm', 'size: 12 cm'])('reports the copy text field and still rejects %s', text => {
  const records = evidenceRecords([{ source: '图需.xlsx', text: 'Size: 12 cm' }]);
  const row = { copy_id: 'C1', origin: 'user_document', text, source: { locator: records[0].id, quote: 'Size: 12 cm' } };
  try { verifySourceQuotes({ copy_master: { entries: [row] } }, records); throw Error('must reject'); }
  catch (error) { expect(error).toMatchObject({ code: 'COPY_SOURCE_MISMATCH', details: { comparedField: 'text', actual: text, sourceExcerpt: 'Size: 12 cm' } }); }
});

it('leaves an ambiguous or absent position unknown instead of inventing difference zero', () => {
  expect(quoteDifference('文件第一段\n文件第二段', '用户确认近圆')).toMatchObject({ expected: '', expectedStart: null, firstDifference: null, comparison: 'no_unique_prefix' });
  expect(quoteDifference('ABC-one ABC-two', 'ABC-three')).toMatchObject({ firstDifference: null });
});

it('does not join a missing newline or accept a software annotation spelling correction', () => {
  const records = evidenceRecords([{ source: 'data', text: 'Line one\nLine two\n[内嵌图片，见同名单元格的图片引用]' }]);
  for (const quote of ['Line one Line two', '[内嵌图片，见同单元格的图片引用]']) {
    expect(() => verifySourceQuotes({ requirements: { requirements: [{ requirement_id: 'R1', source: { locator: records[0].id, quote } }] } }, records)).toThrow('来源引文');
  }
});
