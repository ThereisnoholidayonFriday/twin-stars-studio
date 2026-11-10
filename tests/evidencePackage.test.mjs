import { describe, expect, it } from 'vitest';
import { hash } from '../desktop/service-storage.cjs';
import { evidenceRecords, evidencePackets, mergeImageSources, verifyEvidenceCoverage, verifySourceQuotes, roleContext } from '../desktop/evidence-package.cjs';

const provenance = { folderId: 'folder-a', fileId: 'file', sourceId: 'file:0', version: 'v1', fileSha256: 'sha-a', relativePath: 'brief.txt', locator: 'brief.txt 字符 1–12000' };
const original = (text, extra = {}) => ({ ...provenance, sourceStart: 0, text, ...extra });
const copyBundle = (source, quote, text = quote) => ({ copy_master: { entries: [{ copy_id: 'C1', text, status: 'confirmed', source: { locator: source.id, quote } }] } });

describe('lossless source packets', () => {
  it('retains all raw characters, real offsets and distinct observation records through bounded packages', () => {
    const text = '引言\n' + '有真实结构 🌟\n'.repeat(1800) + '\nTAIL-ACCURATE-COPY';
    const records = evidenceRecords([original(text, { sourceStart: 100 })], [{ ...provenance, note: text }]);
    const raw = records.filter(row => row.kind === 'original_text');
    expect(raw.map(row => row.text).join('')).toBe(text);
    expect(records.filter(row => row.kind === 'observation').map(row => row.text).join('')).toBe(text);
    for (const row of raw) {
      expect(row).toMatchObject({ ...provenance, sourceStart: 100 + row.start, sourceEnd: 100 + row.end, parentSourceStart: 100 });
      expect(row.text).toBe(text.slice(row.start, row.end));
      expect(row.text).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
      expect(row).not.toHaveProperty('page');
    }
    const packets = evidencePackets(records);
    expect(packets.flatMap(row => row.records)).toEqual(records);
    expect(packets.every(row => JSON.stringify(row).length <= 9000)).toBe(true);
    expect(evidencePackets(records)).toEqual(packets);
  });

  it('keeps large line-location indexes separately without overflow or indexing them as source body', () => {
    const text = Array.from({ length: 171 }, (_, i) => `产品事实 ${i}：保留准确文案 ORIGINAL-${i}。`).join('\n');
    const locations = Array.from({ length: 171 }, (_, i) => ({ offset: i * 30, end: i * 30 + 30, label: `真实行号 第 ${i + 1} 行` }));
    const row = original(text, { locations });
    const records = evidenceRecords([row], [{ ...row, note: text }]);
    expect(evidencePackets(records).every(packet => JSON.stringify(packet).length <= 9000)).toBe(true);
    const metadata = records.filter(record => record.kind === 'source_metadata');
    expect(JSON.parse(metadata.map(record => record.text).join(''))).toEqual(locations);
    expect(metadata.every(record => record.metadataType === 'locations' && record.metadataEncoding === 'json' && record.sourceId === row.sourceId && !Object.hasOwn(record, 'sourceStart'))).toBe(true);
    expect(records.filter(record => record.kind !== 'source_metadata').every(record => !Object.hasOwn(record, 'locations'))).toBe(true);
    expect(() => verifySourceQuotes(copyBundle(metadata[0], '真实行号', '真实行号'), records)).toThrow('缺少有效来源');
  });

  it('accounts for JSON escaping rather than truncating control characters', () => {
    const text = '\u0000'.repeat(16000) + 'FINAL';
    const records = evidenceRecords([original(text)]);
    expect(records.map(row => row.text).join('')).toBe(text);
    expect(evidencePackets(records).every(row => JSON.stringify(row).length <= 9000)).toBe(true);
  });

  it('does not collide across folders, source kinds, versions or repeated chunks with real offsets', () => {
    const rows = [original('SAME'), original('SAME', { folderId: 'folder-b' }), original('SAME', { version: 'v2' }), original('SAME', { sourceStart: 12000 })];
    const records = evidenceRecords(rows, [{ ...provenance, note: 'SAME' }]);
    expect(records).toHaveLength(5);
    expect(new Set(records.map(row => row.id)).size).toBe(5);
    expect(evidenceRecords([...rows, rows[0]], [{ ...provenance, note: 'SAME' }])).toEqual(records);
  });
});

describe('image provenance', () => {
  it('keeps all structured sources when identical pixels occur in multiple files and preserves a sole source', () => {
    const a = { name: 'a.png', sha256: 'same', path: 'a.png', sources: [{ ...provenance, locator: 'sheet A!B2' }] };
    const b = { name: 'b.png', sha256: 'same', path: 'b.png', sources: [{ ...provenance, folderId: 'folder-b', locator: 'page 9' }] };
    expect(mergeImageSources([a])).toEqual([a]);
    expect(mergeImageSources([a, b, a])).toEqual([{ ...a, sources: [...a.sources, ...b.sources] }]);
    expect(mergeImageSources([{ name: 'old.png', sha256: 'old' }])).toEqual([{ name: 'old.png', sha256: 'old' }]);
    expect(mergeImageSources([{ name: 'unknown1' }, { name: 'unknown2' }])).toHaveLength(2);
  });

  it('matches a note to the right folder/version and supports old unqualified image names', () => {
    const images = [
      { name: 'product.png', sha256: 'a', path: 'a.png', sources: [{ ...provenance, locator: 'product.png' }] },
      { name: 'product.png', sha256: 'b', path: 'b.png', sources: [{ ...provenance, folderId: 'folder-b', locator: 'product.png' }] },
    ];
    const note = { ...provenance, locator: 'product.png', note: '自然木色原图' };
    expect(evidenceRecords([], [note], images)[0]).toMatchObject({ kind: 'visual_observation', image: { path: 'a.png', sha256: 'a' } });
    expect(evidenceRecords([], [{ ...note, version: 'v2' }], images)[0].kind).toBe('observation');
    expect(evidenceRecords([], [note], [{ name: 'product.png', path: 'legacy.png', sha256: 'old' }])[0].image.path).toBe('legacy.png');
    const ambiguous = evidenceRecords([], [note], [{ name: 'product.png', path: '1.png' }, { name: 'product.png', path: '2.png' }])[0];
    expect(ambiguous.images.map(image => image.path)).toEqual(['1.png', '2.png']);
  });

  it('retains multiple source locations on a deduplicated image when creating independent observations', () => {
    const images = mergeImageSources([
      { name: 'same.png', sha256: 'pixels', path: 'pixels.png', sources: [{ ...provenance }] },
      { name: 'same.png', sha256: 'pixels', path: 'pixels.png', sources: [{ ...provenance, folderId: 'folder-b' }] },
    ]);
    const records = evidenceRecords([], [{ ...provenance, note: '木色' }, { ...provenance, folderId: 'folder-b', note: '木色' }], images);
    expect(records).toHaveLength(2);
    expect(records.every(row => row.image?.path === 'pixels.png')).toBe(true);
    expect(images[0].sources).toHaveLength(2);
  });
});

describe('source quotes and complete coverage', () => {
  it('validates product fact source and sources quotes without requiring external proof of user-provided facts', () => {
    const records = evidenceRecords([original('用户资料：产品长 100 毫米，自然木色。')], [], [], '用户说明：产品用于室内。');
    const bundle = { product_master: { facts: [
      { fact_id: 'F1', origin: 'user_document', text: '产品长度100毫米', source: { locator: records[0].id, quote: '产品长 100 毫米' }, evidence: [] },
      { fact_id: 'F2', origin: 'user_document', text: '自然木色', sources: [{ source_id: records[0].id, quote: '自然木色' }] },
      { fact_id: 'F3', origin: 'user_message', text: '产品用于室内' },
      { fact_id: 'F4', origin: 'agent_proposal', text: '拟增加场景建议', evidence: [] },
    ] } };
    expect(verifySourceQuotes(bundle, records).map(row => row.id)).toEqual(['F1', 'F2', 'F3']);
    bundle.product_master.facts[0].source.quote = '产品长 900 毫米';
    expect(() => verifySourceQuotes(bundle, records)).toThrow('事实来源引文');
  });

  it('accepts facts linked to a real user requirement and rejects missing or purely proposed source links', () => {
    const records = evidenceRecords([original('产品结构由用户提供。')]);
    const requirement = { requirement_id: 'R1', text: '产品结构由用户提供', origin: 'user_document', source: { locator: records[0].id, quote: '产品结构由用户提供' } };
    const bundle = { requirements: { requirements: [requirement] }, product_master: { facts: [{ fact_id: 'F1', origin: 'user_document', requirement_id: 'R1', text: requirement.text, evidence: [] }] } };
    expect(verifySourceQuotes(bundle, records).map(row => row.id)).toEqual(['R1', 'F1']);
    bundle.product_master.facts[0].requirement_id = 'missing';
    expect(() => verifySourceQuotes(bundle, records)).toThrow('未知需求');
    bundle.product_master.facts[0].requirement_id = 'R1'; requirement.origin = 'agent_proposal';
    expect(() => verifySourceQuotes(bundle, records)).toThrow('缺少可追溯来源');
  });

  it('resolves V6 evidence/evidence_ids via saved documents and images rather than fabricated IDs', () => {
    const image = { name: 'photo.png', path: 'inputs/photo.png', sha256: 'pixels', view_id: 'VIEW1' };
    const records = evidenceRecords([original('实际资料原句')], [{ source: 'photo.png', note: '图中结构为木色' }], [image]);
    const bundle = { product_master: {
      evidence_views: [{ view_id: 'V1', path: image.path, sha256: image.sha256 }],
      evidence_sources: [{ evidence_id: 'E1', path: 'inputs/original.txt', sha256: provenance.fileSha256, locator: provenance.locator }],
      facts: [{ fact_id: 'F1', origin: 'observation', evidence: ['V1'] }, { fact_id: 'F2', origin: 'user_document', evidence_ids: ['E1'] }, { fact_id: 'F3', sources: [records[0].id] }],
    } };
    const checks = verifySourceQuotes(bundle, records);
    expect(checks.map(row => row.id)).toEqual(['F1', 'F2', 'F3']);
    expect(checks.every(row => row.quoteVerified === false)).toBe(true);
    bundle.product_master.evidence_views[0].sha256 = 'invented';
    expect(() => verifySourceQuotes(bundle, records)).toThrow('未绑定已保存来源');
    bundle.product_master.evidence_views[0].sha256 = image.sha256;
    bundle.product_master.facts[1].evidence_ids = ['missing'];
    expect(() => verifySourceQuotes(bundle, records)).toThrow('未知来源');
  });

  it('accepts an exact original quote and rejects changed copy, missing sources and empty copy', () => {
    const records = evidenceRecords([original('准确文案：Original copy exactly；保留大小写。')]);
    const good = copyBundle(records[0], '准确文案：Original copy exactly；', 'Original copy exactly');
    expect(verifySourceQuotes(good, records)).toEqual([{ id: 'C1', source_id: records[0].id, source_ids: [records[0].id], quoteVerified: true, originalText: true }]);
    expect(() => verifySourceQuotes(copyBundle(records[0], 'Original copy exactly', 'original copy exactly'), records)).toThrow('准确文案');
    expect(() => verifySourceQuotes(copyBundle({ id: 'missing' }, 'Original copy exactly'), records)).toThrow('缺少有效来源');
    expect(() => verifySourceQuotes(copyBundle(records[0], 'Original copy exactly', ''), records)).toThrow('准确文案');
    expect(verifySourceQuotes({ copy_master: { entries: [{ copy_id: 'proposal', origin: 'agent_proposal', text: '明确新增提案' }] } }, records)).toEqual([]);
  });

  it('checks exact quotes across chunk and packet boundaries, including real 12000-character parent boundaries', () => {
    const text = 'x'.repeat(2393) + '跨分包准确文案 ABC 123' + 'y'.repeat(9580) + '跨父片段完整引文 END' + 'z'.repeat(15000);
    const rows = [original(text.slice(0, 12000)), original(text.slice(12000), { sourceId: 'file:1', locator: 'brief.txt 字符 12001–end', sourceStart: 12000 })];
    const records = evidenceRecords(rows);
    const quote = text.slice(11990, 12015), source = records.find(row => row.sourceStart <= 11990 && row.sourceEnd > 11990);
    const checks = verifySourceQuotes(copyBundle(source, quote), records);
    expect(checks[0].source_ids).toHaveLength(2);
    expect(checks[0].source_ids).toContain(records.find(row => row.sourceStart === 12000).id);
    const first = verifySourceQuotes(copyBundle(records[0], '跨分包准确文案 ABC 123'), records);
    expect(first[0].source_ids).toHaveLength(2);
    const packets = evidencePackets(records, 5500);
    expect(packets.length).toBeGreaterThan(2);
    expect(verifySourceQuotes(copyBundle(source, quote), packets.flatMap(packet => packet.records))).toEqual(checks);
  });

  it('never joins quotes across an offset gap, different folder, version or unrelated later source', () => {
    const a = original('aaaSTART', { sourceStart: 100 }), b = original('ENDbbb', { sourceStart: 108, sourceId: 'file:1', locator: 'next' });
    for (const changed of [{ sourceStart: 109 }, { folderId: 'other' }, { version: 'other' }]) {
      const records = evidenceRecords([a, { ...b, ...changed }]);
      expect(() => verifySourceQuotes(copyBundle(records[0], 'STARTEND'), records)).toThrow('来源引文');
    }
    const records = evidenceRecords([a, b]);
    expect(verifySourceQuotes(copyBundle(records[0], 'STARTEND'), records)[0].source_ids).toHaveLength(2);
    expect(() => verifySourceQuotes(copyBundle(records[0], 'ENDbbb'), records)).toThrow('来源引文');
  });

  it('does not fabricate original text accuracy for visual observations and mutates only after successful validation', () => {
    const records = evidenceRecords([], [{ ...provenance, note: '图上可能写着 Original copy' }], [{ name: provenance.locator, path: 'image.png' }]);
    const bundle = copyBundle(records[0], 'Original copy', 'Original copy');
    bundle.copy_master.entries.push({ copy_id: 'bad', text: 'bad', source: { locator: 'missing', quote: 'bad' } });
    expect(() => verifySourceQuotes(bundle, records)).toThrow();
    expect(bundle.copy_master.entries[0].status).toBe('confirmed');
    bundle.copy_master.entries.pop();
    expect(verifySourceQuotes(bundle, records)[0]).toMatchObject({ originalText: false, requiresVisualConfirmation: true });
    expect(bundle.copy_master.entries[0].status).toBe('proposed');
  });

  it('requires a handling record for every source and only accepts actually defined control IDs', () => {
    const records = evidenceRecords([original('事实一'), original('事实二', { folderId: 'other' })]);
    const bundle = { product_master: { facts: [{ fact_id: 'F1' }], references: [{ fact_id: 'not-defined' }] }, requirements: { requirements: [{ requirement_id: 'R1' }] }, copy_master: { entries: [{ copy_id: 'C1' }] } };
    const coverage = [{ source_id: records[0].id, record_ids: ['F1', 'R1', 'C1'], reason: '已提取' }, { source_id: records[1].id, record_ids: [], reason: '原始定位索引，仅用于追溯' }];
    expect(() => verifyEvidenceCoverage(records, coverage, bundle)).not.toThrow();
    expect(() => verifyEvidenceCoverage(records, coverage.slice(0, 1), bundle)).toThrow('尚未处理');
    expect(() => verifyEvidenceCoverage(records, [{ ...coverage[0], source_id: 'missing' }], bundle)).toThrow('未知来源');
    expect(() => verifyEvidenceCoverage(records, [{ ...coverage[0], record_ids: ['not-defined'] }, coverage[1]], bundle)).toThrow('不存在');
    expect(() => verifyEvidenceCoverage(records, [{ ...coverage[0], reason: ' ' }, coverage[1]], bundle)).toThrow('缺少处理说明');
  });
});

it('exposes only declared role dependencies and keeps unrelated controls out of unknown roles', () => {
  const controls = Object.fromEntries(['policy', 'product_master', 'requirements', 'copy_master', 'research', 'aesthetics', 'directions', 'typography', 'plan', 'cast_presence', 'scene_truth', 'physical_logic', 'prompt_source', 'revision_ledger', 'private_unrelated'].map(key => [key, { key }]));
  const before = hash(controls);
  expect(Object.keys(roleContext('requirements', controls))).toEqual(['policy', 'product_master']);
  expect(Object.keys(roleContext('typography', controls))).toEqual(['policy', 'copy_master', 'directions']);
  expect(Object.keys(roleContext('prompt_source', controls))).toEqual(['policy', 'product_master', 'requirements', 'copy_master', 'research', 'aesthetics', 'directions', 'typography', 'plan', 'cast_presence', 'scene_truth', 'physical_logic']);
  expect(roleContext('unrecognized', controls)).toEqual({ policy: controls.policy });
  expect(hash(controls)).toBe(before);
});

it('keeps style references visibly separate and refuses them as product identity',async()=>{const {assertProductReferenceRoles}=await import('../desktop/evidence-package.cjs');const style={view_id:'STYLE',name:'参考图',sha256:'reference-hash',path:'reference.png',materialRole:'reference'};const product={view_id:'PRODUCT',name:'产品图',sha256:'product-hash',path:'product.png',materialRole:'product'};const images=mergeImageSources([style,product]);const records=evidenceRecords([],[{source:'参考图',note:'可借鉴侧光与排版'}],images);expect(records[0].image.materialRole).toBe('reference');expect(()=>assertProductReferenceRoles(images,{evidence_views:[{sha256:'reference-hash'}]})).toThrow('不能充当产品身份');expect(()=>assertProductReferenceRoles(images,{evidence_views:[{sha256:'product-hash'}]})).not.toThrow();expect(mergeImageSources([style,{...style,materialRole:'product'}])[0].materialRole).toBe('product');});
