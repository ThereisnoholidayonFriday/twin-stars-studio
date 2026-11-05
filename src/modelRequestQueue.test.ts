import { expect, it } from "vitest";
import { acquireModelSlot } from "./modelRequestQueue";
it("shares a limit across callers and releases once", async () => {
  const first = await acquireModelSlot("same", 1);
  let started = false;
  const next = acquireModelSlot("same", 1).then((release) => {
    started = true;
    return release;
  });
  await Promise.resolve();
  expect(started).toBe(false);
  first();
  first();
  const release = await next;
  expect(started).toBe(true);
  release();
});
it("cancels a queued job without taking a slot or interrupting the active job", async () => {
  const first = await acquireModelSlot("cancel", 1);
  const abort = new AbortController();
  const queued = acquireModelSlot("cancel", 1, abort.signal);
  abort.abort();
  await expect(queued).rejects.toMatchObject({ name: "AbortError" });
  first();
  (await acquireModelSlot("cancel", 1))();
});
it("independent members do not block one another", async () => {
  const a = await acquireModelSlot("a", 1);
  const b = await acquireModelSlot("b", 1);
  b();
  a();
});
it("honors multiple slots and rejects pre-aborted work", async () => {
  const a = await acquireModelSlot("parallel", 2),
    b = await acquireModelSlot("parallel", 2);
  let started = false;
  const c = acquireModelSlot("parallel", 2).then((release) => {
    started = true;
    return release;
  });
  await Promise.resolve();
  expect(started).toBe(false);
  b();
  (await c)();
  a();
  const abort = new AbortController();
  abort.abort();
  expect(() => acquireModelSlot("aborted", 1, abort.signal)).toThrow();
});
