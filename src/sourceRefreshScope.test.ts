import { expect, it } from 'vitest';
import { sourceRefreshScope, sameSourceRefreshScope } from './sourceRefreshScope';
import type { Project } from './types';

it('invalidates changed source bytes, documents and settings without serializing image data', () => {
  const project = { id: 'P', assets: [{ id: 'source', url: 'data:image/png;base64,' + 'A'.repeat(100000), origin: 'import' }], documents: [{ id: 'doc', content: 'original' }] } as unknown as Project;
  const scope = sourceRefreshScope(project, []);
  expect(scope.metadata.length).toBeLessThan(1000);
  expect(sameSourceRefreshScope(scope, sourceRefreshScope({ ...project, assets: [...project.assets, { id: 'generated', origin: 'workbench' } as any] }, []))).toBe(true);
  expect(sameSourceRefreshScope(scope, sourceRefreshScope({ ...project, assets: [{ ...project.assets[0], url: project.assets[0].url + 'B' }] }, []))).toBe(false);
  expect(sameSourceRefreshScope(scope, sourceRefreshScope({ ...project, documents: [{ ...project.documents![0], content: 'changed' }] }, []))).toBe(false);
  expect(sameSourceRefreshScope(scope, sourceRefreshScope({ ...project, grade: 'S' }, []))).toBe(false);
});
