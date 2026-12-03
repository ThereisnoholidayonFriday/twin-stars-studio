// Conservative command routing: conversation is the default when intent is unclear.
// Approval buttons remain the only path from a new plan to generation.
function routeMessage(text, project, input = {}) {
  const plan = project.plan;
  if (/只讨论|仅讨论|只聊|不修改文件|不要修改文件/.test(text))
    return { action: "task.chat" };
  if (/^(你好|您好|嗨|hello|hi|谢谢)[！!。\s]*$/i.test(text.trim()))
    return { action: "task.chat" };
  const documents =
    /(?:只|仅).{0,6}(?:方案|提示词|文档)|(?:不要|暂不|不).{0,3}(?:生图|出图|生成图片)/.test(
      text,
    );
  if (
    /^(怎么|如何|为什么|能不能|可不可以|是否|解释|介绍|讨论|你觉得)|[？?]$/.test(
      text.trim(),
    )
  )
    return { action: "task.chat" };
  const edit = /修改|改成|改为|换成|替换|调整|返修|重做|重新生成|改一下/.test(
    text,
  );
  if (edit && plan) {
    if (
      input.fileId &&
      /(?:文档|文件|正文)/.test(text) &&
      !/图需|方案|提示词/.test(text)
    )
      return { action: "task.document", generate: false };
    const numbers = {
      一: 1,
      二: 2,
      两: 2,
      三: 3,
      四: 4,
      五: 5,
      六: 6,
      七: 7,
      八: 8,
      九: 9,
      十: 10,
    };
    const matches = [
      ...text.matchAll(/第\s*(\d+|[一二三四五六七八九十])\s*[张幅个]/g),
    ];
    const slotIds = [
      ...new Set(
        matches
          .map((m) => plan.slots[(Number(m[1]) || numbers[m[1]]) - 1]?.id)
          .filter(Boolean),
      ),
    ];
    if (
      matches.length &&
      slotIds.length !== new Set(matches.map((m) => m[1])).size
    )
      return { question: "指定的图位不存在，请选择要修改的图片。" };
    if (
      !slotIds.length &&
      input.slotId &&
      plan.slots.some((s) => s.id === input.slotId)
    )
      slotIds.push(input.slotId);
    if (/整套|全部|所有|共同风格|全局/.test(text))
      return {
        action: "task.revise",
        scope: "global",
        slotIds: [],
        generate: false,
      };
    if (slotIds.length)
      return {
        action: "task.revise",
        scope: "slot",
        slotIds,
        generate: !documents && /返修|重做|重新生成|出图|生图/.test(text),
      };
    return {
      question: "想修改哪张图片，还是整套方案？可以写“第 3 张背景改成庭院”。",
    };
  }
  if (/新增|增加|加一张|加一种/.test(text) && plan)
    return {
      action: "task.revise",
      scope: "add",
      slotIds: [],
      generate: false,
    };
  if (
    !plan ||
    documents ||
    /(?:给我|给出|提供|做|出|生成).{0,12}(?:方案|方向)/.test(text) ||
    /策划|制作|开始分析|重新分析|制定方案|重做方案|按.{0,12}(?:图需|方案|要求)|继续分析/.test(
      text,
    )
  )
    return {
      action: "task.submit",
      mode: documents
        ? "documents"
        : /单图|一张图/.test(text)
          ? "single"
          : "set",
    };
  return { action: "task.chat" };
}
module.exports = { routeMessage };
