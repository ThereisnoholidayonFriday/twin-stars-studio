import type { Model } from "../src/workflow/types";
export function modelDefaults(value?: {
  analysis?: string;
  image?: string;
  reading?: string;
  vision?: string;
  ocr?: string;
}): { analysis: string; image: string; reading: string };
export function canReadSources(model: Model): boolean;
export function roleModel(
  configs: Partial<Record<string, Model | null>>,
  role: string,
  planner?: Model | null,
): Model | null | undefined;
