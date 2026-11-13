// Error display only. This helper never repairs a quote or participates in
// acceptance: verifySourceQuotes continues to require an exact saved substring.
function quoteDifference(sourceText, actual) {
  sourceText = typeof sourceText === 'string' ? sourceText : '';
  actual = typeof actual === 'string' ? actual : '';
  let start = -1;
  for (const length of [...new Set([Math.min(actual.length, 80), 40, 24, 12, 8, 4])]) {
    if (length < 4 || length > actual.length) continue;
    const anchor = actual.slice(0, length), index = sourceText.indexOf(anchor);
    if (index >= 0 && sourceText.indexOf(anchor, index + 1) < 0) { start = index; break; }
  }
  if (start < 0) return { expected: '', actual, firstDifference: null, expectedStart: null, comparison: 'no_unique_prefix', sourceExcerpt: sourceText };
  const expected = sourceText.slice(start).split('\n').slice(0, actual.split('\n').length).join('\n');
  let firstDifference = 0;
  while (firstDifference < Math.min(expected.length, actual.length) && expected[firstDifference] === actual[firstDifference]) firstDifference++;
  return { expected, actual, firstDifference, expectedStart: start, comparison: 'unique_prefix_context_only', sourceExcerpt: sourceText,
    expectedCharacter: expected[firstDifference] || '', actualCharacter: actual[firstDifference] || '' };
}
module.exports = { quoteDifference };
