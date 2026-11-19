const os = require('node:os');
const MiB = 1024 * 1024;
// Leave headroom for the UI and checkpoints. Other applications can still consume
// memory after this check; this does not replace bounded image delivery.
function assertMaterialMemory(bytes = 0, pixels = 0, free = os.freemem()) {
  const required = 512 * MiB + Math.max(32 * MiB, bytes * 5 + pixels * 8);
  if (free < required) throw Object.assign(new Error('系统可用内存不足，已停止继续载入资料并保留完成的缓存。请先保存并关闭占用大量内存的应用，再继续读取；无需重新分析已完成内容。'), { code: 'MATERIAL_MEMORY_PRESSURE', category: 'memory' });
}
module.exports = { assertMaterialMemory };
