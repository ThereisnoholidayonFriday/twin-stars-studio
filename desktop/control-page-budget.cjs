function controlPageBudget(role, model) {
  const tokens = Math.max(1024, Math.min(16384, Number(model?.maxOutputTokens) || 8192));
  const complex = ['directions', 'prompt_source', 'prompt_package', 'aesthetics'].includes(role);
  const characters = Math.max(800, Math.min(complex ? 4800 : 4000, Math.floor(tokens * 0.5)));
  const items = Math.max(1, Math.min(complex ? 4 : 12, Math.floor(characters / (complex ? 1000 : 400))));
  return { items, characters };
}
module.exports = { controlPageBudget };
