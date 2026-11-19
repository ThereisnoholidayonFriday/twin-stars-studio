/** Shared limits for stored originals and portable project metadata. */
export const LOCAL_FILE_LIMIT = 50 * 1024 * 1024;
export const localFileLimit = (name: string) => /\.(xlsx|pptx|docx)$/i.test(name) ? 256 * 1024 * 1024 : LOCAL_FILE_LIMIT;
// Older v1 project metadata allowed 100,000,000 bytes for every document.
// Keep those records readable; restoring bytes still uses the local file limit.
export const portableDocumentSizeLimit = (name: string) => Math.max(100000000, localFileLimit(name));
