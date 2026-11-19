import { describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { makeProject } from './data';
import { approvedWorkAsset, blockProductionWork, inheritProductionBinding, productionScope, productionSummary, productionWorks, reviewWork, workCandidates } from './productionPlan';
import { createProjectCopy } from './projectMode';
import { buildProductionDelivery } from './productionDelivery';
import { draftRequirements, documentVersion, mergeRequirements } from './requirementDraft';
import { mergeSharedPatch } from './projectSharedPatch';
import { createProjectExport, recoverState, validateImportedProject } from './utils';
import type { Asset, DocumentAsset, Project, Requirement } from './types';

const requirement = (id: string, patch: Partial<Requirement> = {}): Requirement => ({ id, title: id, copy: 'Exact copy', description: '保留产品结构', size: '1200 × 1200', confirmed: true, ...patch });
const fixture = (): Project => ({ ...makeProject('HOMRELEXA', 'fine'), requirements: [
  requirement('主图', { copy: '', textless: true, shareAcrossLanguages: true }), requirement('副图1'), requirement('副图2'),
].map(row => ({ ...row, ...(row.textless ? {} : { languageCopy: { English: 'Exact copy', Deutsch: 'Genauer Text' } }), colors: ['白', '灰', '棕', '黑'], languages: ['English', 'Deutsch'] })) });
const candidate = (id = 'A', patch: Partial<Asset> = {}): Asset => ({ id, name: id, url: 'data:image/png;base64,YQ==', width: 1200, height: 1200, version: 1, status: 'pending', origin: 'canvas', createdAt: new Date().toISOString(), ...patch });

describe('production scope and approvals', () => {
  it('counts 20 independent images and 24 file positions without generating duplicate textless images', () => {
    expect(productionSummary(fixture())).toMatchObject({ independent: 20, placements: 24, estimatedCalls: 20, approved: 0 });
    const project = fixture(); project.requirements[0].shareAcrossLanguages = false;
    expect(productionSummary(project).independent).toBe(24);
    project.requirements[0].shareAcrossLanguages = true; project.requirements[0].copy = 'Still has text';
    expect(productionSummary(project).independent).toBe(24);
  });
  it('preserves the approved version while edits add candidates; adopting and withdrawing are append-only', () => {
    let project = fixture(); const work = productionWorks(project)[0];
    project.assets = [candidate('A', { productionBinding: { key: work.key, specification: work.specification } })];
    project = { ...project, ...reviewWork(project, work.key, 'A', 'approved') };
    project.assets.push(candidate('B', { parentId: 'A', version: 2 }));
    expect(workCandidates(project, work)).toHaveLength(2);
    expect(approvedWorkAsset(project, work)?.id).toBe('A');
    project = { ...project, ...reviewWork(project, work.key, 'B', 'approved') };
    expect(approvedWorkAsset(project, work)?.id).toBe('B');
    project = { ...project, ...reviewWork(project, work.key, 'A', 'approved', '恢复旧版') };
    expect(approvedWorkAsset(project, work)?.id).toBe('A');
    project = { ...project, ...reviewWork(project, work.key, 'A', 'withdrawn') };
    expect(approvedWorkAsset(project, work)).toBeUndefined(); expect(project.productionReviews).toHaveLength(4);
  });
  it('invalidates only changed specifications and rejects demos, originals and wrong dimensions', () => {
    let project = fixture(); const works = productionWorks(project);
    project.assets = works.slice(0, 6).map((work, index) => candidate(String(index), { productionBinding: { key: work.key, specification: work.specification } }));
    for (const [index, work] of works.slice(0, 6).entries()) project = { ...project, ...reviewWork(project, work.key, String(index), 'approved') };
    project.requirements[0] = { ...project.requirements[0], description: '只修改主图要求' };
    expect(productionSummary(project).approved).toBe(2);
    for (const invalid of [candidate('invalid', { origin: 'demo' }), candidate('invalid', { status: 'source' }), candidate('invalid', { width: 800 })]) {
      expect(() => reviewWork({ ...project, assets: [invalid] }, works[4].key, 'invalid', 'approved')).toThrow();
    }
  });
  it('requires recheck only for requirements that reference an updated source', () => {
    const doc: DocumentAsset = { id: 'doc', name: '图需.xlsx', type: '', size: 10, status: 'parsed', content: 'v1' };
    const project = fixture(); project.documents = [doc];
    project.requirements[1].sources = [{ documentId: doc.id, version: documentVersion(doc), location: '工作表 图需 · A2', quote: 'v1' }];
    expect(productionSummary(project).blocked).toBe(0);
    project.documents = [{ ...doc, content: 'v2' }];
    expect(productionSummary(project).blocked).toBe(8);
  });
  it('blocks only the selected color and language and retains its resolution history', () => {
    let project = fixture(); const selected = productionWorks(project).find(work => work.color === '灰' && work.languages[0] === 'Deutsch')!;
    project = { ...project, ...blockProductionWork(project, selected.key, '灰色材质参考待补充') };
    expect(productionSummary(project)).toMatchObject({ blocked: 1, estimatedCalls: 19 });
    expect(productionScope(project).works.find(work => work.key === selected.key)?.blocked).toEqual(['灰色材质参考待补充']);
    project = { ...project, ...blockProductionWork(project, selected.key, '') };
    expect(productionSummary(project).blocked).toBe(0); expect(project.productionBlocks).toHaveLength(2);
  });
  it('limits missing and changed translations to the affected language', () => {
    let project = fixture(); project.requirements = [project.requirements[1]];
    const works = productionWorks(project); project.assets = works.map((_, index) => candidate(String(index)));
    for (let i = 0; i < works.length; i++) project = { ...project, ...reviewWork(project, works[i].key, String(i), 'approved') };
    project.requirements[0].languageCopy = { English: 'Exact copy' };
    expect(productionSummary(project)).toMatchObject({ blocked: 4, approved: 4 });
    project.requirements[0].languageCopy.Deutsch = 'Geänderter Text';
    expect(productionSummary(project)).toMatchObject({ blocked: 0, approved: 4 });
  });
  it('keeps document versions and approved work valid through portable export, and remaps sources in project copies', () => {
    let project = fixture(); const doc: DocumentAsset = { id: 'source', name: 'requirements.xlsx', size: 50, type: '', status: 'parsed', content: '原文', folderSource: { folderId: 'folder', folderName: '资料', path: 'requirements.xlsx', version: 'v1', importedAt: new Date().toISOString() } };
    project.documents = [doc]; project.requirements[0].sources = [{ documentId: 'source', version: 'v1', location: '图需 A2', quote: '原文' }];
    const work = productionWorks(project)[0]; project.assets = [candidate()]; project = { ...project, ...reviewWork(project, work.key, 'A', 'approved') };
    const restored = validateImportedProject(createProjectExport(project));
    expect(productionSummary(restored)).toMatchObject({ blocked: 0, approved: 1 });
    expect(restored.documents[0].folderSource).toBeUndefined();
    const copy = createProjectCopy(project, 'workbench');
    expect(copy.requirements[0].sources?.[0].documentId).toBe(copy.documents[0].id);
    expect(copy.productionReviews).toBeUndefined();
  });
  it('rejects malformed optional production records at import before rendering the work list', () => {
    for (const patch of [{ productionReviews: {} }, { requirements: [requirement('bad', { colors: [1] as any })] }, { documents: [{ id: 'd', name: 'bad', type: '', size: 1, status: 'parsed', reading: { state: 'ready', version: 'v1', locations: null, warnings: [] } }] }]) {
      expect(() => validateImportedProject({ format: 'twin-stars-project', version: 1, project: { ...fixture(), ...patch } })).toThrow();
    }
  });
  it('does not invalidate an explicitly shared image when adding a delivery language', () => {
    let project = fixture(); project.requirements = [requirement('无字', { copy: '', textless: true, shareAcrossLanguages: true, languages: ['English'] })];
    const work = productionWorks(project)[0]; project.assets = [candidate()]; project = { ...project, ...reviewWork(project, work.key, 'A', 'approved') };
    project.requirements[0] = { ...project.requirements[0], languages: ['English', 'Deutsch'] };
    expect(productionSummary(project)).toMatchObject({ independent: 1, placements: 2, approved: 1 });
  });
  it('keeps parallel approvals and requirements without overwriting another session', () => {
    const base = fixture(); base.assets = [candidate()];
    const work = productionWorks(base)[0]; const patch = reviewWork(base, work.key, 'A', 'approved');
    const current = { ...base, ...reviewWork(base, productionWorks(base)[1].key, 'A', 'approved') };
    expect(mergeSharedPatch(current, patch, base).productionReviews).toHaveLength(2);
    expect(inheritProductionBinding({ ...base, assets: [candidate('A', { productionBinding: { key: 'a', specification: 'v' } }), candidate('B', { productionBinding: { key: 'b', specification: 'v' } })] }, ['A', 'B'])).toBeUndefined();
  });
  it('exports only approved originals and lists every missing item, including read failures', async () => {
    let project = fixture(); const works = productionWorks(project);
    project.assets = works.slice(0, 6).map((_, index) => candidate(String(index)));
    for (let i = 0; i < 6; i++) project = { ...project, ...reviewWork(project, works[i].key, String(i), 'approved') };
    const reader = vi.fn(async (asset: Asset) => { if (asset.id === '5') throw new Error('原图读取失败'); return { bytes: new Uint8Array([1, 2, 3]), extension: 'png' }; });
    const result = await buildProductionDelivery(project, reader);
    expect(result.report).toMatchObject({ required: 20, delivered: 5, placements: 9 });
    const files = unzipSync(result.archive);
    expect(Object.keys(files).filter(path => path.endsWith('.png'))).toHaveLength(9);
    expect(JSON.parse(strFromU8(files['交付清单.json'])).items.filter((row: { status: string }) => row.status === 'missing')).toHaveLength(15);
    expect(reader).toHaveBeenCalledTimes(6);
  });
  it('keeps old project data and approvals portable, but imported or recovered entry commands cannot auto-run', () => {
    const project = fixture(); project.entryRequest = { id: 'entry', text: '开始生图', intent: 'single' };
    expect(validateImportedProject(createProjectExport(project)).entryRequest).toBeUndefined();
    expect(recoverState({ projects: [project] } as any).projects[0].entryRequest).toBeUndefined();
  });
});

describe('requirements are editable drafts', () => {
  const options = { mode: 'document' as const, resolution: '2K', language: 'English' };
  it('keeps three paragraphs describing one image together and only splits lines when explicitly selected', () => {
    const text = '奶白色椅子\n\n背景为客厅\n\n左侧放标题';
    expect(draftRequirements(text, options)).toHaveLength(1);
    expect(draftRequirements(text, { ...options, mode: 'lines' })).toHaveLength(3);
    expect(draftRequirements('图1：主图\n无字\n图2：细节\n保留缝线', options)).toHaveLength(2);
  });
  it('merges selected requirements in order, preserves provenance, and resets confirmation', () => {
    const rows = [requirement('a'), requirement('b'), requirement('c')];
    const result = mergeRequirements(rows, ['a', 'c']);
    expect(result.map(row => row.id)).toEqual(['a', 'b']); expect(result[0].confirmed).toBe(false); expect(rows[0].confirmed).toBe(true);
  });
  it('carries worksheet and cell provenance from the shared reader into editable image requirements', () => {
    const document: DocumentAsset = { id: 'doc', name: '图需.xlsx', size: 1, type: '', status: 'parsed', content: '图1：主图\n奶白椅子', reading: { state: 'ready', version: 'v1', warnings: [], locations: [{ label: '工作表 图需 · A2:B2', text: '奶白椅子' }] } };
    expect(draftRequirements(document.content!, { ...options, document })[0].sources?.[0]).toMatchObject({ documentId: 'doc', version: 'v1', location: '工作表 图需 · A2:B2' });
  });
  it('does not present edited draft text as a verbatim document quote', () => {
    const document: DocumentAsset = { id: 'doc', name: '图需.txt', size: 1, type: '', status: 'parsed', content: '图1：奶白色' };
    const source = draftRequirements('图1：修改为灰色', { ...options, document })[0].sources![0];
    expect(source.quote).toBe(''); expect(source.location).toContain('非逐字引用');
  });
});
