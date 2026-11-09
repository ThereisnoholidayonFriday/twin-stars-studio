// Native resolution follows the approved output contract, not a fixed 2K default.
function generationResolution(asset, route = 'studio_model_api') {
  if (route === 'lovart') return '2K'; // pinned Lovart contract
  const edge = Math.max(Number(asset.width), Number(asset.height));
  if (!Number.isFinite(edge) || edge <= 0) throw new Error('生成尺寸无效');
  return edge > 2048 ? '4K' : edge > 1024 ? '2K' : '1K';
}
module.exports = { generationResolution };
