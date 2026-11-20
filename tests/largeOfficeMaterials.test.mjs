import { it, expect } from 'vitest';
import './offlineOcrFixture.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { zipSync, strToU8 } from 'fflate';
import { parseMaterial, createMaterialLibrary } from '../desktop/local-materials.cjs';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { officeArchive, OFFICE_ARCHIVE_LIMITS } from '../desktop/office-archive.cjs';
import { fileSizeLimit, fileSizeIssue } from '../desktop/material-limits.cjs';

const MiB = 1024 * 1024;
const zip = (entries, level = 6) => Buffer.from(zipSync(Object.fromEntries(
  Object.entries(entries).map(([name, value]) => [name, typeof value === 'string' ? strToU8(value) : value]),
), { level }));

it('reads a media-heavy workbook above 50 MB through both local discovery and folder tools', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-large-office-'));
  const folder = createFolderReader(path.join(root, 'profile'));
  try {
    const input = path.join(root, 'input'); await fs.mkdir(input);
    const png = await sharp({ create: { width: 4, height: 6, channels: 3, background: '#f00' } }).png().toBuffer();
    // PNG ancillary/trailing bytes model a workbook dominated by embedded media;
    // stored ZIP entries make its on-disk size genuinely exceed the old limit.
    const largeImage = Buffer.concat([png, Buffer.alloc(26 * MiB - png.length)]);
    const bytes = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="产品图需" r:id="s1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="B8" t="inlineStr"><is><t>保持产品结构与文案</t></is></c></row></sheetData><drawing r:id="d1"/></worksheet>',
      'xl/worksheets/_rels/sheet1.xml.rels': '<Relationships><Relationship Id="d1" Target="../drawings/drawing1.xml"/></Relationships>',
      'xl/drawings/drawing1.xml': '<xdr:wsDr><xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>7</xdr:row></xdr:from><a:blip r:embed="p1"/><a:blip r:embed="p2"/></xdr:oneCellAnchor></xdr:wsDr>',
      'xl/drawings/_rels/drawing1.xml.rels': '<Relationships><Relationship Id="p1" Target="../media/image1.png"/><Relationship Id="p2" Target="../media/image2.png"/></Relationships>',
      'xl/media/image1.png': largeImage,
      'xl/media/image2.png': largeImage,
    }, 0);
    expect(bytes.length).toBeGreaterThan(50 * MiB);
    await fs.writeFile(path.join(input, '图需.xlsx'), bytes);
    const discovered = await createMaterialLibrary().scan(input);
    expect(discovered.files[0]).toMatchObject({ name: '图需.xlsx', supported: true, reason: '' });
    const linked = await folder.grant(input);
    const result = await folder.tool(linked.id, { tool: 'read_file', path: '图需.xlsx' });
    expect(result.text).toContain('B8: 保持产品结构与文案');
    expect(result.images).toHaveLength(2);
    expect(result.images[1].location).toContain('工作表 产品图需 · B8');
    const opened = await folder.tool(linked.id, { tool: 'open_image', path: '图需.xlsx', imageIndex: 1 });
    expect(opened).toMatchObject({ width: 4, height: 6 });
    expect(opened.image).toMatch(/^data:image\/jpeg;base64,/);
  } finally { await folder.close(); await fs.rm(root, { recursive: true, force: true }); }
});

it('retains strict input limits for other formats and a bounded Office allowance', async () => {
  expect(fileSizeLimit('requirements.XLSX')).toBe(256 * MiB);
  expect(fileSizeIssue('requirements.xlsx', 50 * MiB + 1)).toBe('');
  expect(fileSizeIssue('requirements.xlsx', 256 * MiB + 1)).toContain('256 MB');
  expect(fileSizeIssue('training.pdf', 50 * MiB + 1)).toContain('50 MB');
  expect(fileSizeIssue('photo.png', 50 * MiB + 1)).toContain('50 MB');
  await expect(parseMaterial(Buffer.alloc(50 * MiB + 1), 'oversize.txt')).rejects.toThrow('50 MB');
});

it('rejects Office expansion limits, excess entries, unsafe paths and corrupt data', () => {
  const limits = { ...OFFICE_ARCHIVE_LIMITS, xml: 128, xmlTotal: 160, media: 128, expanded: 200, images: 2, entries: 6 };
  expect(() => officeArchive(zip({ 'word/document.xml': 'x'.repeat(129) }), limits)).toThrow('资源限制');
  expect(() => officeArchive(zip({ 'word/document.xml': 'x'.repeat(100), 'word/styles.xml': 'x'.repeat(100) }), limits)).toThrow('资源限制');
  expect(() => officeArchive(zip({ 'xl/media/a.png': new Uint8Array(129) }), limits)).toThrow('资源限制');
  expect(() => officeArchive(zip({ 'xl/media/a.png': new Uint8Array(100), 'xl/media/b.png': new Uint8Array(101) }), limits)).toThrow('资源限制');
  expect(() => officeArchive(zip({ 'xl/media/a.png': new Uint8Array(1), 'xl/media/b.png': new Uint8Array(1), 'xl/media/c.png': new Uint8Array(1) }), limits)).toThrow('资源限制');
  expect(() => officeArchive(zip(Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`unused/${i}`, '']))), limits)).toThrow('条目');
  expect(() => officeArchive(zip({ 'xl/../escape.xml': 'bad' }))).toThrow('越界');
  const corrupt = zip({ 'word/document.xml': '<w:p>original</w:p>' }, 0);
  corrupt[30 + Buffer.byteLength('word/document.xml')] ^= 1;
  expect(() => officeArchive(corrupt)).toThrow('校验');
});

it('bounds actual inflated bytes even when an archive lies about its original size', () => {
  const bytes = zip({ 'word/document.xml': 'x'.repeat(4096) });
  const central = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  bytes.writeUInt32LE(16, central + 24);
  expect(() => officeArchive(bytes)).toThrow('实际大小超过限制');
  const stored = zip({ 'word/document.xml': 'x'.repeat(4096) }, 0);
  const storedCentral = stored.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  stored.writeUInt32LE(16, storedCentral + 24);
  expect(() => officeArchive(stored)).toThrow('损坏');
});
