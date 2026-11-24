export function productionPrompt(slot, style = "") {
  const fields = [
    ["整套风格与策划", style],
    ["图片目的", slot.purpose],
    ["卖点依据", slot.sellingPoint],
    ["场景", slot.scene],
    ["主体位置", slot.subject],
    ["镜头", slot.camera],
    ["构图", slot.composition],
    ["光线", slot.lighting],
    ["当前图位风格", slot.style],
    ["产品保护（必须遵守）", slot.protection],
    ["产品颜色依据", slot.color],
    ["尺寸", `${slot.width} × ${slot.height}`],
    ["语言", slot.language],
    ["准确文案", slot.copy || "无图内文字"],
  ];
  return `${slot.prompt}\n\n当前图需参数（与上文冲突时，以以下最新设置为准）：\n${fields
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}：${value}`)
    .join("\n")}`;
}
