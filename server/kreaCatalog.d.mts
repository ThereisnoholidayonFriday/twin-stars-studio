export const kreaModels: {
  id: string;
  name: string;
  refs: number;
  dimensions: boolean;
}[];
export function isKrea(config: { baseUrl?: string }): boolean;
export function kreaModel(
  value: string,
): (typeof kreaModels)[number] | undefined;
