import { expect, it, vi } from "vitest";
import { createLatestWriter } from "./latestWriter";

it("serializes saves, coalesces intermediate snapshots and waits for durable completion", async () => {
  const completions: (() => void)[] = [];
  const write = vi.fn(
    (_state: string) =>
      new Promise<void>((resolve) => completions.push(resolve)),
  );
  const save = createLatestWriter(write);
  const first = save("first");
  const secondDone = vi.fn();
  const second = save("second").then(secondDone);
  const last = save("latest");
  expect(write.mock.calls).toEqual([["first"]]);
  completions.shift()!();
  await first;
  expect(write.mock.calls).toEqual([["first"], ["latest"]]);
  expect(secondDone).not.toHaveBeenCalled();
  completions.shift()!();
  await Promise.all([second, last]);
  expect(secondDone).toHaveBeenCalledOnce();
  await save("latest");
  expect(write).toHaveBeenCalledTimes(2);
});

it("retries after a failed save and continues the queue", async () => {
  const error = new Error("disk full");
  const write = vi
    .fn<(state: string) => Promise<void>>()
    .mockRejectedValueOnce(error)
    .mockResolvedValue(undefined);
  const save = createLatestWriter(write);
  const failure = expect(save("first")).rejects.toThrow("disk full");
  const later = save("second");
  await failure;
  await later;
  await save("first");
  expect(write.mock.calls).toEqual([["first"], ["second"], ["first"]]);
});

it("rejects every coalesced caller if their write fails", async () => {
  let release!: () => void;
  const write = vi
    .fn<(state: string) => Promise<void>>()
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    )
    .mockRejectedValueOnce(new Error("aborted"))
    .mockResolvedValue(undefined);
  const save = createLatestWriter(write);
  const first = save("first");
  const second = expect(save("second")).rejects.toThrow("aborted");
  const latest = expect(save("latest")).rejects.toThrow("aborted");
  release();
  await Promise.all([first, second, latest]);
  await save("latest");
  expect(write.mock.calls).toEqual([["first"], ["latest"], ["latest"]]);
});
