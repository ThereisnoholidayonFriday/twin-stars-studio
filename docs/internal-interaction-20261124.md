# Local interaction, transport and Krea adaptation — 2026-11-24

Local build: `ios-ui-20261124-r10-interaction`, formal version remains 0.1.82. No public release authorized or performed. Active source: `build-cache/release-0.1.82-source`; installed baseline is r9 (`c082de3d7a85479461c1f06fb95943b735f70ba02ef54752448262e75cb4395b`). Packaging and installation evidence belongs in `build-cache/interaction-20261124`.

## Findings

- Two recorded HTTP 429 responses on project 01 had no locally overlapping unfinished call at their start. Local logs alone cannot establish provider concurrency, shared account usage, RPM or TPM cause. Some earlier text requests lasted roughly 902–1224 seconds; OCR commonly took 1–3 seconds while individual image interpretation took 21–82 seconds.
- Existing planning input duplicated derived visual-plan prose and 20 prompt files alongside canonical requirements. Excluding those derived copies reduces this project's document input from 54,389 to 31,246 characters while retaining raw evidence and canonical requirements.
- Krea uses Bearer authentication, native `/generate/image/{provider}/{model}` submission and `/jobs/{id}` polling. It is not the OpenAI `/v1/models` / `/images/generations` contract. HTTP 405 denotes a method/path mismatch, not evidence of a bad key.

## Changes

- Close-to-tray lifecycle, restore/open and explicit save-and-quit. Running tasks prompt before explicit exit. Normal updater save/backup semantics retained.
- Read-only project/session navigation during execution; cached project views and session-specific drafts. Accepted messages clear immediately. Rejected submissions restore only when no newer draft was typed.
- Native asynchronous clipboard IPC plus browser fallback, readable assistant prose, resizable persisted sidebar, simplified requirements editor, image references, size/ratio/language presets, real representative-result preview and explicit generate action. Composer model selector removed.
- Shared per-origin-and-key FIFO across workflow model configurations/projects, concurrency 1 and 1-second spacing. Explicit rate-limit rejections without a task ID receive at most 2 retries, 60/120-second backoff plus jitter and Retry-After floor. Quota, unknown submission outcomes and accepted tasks are never replayed. The queue shares provider cooldown with subsequent calls. UI displays elapsed time and retry wait; diagnostics retain safe status, limit headers and transport categories.
- Official BigModel workflow text requests use SSE, ignoring reasoning as answer content and preserving cancellation/abrupt-stream failure. No ambiguous stream retry.
- Krea root normalization, legacy /v1 credential compatibility, read-only GET /jobs?limit=1 authentication probe, explicitly labelled curated endpoint catalog, safe reference uploads, one generation submission per accepted job, 3-second GET polling and query-only recovery. Six documented image models supported (GPT Image 2.6 Sunburst, ChatGPT 2, Nano Banana 2.1, Nano Banana Pro, Krea 3, Flux.1 Dev). Unsupported models/masks/dimensions fail before submission; no guessed image payloads or silent model switching.

## Validation and limits

- Latest targeted suite: 105 passing tests covering Krea (9), interaction (8), bridge (39), service errors (13), reading (19), OCR (4), response limits (9), progress (4). Separate file-workflow (22), role cooperation (6), capability (5) tests passed. Frontend production build passed.
- Browser fixture verified immediate send clearing, drafts across project switches while execution continues, actual elapsed time, completed sample preview, working copy action, sidebar keyboard/pointer resize, size presets and language options. Krea URL automatically exposes the catalog and selecting a model updates capabilities. Screenshots: `interaction-proof.png`, `krea-proof.png`.
- Native smoke iterations exposed hidden startup window timing and Electron 45 clipboard API changes. Tests now start with an initialized native window and clone ClipboardItems before restoring the clipboard. Earlier attempts retained in evidence folders; final smoke/install reports are authoritative.
- User's persisted configuration contained no Krea model/key binding at inspection. No real Krea credential or paid generation was used. Catalog/probe success cannot certify model entitlement, API balance or successful paid generation. Different keys in one provider account cannot automatically be correlated by this local queue.

## Official references checked

Final installation evidence: archive SHA256 `e71366bb0f47492559f5301847182041dcfa59f0f3602cc0ffd6192a062ee8e7`; 8,361 unrelated runtime files verified unchanged. Final isolated desktop smoke passed with no errors. Backed up 774 profile files (1,064,414,966 bytes) and baseline app archive before atomic replacement. Installed startup was hidden by Windows STARTUPINFO; normal single-instance activation restored the same running process, then its named window responded. `installation-report.json` confirms launched=true. No user project task was active at replacement; no real API generation was performed.

- https://www.krea.ai/docs/developers/api-keys-and-billing
- https://www.krea.ai/docs/developers/job-lifecycle
- https://www.krea.ai/docs/developers/rate-limits
- https://www.krea.ai/docs/developers/errors-and-debugging
- https://www.krea.ai/docs/api-reference/assets/upload-an-asset
- https://www.krea.ai/docs/api-reference/general/list-jobs
- https://www.krea.ai/docs/api-reference/image/gpt-image-26-sunburst
- https://www.krea.ai/docs/api-reference/image/chatgpt-2
- https://www.krea.ai/docs/api-reference/image/nano-banana-21
- https://www.krea.ai/docs/api-reference/image/nano-banana-pro
- https://www.krea.ai/docs/api-reference/krea/krea-3
