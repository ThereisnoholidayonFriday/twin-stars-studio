const path = require('node:path');
const crypto = require('node:crypto');
const { atomic, read, hash } = require('./service-storage.cjs');
const { boundedMap } = require('./bounded-work.cjs');

// Persist actual review responses before committing them. Resuming the same
// scope/image/epoch/reviewer reuses only this session, never a creator report.
async function reviewSession({ root, identity, assetIds, inspectAsset, recordAsset, inspectSet, recordFinal, check = () => {}, concurrency = 1 }) {
  const file = path.join(root, 'checkpoints', 'final-review-' + hash(identity) + '.json');
  const session = await read(file, { id: crypto.randomUUID(), reports: {}, observations: {}, setReview: null });
  await atomic(file, session);
  await boundedMap(assetIds, concurrency, async aid => {
    check();
    if (!session.reports[aid]) {
      session.reports[aid] = await inspectAsset(aid, session.id);
      await atomic(file, session);
    }
    // The control journal handles a completed commit followed by a process exit.
    await recordAsset(session.reports[aid]);
  }, check);
  check();
  if (!session.setReview) {
    session.setReview = await inspectSet(session.id, async (key, inspect) => {
      check();
      if (!Object.hasOwn(session.observations, key)) { session.observations[key] = await inspect(); await atomic(file, session); }
      return session.observations[key];
    });
    await atomic(file, session);
  }
  check();
  await recordFinal({ assets: Object.values(session.reports), set_review: session.setReview });
  return session.setReview;
}
module.exports = { reviewSession };
