import { it, expect } from 'vitest';
import { normalizeLovartResult } from '../desktop/lovart-adapter.cjs';
it('records actual mapped Lovart result metadata without inventing completed status or model', () => {
  const pending = normalizeLovartResult({ structuredContent: { task_id: 'actual-123', status: 'pending' } }, {});
  expect(pending.taskId).toBe('actual-123'); expect(pending.images).toEqual([]); expect(pending.lovartResult.model).toBeUndefined();
  const raw = { structuredContent: { data: { id: 'actual-124', state: 'completed', image: 'https://example.com/image.png', project: 'P42', model: 'vertex/nano-banana-2-1', resolution: '2K', url: 'https://example.com/artifact' } } };
  const result = normalizeLovartResult(raw, { resultPaths: { task_id: 'data.id', status: 'data.state', image_url: 'data.image', project_id: 'data.project', model: 'data.model', resolution: 'data.resolution', url: 'data.url' } });
  expect(result.raw).toBe(raw); expect(result.images).toEqual(['https://example.com/image.png']); expect(result.lovartResult.project_id).toBe('P42');
});
