# Local extraction schema compatibility fix — 2026-11-24

Observed call 903c07a9-bafc-41a7-8953-38b691ff7f69 contains a complete structured extraction with text_content.verbatim_text but no top-level content. Previous r8 fixed nested content values only; this independent schema variation still failed. OCR and document parsing succeeded.

readingObservation now accepts useful top-level extraction fields, preserving the complete JSON and its source metadata as content. Explicit empty content, error/status-only or metadata-only responses remain rejected. Only normalized content enters the trusted evidence row, preventing model fields from overriding fileId, location or imageIds. Strict plan validation remains unchanged. Successful cache keys remain unchanged.

Validation: 29 tests passed (reading 19, OCR 4, model roles 6). Real completed Excel and PPT responses both replayed locally with exact field preservation, zero remote requests and no profile mutations. Packaging verifies 8,370 unrelated runtime files unchanged. Evidence directory: build-cache/reading-schema-20261124. Local build ios-ui-20261124-r9-reading-schema, version 0.1.82, no public release.
