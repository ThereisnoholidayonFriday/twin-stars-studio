import { expect, it } from "vitest";
import { composerPosition } from "./composerPosition";
it("tracks the node center and bottom while preserving screen-space panel size", () => {
  const stage = { width: 1400, height: 1000 }, panel = { width: 720, height: 250 };
  const anchor = { x: 500, y: 100, width: 280, height: 260 };
  expect(composerPosition(stage, panel, anchor)).toEqual({ left: 280, top: 374 });
  expect(composerPosition(stage, panel, { ...anchor, x: 600, y: 150 })).toEqual({ left: 380, top: 424 });
});
it("moves above bottom-edge nodes and clamps offscreen nodes within the available canvas", () => {
  const stage = { width: 900, height: 700 }, panel = { width: 720, height: 250 };
  expect(composerPosition(stage, panel, { x: 700, y: 600, width: 250, height: 180 })).toEqual({ left: 166, top: 336 });
  expect(composerPosition(stage, panel, { x: -400, y: -500, width: 280, height: 200 })).toEqual({ left: 14, top: 14 });
});
