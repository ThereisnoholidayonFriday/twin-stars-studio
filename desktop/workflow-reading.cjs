// Some providers return the requested content as structured fields instead of
// a string. Preserve every field verbatim; never summarize or invent a result.
function readingContent(value, source) {
  const hasContent = (item) => {
    if (typeof item === "string") return !!item.trim();
    if (typeof item === "number") return Number.isFinite(item);
    if (item && typeof item === "object")
      return Object.values(item).some(hasContent);
    return false;
  };
  if (!hasContent(value))
    throw new Error(`${source}：模型未返回有效读取内容，已保留成功读取的资料，可重试当前分析。`);
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
function readingObservation(response, source) {
  if (Object.hasOwn(response, "content"))
    return { content: readingContent(response.content, source) };

  // A completed extraction may use its own field names (e.g. text_content,
  // product_facts). Keep the whole document, including source metadata, but do
  // not mistake an error/status/metadata-only response for extracted evidence.
  const metadata = /^(?:source(?:s|_.*)?|metadata|.*_metadata|status|code|error(?:s|_.*)?|message|ok|success|warnings?|explicit_uncertainties|fabrication_check)$/i;
  const evidence = Object.fromEntries(
    Object.entries(response).filter(([key]) => !metadata.test(key)),
  );
  if (response.error || response.errors || response.ok === false || response.success === false || /^(?:error|failed|failure)$/i.test(response.status || ""))
    readingContent(null, source);
  readingContent(evidence, source);
  // Only content is returned: provider fields must never override the trusted
  // fileId, source location or imageIds attached by the runner.
  return { content: JSON.stringify(response, null, 2) };
}
module.exports = { readingContent, readingObservation };
