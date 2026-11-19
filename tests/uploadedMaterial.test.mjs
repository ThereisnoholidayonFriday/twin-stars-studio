import { expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readUploadedMaterial } from '../desktop/uploaded-material.cjs';

it('reads real Excel cells and retains exact workbook locations', async () => {
  const archive = zipSync({
    'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="图需" r:id="s1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>无字主图</t></is></c><c r="B2" t="inlineStr"><is><t>保留扶手形态</t></is></c></row></sheetData></worksheet>'),
  });
  const result = await readUploadedMaterial({ name: '图需.xlsx', sourceData: Buffer.from(archive).toString('base64') });
  expect(result.content).toContain('保留扶手形态');
  expect(result.locations.map(item => item.label)).toContain('工作表 图需 · A2');
});
it('reads actual Word paragraphs and never reads an arbitrary renderer path', async () => {
  const archive = zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>精确文案</w:t></w:r></w:p></w:body></w:document>') });
  expect((await readUploadedMaterial({ name: '要求.docx', sourceData: Buffer.from(archive).toString('base64') })).content).toContain('精确文案');
  const parse = vi.fn();
  for (const input of [{ name: 'file.xlsx', path: 'C:/secret.xlsx' }, { name: 'run.exe', sourceData: 'YQ==' }, { name: 'file.pdf', sourceData: '!' }]) await expect(readUploadedMaterial(input, parse)).rejects.toThrow();
  expect(parse).not.toHaveBeenCalled();
});
