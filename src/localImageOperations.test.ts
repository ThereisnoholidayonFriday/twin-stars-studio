import { describe, expect, it, vi } from "vitest";
import {
  isLocalImageOperation,
  planLocalImageOperation,
  runLocalImageOperation,
} from "./localImageOperations";
import type { LocalImageEnvironment } from "./localImageOperations";

describe("local image geometry", () => {
  it("crops a landscape photo centrally and honors an explicit edge anchor", () => {
    const [center] = planLocalImageOperation(
      "crop",
      { width: 1200, height: 800 },
      { ratio: "1:1" },
    );
    expect(center).toMatchObject({
      width: 800,
      height: 800,
      sourceRect: { x: 200, y: 0, width: 800, height: 800 },
    });
    const [edge] = planLocalImageOperation(
      "crop",
      { width: 1200, height: 800 },
      { ratio: "1:1", centerX: 100 },
    );
    expect(edge.sourceRect.x).toBe(400);
  });
  it("rotates full rectangular images without trimming either axis", () => {
    expect(
      planLocalImageOperation(
        "rotate",
        { width: 1200, height: 800 },
        { degrees: "90" },
      )[0],
    ).toMatchObject({
      width: 800,
      height: 1200,
      rotation: 90,
      destinationRect: { x: -600, y: -400, width: 1200, height: 800 },
    });
    expect(
      planLocalImageOperation(
        "rotate",
        { width: 1200, height: 800 },
        { degrees: "180" },
      )[0],
    ).toMatchObject({ width: 1200, height: 800, rotation: 180 });
    expect(
      planLocalImageOperation(
        "rotate",
        { width: 1200, height: 800 },
        { degrees: "270" },
      )[0],
    ).toMatchObject({ width: 800, height: 1200, rotation: 270 });
  });
  it("partitions odd-sized images with no missing or overlapping source pixels", () => {
    for (const grid of ["2x2", "3x3", "2x3"]) {
      const plans = planLocalImageOperation(
        "split",
        { width: 7, height: 5 },
        { grid },
      );
      const coverage = new Array(35).fill(0);
      for (const frame of plans)
        for (
          let y = frame.sourceRect.y;
          y < frame.sourceRect.y + frame.height;
          y++
        )
          for (
            let x = frame.sourceRect.x;
            x < frame.sourceRect.x + frame.width;
            x++
          )
            coverage[y * 7 + x]++;
      expect(
        coverage.every((count) => count === 1),
        grid,
      ).toBe(true);
      expect(
        plans.reduce((area, frame) => area + frame.width * frame.height, 0),
      ).toBe(35);
    }
  });
  it("labels interpolation honestly and rejects impossible or excessive canvas allocations", () => {
    const [enlarged] = planLocalImageOperation(
      "upscale",
      { width: 300, height: 200 },
      { factor: "3" },
    );
    expect(enlarged).toMatchObject({ width: 900, height: 600 });
    expect(enlarged.notice).toContain("非AI增强");
    expect(() =>
      planLocalImageOperation(
        "upscale",
        { width: 5000, height: 5000 },
        { factor: "4" },
      ),
    ).toThrow();
    expect(() =>
      planLocalImageOperation(
        "split",
        { width: 1, height: 1 },
        { grid: "3x3" },
      ),
    ).toThrow();
    expect(() =>
      planLocalImageOperation(
        "rotate",
        { width: 20, height: 10 },
        { degrees: "45" },
      ),
    ).toThrow();
  });
  it("distinguishes contain/cover/stretch geometry and transparent expansion", () => {
    const size = { width: 1200, height: 800 },
      target = { width: 600, height: 600 };
    expect(
      planLocalImageOperation("resize", size, { fit: "contain" }, target)[0]
        .destinationRect,
    ).toEqual({ x: 0, y: 100, width: 600, height: 400 });
    expect(
      planLocalImageOperation("resize", size, { fit: "cover" }, target)[0]
        .sourceRect,
    ).toEqual({ x: 200, y: 0, width: 800, height: 800 });
    const [expanded] = planLocalImageOperation(
      "outpaint",
      { width: 100, height: 80 },
      { method: "solid", fill: "white", expandPercent: 50 },
    );
    expect(expanded).toMatchObject({
      width: 150,
      height: 120,
      background: "#ffffff",
      destinationRect: { x: 25, y: 20, width: 100, height: 80 },
    });
    expect(expanded.notice).toContain("不是AI补画");
    expect(() =>
      planLocalImageOperation(
        "outpaint",
        size,
        {},
        { width: 500, height: 500 },
      ),
    ).toThrow();
    expect(isLocalImageOperation("outpaint", { method: "ai" })).toBe(false);
  });
});

function fakeEnvironment(width = 7, height = 5) {
  const contexts: Array<Record<string, any>> = [];
  const canvasSizes: Array<{ width: number; height: number }> = [];
  const environment: LocalImageEnvironment = {
    loadImage: vi.fn(async () => ({
      image: {} as CanvasImageSource,
      width,
      height,
    })),
    createCanvas: (canvasWidth, canvasHeight) => {
      canvasSizes.push({ width: canvasWidth, height: canvasHeight });
      const context = {
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        drawImage: vi.fn(),
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "",
        fillStyle: "",
      };
      contexts.push(context);
      return {
        width: canvasWidth,
        height: canvasHeight,
        getContext: () => context,
        toDataURL: () => "data:image/png;base64,test",
      } as unknown as HTMLCanvasElement;
    },
  };
  return { environment, contexts, canvasSizes };
}

describe("browser raster operation adapter", () => {
  it("applies color controls to actual pixels without resizing or uploading the image", async () => {
    const { environment, contexts } = fakeEnvironment(100, 60);
    const results = await runLocalImageOperation(
      {
        operation: "color-adjust",
        source: { url: "source.png" },
        params: { brightness: 120, contrast: 90, saturation: 0 },
      },
      environment,
    );
    expect((contexts[0] as unknown as CanvasRenderingContext2D).filter).toBe(
      "brightness(120%) contrast(90%) saturate(0%)",
    );
    expect(contexts[0].drawImage).toHaveBeenCalledOnce();
    expect(results[0]).toMatchObject({
      width: 100,
      height: 60,
      aiGenerated: false,
      operation: "color-adjust",
    });
    expect(() =>
      planLocalImageOperation(
        "color-adjust",
        { width: 100, height: 60 },
        { brightness: 201 },
      ),
    ).toThrow("0–200%");
  });
  it("uses decoded bitmap sizes rather than possibly stale asset metadata and exports each tile", async () => {
    const { environment, contexts, canvasSizes } = fakeEnvironment();
    const results = await runLocalImageOperation(
      {
        operation: "split",
        source: { url: "source.png", width: 999, height: 999 },
        params: { grid: "2x2" },
      },
      environment,
    );
    expect(results).toHaveLength(4);
    expect(canvasSizes).toEqual([
      { width: 3, height: 2 },
      { width: 4, height: 2 },
      { width: 3, height: 3 },
      { width: 4, height: 3 },
    ]);
    expect(contexts[3].drawImage.mock.calls[0].slice(1)).toEqual([
      3, 2, 4, 3, 0, 0, 4, 3,
    ]);
    expect(
      results.every(
        (result) =>
          result.mimeType === "image/png" && result.aiGenerated === false,
      ),
    ).toBe(true);
  });
  it("applies a proper center rotation transform before drawing", async () => {
    const { environment, contexts } = fakeEnvironment(100, 60);
    const results = await runLocalImageOperation(
      {
        operation: "rotate",
        source: { url: "source.png" },
        params: { degrees: "270" },
      },
      environment,
    );
    expect(contexts[0].translate).toHaveBeenCalledWith(30, 50);
    expect(contexts[0].rotate).toHaveBeenCalledWith((3 * Math.PI) / 2);
    expect(results[0]).toMatchObject({ width: 60, height: 100 });
  });
  it("does not even load an image when asked to fake an AI-only operation", async () => {
    const { environment } = fakeEnvironment();
    await expect(
      runLocalImageOperation(
        { operation: "cutout", source: { url: "source.png" } },
        environment,
      ),
    ).rejects.toThrow("AI");
    await expect(
      runLocalImageOperation(
        {
          operation: "upscale",
          source: { url: "source.png" },
          params: { method: "ai" },
        },
        environment,
      ),
    ).rejects.toThrow("AI");
    expect(environment.loadImage).not.toHaveBeenCalled();
  });
});
