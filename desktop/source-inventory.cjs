const { inferMaterialRole } = require('../server/materialRole.mjs');

function sourceInventory(packets) {
  const groups = new Map();
  for (const [index, packet] of packets.entries()) for (const record of packet.records) {
    if (record.kind === 'source_metadata') continue;
    const images = [record.image, ...(record.images || [])].filter(Boolean);
    const recorded = record.materialRole || images.find(image => image.materialRole && image.materialRole !== 'unspecified')?.materialRole;
    const role = recorded && recorded !== 'unspecified' ? recorded : inferMaterialRole(record.relativePath || record.source) || 'unspecified';
    const group = groups.get(role) || { role, records: 0, images: new Set(), packets: new Set() };
    group.records++; group.packets.add(index + 1);
    for (const image of images) group.images.add(image.sha256 || image.path);
    groups.set(role, group);
  }
  return [...groups.values()].map(({ images, packets, ...group }) => ({ ...group, images: images.size, packets: [...packets] }));
}

function sourceInventoryInstruction(packets) {
  return '整套资料索引（仅表示已读取的资料分布，不替代各包证据）：' + JSON.stringify(sourceInventory(packets)) +
    '\n分包不等于资料缺失。本包未出现的图片、字体或文案可能在后续包；全部包读完前，不得把本包未含内容写成全局缺口。产品目录提供身份候选，参考/图需嵌图按用户指定用途使用，不混作实物身份。文件名分类不能证明图片内容。尺寸冲突只比较同一资产、同一部位、同一测量口径；不同图片尺寸、伞下净高与总高不能直接合并成冲突。DISPIMG 预览的 #NAME? 是渲染兼容线索，已有同单元格嵌图时不判原图缺失。';
}
module.exports = { sourceInventory, sourceInventoryInstruction };
