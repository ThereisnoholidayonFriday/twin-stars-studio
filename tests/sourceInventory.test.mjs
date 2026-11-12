import { expect, it } from 'vitest';
import { sourceInventory, sourceInventoryInstruction } from '../desktop/source-inventory.cjs';
import { inferMaterialRole } from '../server/materialRole.mjs';

it('keeps a global inventory across text-first and image-later packets, without inventing observations', () => {
  const packets = [
    { records: [{ source: '图需文档/a.xlsx', kind: 'original_text', text: '原文' }] },
    { records: [{ source: '白底图/01.jpg', kind: 'visual_observation', image: { sha256: 'a', materialRole: 'product' } }] },
    { records: [{ source: '白底图/01.jpg', kind: 'visual_observation', image: { sha256: 'a', materialRole: 'product' } }, { source: '白底图/参考.jpg', kind: 'visual_observation', image: { sha256: 'b', materialRole: 'reference' } }] },
  ];
  expect(sourceInventory(packets)).toEqual([
    { role: 'requirements', records: 1, images: 0, packets: [1] },
    { role: 'product', records: 2, images: 1, packets: [2, 3] },
    { role: 'reference', records: 1, images: 1, packets: [3] },
  ]);
  const prompt = sourceInventoryInstruction(packets);
  expect(prompt).toContain('分包不等于资料缺失');
  expect(prompt).toContain('同一测量口径');
  expect(prompt).not.toContain('原文');
});

it.each([['白底图\\001.jpg', 'product'], ['图需文档/a.xlsx', 'requirements'], ['产品/参考/场景.jpg', 'reference'], ['竞品店铺/links.txt', 'reference'], ['字体/a.otf', undefined]])('uses the same catalogue rules in frontend and backend: %s', (path, role) => {
  expect(inferMaterialRole(path)).toBe(role);
});
