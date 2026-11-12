// Recognize explicit local test boundaries. Material text never enters this check.
function researchStopRequested(prompt) {
  return String(prompt || '').split(/[。！？;；\n]/).some(clause =>
    !/不要|不必|无需|取消|不限于/.test(clause) &&
    /只|仅|先|测试|检查|验证/.test(clause) &&
    /(?:到|至)(?:市场与视觉研究|市场研究|视觉研究|研究)(?:步骤|阶段)?(?:为止|后暂停|后停止|能不能跑通|能否跑通|是否跑通|\s*$)/.test(clause));
}
module.exports = { researchStopRequested };
