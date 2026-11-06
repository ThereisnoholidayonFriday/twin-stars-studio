import { getOperation, normalizeOperationParams, type OperationId } from './canvasOperations';

/** Operation intent is independent of any provider/model name. */
export const operationTasks: Partial<Record<OperationId, string>> = {
  render: '以白模图为几何和物体空间关系的依据生成写实渲染。原始视角且水平偏转、俯仰都为零时保持白模机位；选择其他渲染视角或角度偏转时，围绕同一场景移动相机，保留几何、产品身份和部件关系，不能用平面旋转代替新视角。氛围参考仅提供环境和光影；产品参考仅提供对应产品的材质、形状细节与颜色。不要把参考场景的构图覆盖白模。',
  repair: '修复原图中的指定缺陷。产品参考用于核对结构与材质，不作为新的场景。若有黑白选区图，白色为允许修改区域、黑色为保护区域。只修复所述问题，不重做已认可的其他内容。',
  retouch: '完成产品商业精修：根据精修重点处理材质、边缘、反光与接触阴影，保持结构、零件数量、Logo、比例及原始视角。原始产品参考用于校正身份。按背景选项处理背景。不要把金属、玻璃和织物统一塑料化。',
  compose: '把产品图的产品放入目标背景，自然合成同一画面。产品输入代表不同产品时均需出现；同一产品的多个角度用于身份参考。水平/垂直位置是画面中心百分比，主体比例是相对画幅的占位；匹配接触阴影和透视，保持背景主体布局。',
  replicate: '复用版式模板的构图、文字层级、配色及光影中被开启的部分，以产品输入替换模板主体。开启参考角度与透视时，优先从角度参考图提取相机方位、高度、俯仰、景别和透视；没有单独角度参考则参考版式模板的角度。角度参考仅提供视角，不覆盖产品身份、背景或文案。关闭的参考选项不刻意复制。文案处理为保持时，保留模板可见文案；为使用输入文案时，逐字采用提供文案，不沿用模板品牌。只输出当前模板对应的一张完整图，不把多个模板拼成一张。',
  layout: '将图片素材、排版文案和品牌规范组织成完整平面设计。按布局、留白比例和文字层级安排；文案逐字采用，禁止编造资质、销量或功效。明确品牌规范优先，图片文字仅作素材。',
  relight: '重新设置主光方向、强度及柔光程度，真实改变主体表面的明暗和接触阴影。保留相机机位、主体身份、结构和背景几何，不添加额外产品或文字。',
  upscale: '在不改变内容、构图、文字和产品身份的前提下增强边缘、纹理和细节，抑制压缩噪点。避免凭空添加零件、字符与图案。输出增强图片，客户端将按指定倍数统一像素尺寸。',
  outpaint: '补全扩展画布中原图外的区域，按原图延续背景、透视、光照和材质。原图置于新画布中央且不缩放；保持中央原图内容。只输出扩展后的完整画面，不能缩放原图伪装成扩图。',
  cutout: '根据原始图片输出精确主体蒙版：主体为白色，背景为黑色，边缘灰度代表透明度。必须保持原图机位、尺寸比例和主体位置；不生成棋盘格，不改变主体轮廓。只返回黑白蒙版图片。保留投影选项开启时阴影用灰度。',
  'layer-separate': '输出原图主要前景主体的精确黑白蒙版，主体白色、背景黑色、边缘灰度代表覆盖率。位置和比例严格对应原图，不绘制棋盘格、文字或额外物体。',
  detail: '实际读取产品与参考资料，策划指定数量的电商详情独立画面。只使用已提供的产品事实，不编造销量、证书、参数或功效。统一风格但每屏有独立卖点和构图，不把多屏拼成长图。严格输出 JSON：{"pages":[{"title":"该屏标题","prompt":"含场景、构图、产品保真、光影、逐字图内文案的完整可执行生图提示词"}]}。pages 数量须等于计划图片数量。输出方案供用户审核，不能声称已生成图片。',
};

export function isImageOperation(id: OperationId) {
  return ['image', 'images', 'layers'].includes(getOperation(id).output);
}
export function parseDetailPlan(text: string, count: number) {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let value: unknown;
  try { value = JSON.parse(clean); } catch { throw new Error('详情策划未返回有效 JSON，已保留原文供检查；没有开始生图。'); }
  const pages = (value as { pages?: unknown })?.pages;
  if (!Array.isArray(pages) || pages.length !== count || pages.some(p => !p || typeof p.title !== 'string' || !p.title.trim() || typeof p.prompt !== 'string' || !p.prompt.trim()))
    throw new Error(`详情策划必须包含 ${count} 屏完整标题和提示词，没有开始生图。`);
  return pages as { title: string; prompt: string }[];
}

export function operationOutputCount(id: OperationId, params: Record<string, unknown>, count = 1) {
  if (id === 'detail') return Number(normalizeOperationParams(id, params).count);
  return isImageOperation(id) ? count : 1;
}
