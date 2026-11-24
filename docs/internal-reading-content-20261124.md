# Local extraction content compatibility fix — 2026-11-24

Confirmed root cause from completed call 47d7ecb0-bd7f-421d-8557-0c885b9093c7: provider returned nonempty nested object in content, whereas observations accepted only strings and reported an empty read. Excel parsing and OCR had succeeded. Actual failing source was embedded image24.jpeg at worksheet A+ B8.

Added readingContent normalization for structured objects/arrays, preserving every value as formatted JSON. Empty nested content remains an error, now including exact source location. Existing string responses and successful read-cache keys are unchanged. No paid API retry or real project data migration performed.

Validation: 21 tests across workflow-reading, workflow-ocr and workflow-model-roles passed. Existing completed call replay preserves all fields exactly; replay-report.json records zero remote calls and no profile mutation. Local candidate metadata and offline desktop smoke evidence are under build-cache/reading-content-20261124. Local build ios-ui-20261124-r8-reading-content; formal version stays 0.1.82; no public release.
