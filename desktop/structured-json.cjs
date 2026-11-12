// Recover only omitted closing containers before an existing closing delimiter.
// Never invent values, close truncated output at EOF, or discard invalid rows.
function parseStructuredJSON(text) {
  const start = typeof text === 'string' ? text.indexOf('{') : -1;
  const end = typeof text === 'string' ? text.lastIndexOf('}') : -1;
  if (start < 0 || end < start) throw Object.assign(new Error('模型未返回完整结构'), { category: 'validation' });
  const source = text.slice(start, end + 1);
  try { return { value: JSON.parse(source), repairs: [] }; }
  catch (original) {
    const stack = [], repairs = [];
    let quoted = false, escaped = false, output = '';
    for (let offset = 0; offset < source.length; offset++) {
      const char = source[offset];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') quoted = false;
      } else if (char === '"') quoted = true;
      else if (char === '{' || char === '[') stack.push(char === '{' ? '}' : ']');
      else if (char === '}' || char === ']') {
        if (!stack.includes(char)) throw original;
        while (stack.at(-1) !== char) {
          if (repairs.length >= 8) throw original;
          const inserted = stack.pop();
          repairs.push({ offset: start + offset, inserted });
          output += inserted;
        }
        stack.pop();
      }
      output += char;
    }
    if (quoted || stack.length || !repairs.length) throw original;
    try { return { value: JSON.parse(output), repairs }; }
    catch { throw original; }
  }
}

function jsonRepairInstruction(text, error) {
  const offset = Number(error.message.match(/position (\d+)/)?.[1]);
  const local = Number.isFinite(offset) ? text.slice(Math.max(0, offset - 1200), offset + 1200) : text.slice(-2400);
  return '\n上次结果不是有效 JSON。重新返回本次请求规定的全部顶层角色和分页字段，仅修复当前页，不能遗漏角色、删除需求或新增授权。复杂内容分到后续页，不要一次输出全部资料。语法错误：' + error.message + '\n错误附近（仅供定位，不是新要求）：\n' + local;
}

module.exports = { parseStructuredJSON, jsonRepairInstruction };
