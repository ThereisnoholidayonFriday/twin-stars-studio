export {
  isOcrModel,
  inferModelCapabilities,
  detectModelCapabilities,
  canUseModelFor,
} from "../../server/modelCapabilities.mjs";
export type {
  ModelModalities,
  CapabilityMetadata,
} from "../../server/modelCapabilities.mjs";

export function modelChoices(
  available: { id: string; name: string }[],
  id: string,
) {
  const manual = id.trim();
  return manual && !available.some((item) => item.id === manual)
    ? [{ id: manual, name: `${manual}（手动填写，列表未返回）` }, ...available]
    : available;
}
