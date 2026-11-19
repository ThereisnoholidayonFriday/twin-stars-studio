import { it, expect } from 'vitest';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { runFailure } from '../desktop/run-failure.cjs';
it.each([500, 502, 503])('does not duplicate remote completion after gateway HTTP %s', async httpStatus => {
  let remoteCompletions = 0;
  const client = createStudioModels({ list: async () => [] }, async () => {
    remoteCompletions++;
    return { ok: false, error: 'response lost after upstream completed', httpStatus, errorCategory: 'provider' };
  });
  const error = await client.text({ id: 'fake', baseUrl: 'https://example.invalid', modelId: 'fake' }, 'fixture').catch(error => error);
  expect(remoteCompletions).toBe(1);
  expect(runFailure(error)).toMatchObject({ kind: 'model_unknown', recovery: 'review-request' });
});
