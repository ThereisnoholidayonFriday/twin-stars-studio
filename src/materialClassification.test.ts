import { expect, it } from 'vitest';
import { materialCategory, effectiveMaterialRole } from './materialClassification';
import type { DocumentAsset } from './types';
const doc = (name: string): DocumentAsset => ({ id:name, name, size:1, type:'text/plain', status:'parsed' });
it('classifies local file paths and embedded pictures without model requests', () => {
  for (const [name, category] of [['产品/白底.png','product'],['图需文档/HY21.xlsx','requirements'],['产品/参考/场景.jpg','reference'],['培训/说明.pptx','other'],['a98f.zip','other']] as const) {
    const item = { ...doc(name), relativePath: name };
    expect(materialCategory(item)).toBe(category);
    expect(materialCategory({...item, name:'嵌入图片17', folderSource:{folderId:'f',folderName:'项目',path:name,version:'v',importedAt:''}})).toBe(category);
  }
});
it('respects manual roles and does not turn generated works into product evidence', () => {
  expect(effectiveMaterialRole({...doc('产品.png'),materialRole:'reference'})).toBe('reference');
  expect(materialCategory({...doc('图需.xlsx'),materialRole:'custom'})).toBe('other');
  expect(effectiveMaterialRole({...doc('产品.png'),url:'x',origin:'canvas',generatedByModelId:'m'} as any)).toBeUndefined();
});
