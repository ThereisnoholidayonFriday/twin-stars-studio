export const imageRatios = [
  "auto",
  "1:1",
  "4:3",
  "3:4",
  "16:9",
  "9:16",
  "3:2",
  "2:3",
  "4:5",
  "5:4",
  "21:9",
] as const;
export type WorkbenchImageSettings = {
  enabled: boolean;
  ratio: (typeof imageRatios)[number];
  resolution: "1K" | "2K" | "4K";
  count: 1 | 2 | 3 | 4;
};
export function workbenchImageSettings(
  value?: Partial<WorkbenchImageSettings>,
): WorkbenchImageSettings {
  return {
    enabled: value?.enabled === true,
    ratio: imageRatios.includes(value?.ratio as WorkbenchImageSettings["ratio"])
      ? value!.ratio!
      : "1:1",
    resolution:
      value?.resolution === "1K" || value?.resolution === "4K"
        ? value.resolution
        : "2K",
    count:
      value?.count === 2 || value?.count === 3 || value?.count === 4
        ? value.count
        : 1,
  };
}
export function workbenchImageSize(settings: WorkbenchImageSettings) {
  if (settings.ratio === "auto") return undefined;
  const [w, h] = settings.ratio.split(":").map(Number);
  const edge = { "1K": 1024, "2K": 2048, "4K": 4096 }[settings.resolution];
  // Pixel-based providers receive dimensions; native providers also receive the resolution tier.
  return `${Math.round((edge * w) / Math.max(w, h) / 8) * 8}x${Math.round((edge * h) / Math.max(w, h) / 8) * 8}`;
}
