import { expect, it } from 'vitest';
import { assignCoordinator, coordinatorOverview } from '../desktop/project-coordinator.cjs';
const analyst = { id: 'a', name: '分析', baseUrl: 'https://test.invalid', modelId: 'text', capabilities: ['text'], category: 'reasoning' };
const vision = { ...analyst, id: 'v', capabilities: ['text', 'vision'] };
const image = { ...analyst, id: 'i', category: 'image', capabilities: ['image', 'edit'] };
const external = { ...vision, id: 'outside' };
const project = { participantModelIds: ['a', 'v', 'i'], nodes: [] };
it('uses saved default chat and image models before automatic capability fallback', () => {
  const secondImage = { ...image, id: 'i2' };
  const settings = assignCoordinator({ ...project, participantModelIds: ['a', 'v', 'i', 'i2'], activeChatModelId: 'v', generationModelId: 'i2' }, [analyst, vision, image, secondImage]).settings;
  expect(settings).toMatchObject({ analysisModelId: 'v', visionModelId: 'v', reviewModelId: 'v', imageModelId: 'i2' });
});
it('assigns project-only models and isolates saved role choices from global defaults', () => {
  const result = assignCoordinator(project, [external, analyst, vision, image], { analysisModelId: 'outside', webMode: 'auto' });
  expect(result.settings).toEqual({ analysisModelId: 'a', visionModelId: 'v', reviewModelId: 'v', imageModelId: 'i', webMode: 'auto' });
  expect(result.models.map(m => m.id)).not.toContain('outside');
  expect(assignCoordinator({ ...project, coordinator: { analysisModelId: 'v' } }, [analyst, vision, image]).settings.analysisModelId).toBe('v');
});
it('does not silently replace missing explicit members or run without reference-image capability', () => {
  expect(() => assignCoordinator({ ...project, coordinator: { reviewModelId: 'outside' } }, [analyst, vision, image, external])).toThrow('独立终检');
  expect(() => assignCoordinator(project, [analyst, vision, { ...image, capabilities: ['image'] }])).toThrow('图片生成与修正');
  expect(() => assignCoordinator({ participantModelIds: [] }, [analyst, vision, image])).toThrow('推理与策划');
});
it('can assign every role to a declared multi-capability model without category exclusions', () => {
  const multi = { ...image, capabilities: ['text', 'vision', 'image', 'edit', 'mask'] };
  const result = assignCoordinator({ participantModelIds: ['i'] }, [multi]);
  expect(result.settings).toEqual({ analysisModelId: 'i', visionModelId: 'i', imageModelId: 'i', reviewModelId: 'i' });
  expect(() => assignCoordinator({ participantModelIds: ['a', 'i'] }, [{ ...analyst, capabilities: [] }, image])).toThrow('推理与策划');
});
it('reports only independent reviews of current image hashes as passing', () => {
  const job = { prompt: 'goal', models: [vision], settings: { visionModelId: 'v' }, input: {}, evidenceImages: [] };
  const snapshot = { controls: {}, state: { approvals: { production: { asset_ids: ['a'] } }, attempts: [{ attempt_id: 'new', image: { sha256: 'new' }, producer_id: 'creator' }], selected_candidates: { a: 'new' }, reviews: { a: { passed: true, reviewer_id: 'reviewer', attempt_id: 'new', image: { sha256: 'old' } } } } };
  expect(coordinatorOverview(job, snapshot).reviewedAssets).toBe(0);
  snapshot.state.reviews.a.image.sha256 = 'new';
  expect(coordinatorOverview(job, snapshot).reviewedAssets).toBe(1);
  snapshot.state.reviews.a.reviewer_id = 'creator';
  expect(coordinatorOverview(job, snapshot).reviewedAssets).toBe(0);
});
