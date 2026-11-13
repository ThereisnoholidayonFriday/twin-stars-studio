const { hash } = require('./service-storage.cjs');
const { parseStructuredJSON, jsonRepairInstruction } = require('./structured-json.cjs');

// The caller owns metering and request receipts. Validation precedes any
// successful observation cache; format repair is bounded and explicitly tagged.
async function askStructuredResponse({ request, validate = () => {}, recordRepairs = async () => {} }) {
  let correction = '';
  const invalidResponses = new Set();
  for (let repair = 0; repair < 3; repair++) {
    const text = await request(correction, repair);
    let parsed;
    try { parsed = parseStructuredJSON(text); validate(parsed.value); }
    catch (error) {
      if (invalidResponses.has(hash(text))) break;
      invalidResponses.add(hash(text)); correction = jsonRepairInstruction(text, error); continue;
    }
    if (parsed.repairs.length) await recordRepairs(text, parsed.repairs);
    return parsed.value;
  }
  throw Object.assign(new Error('当前页的模型结果格式仍不完整，已保留资料和通过校验的分页。继续执行将重新处理当前页，无需重读资料。'), { category: 'validation' });
}
module.exports = { askStructuredResponse };
