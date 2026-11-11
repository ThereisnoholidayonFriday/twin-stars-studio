// Wait for already submitted work before surfacing a failure. Never start more
// work after one lane fails; callers own durable checkpoints and cancellation.
async function boundedMap(items, concurrency, work, check = () => {}) {
  const output = new Array(items.length);
  let next = 0, failure;
  await Promise.all(Array.from({ length: Math.min(items.length, Math.max(1, Math.min(8, Number(concurrency) || 1))) }, async () => {
    while (!failure) {
      const index = next++;
      if (index >= items.length) return;
      try { await check(); output[index] = await work(items[index], index); }
      catch (error) { failure ||= error; }
    }
  }));
  if (failure) throw failure;
  return output;
}
const modelConcurrency = (model, maximum = 3) => Math.max(1, Math.min(maximum, Number(model?.concurrency) || 1));
module.exports = { boundedMap, modelConcurrency };
