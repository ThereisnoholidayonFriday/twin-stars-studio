---
name: visual-qa-delivery
description: "Independently inspect actual V6 commercial images against product, requirements and aesthetic standards, then deliver current passing scope with quality and version records."
---

# Visual QA Delivery V6

Separate file validation, actual-image judgment and user acceptance. Product, text, brand or size failures cannot be averaged away by aesthetic scores. User-supplied claims remain execution inputs, not independently verified facts; QA does not add an external substantiation gate.

For streamlined projects this skill performs the independent final session, combining individual checks and set inspection. Sample creator_self checks belong to the production stage and do not establish independent approval. Use review-packets and record-final-review; retain valid unchanged individual reviews during repair. Classic retains sample and final independent reviews.

Read [qa-contract.md](references/qa-contract.md) when reviewing or finalizing. Read the relevant section of [runtime.md](references/runtime.md) when running validation/OCR or recovering state, rather than provisioning every runtime up front.

Commercial workflow v1 additionally uses [grade scoring](../twin-stars/references/commercial-workflow.md): independent per-image S>=98/A>=85/B,C>=75 on the fixed 100-point rubric, plus current set inspection. Creator sample checks are not independent final approval. Inspect real Lovart returned images through get_task(include_images:true); Lovart jev is auxiliary only. Source files, when requested, require the separate [native-file verification](../twin-stars/references/source-delivery.md); image approval never proves editable source quality.

1. Validate the current V6 bindings and applicable production preconditions. Use a platform adapter only for that platform.
2. Prepare the first independent review packet from actual images, original requirements, product evidence and approved standards, excluding creator rationale, self-scores and recommendations. Reviewer must differ from creator; unavailable independent review remains pending.
3. Inspect product structure/material/state, required content, physical interaction, exact text/Logo and dimensions; assess focus, hierarchy, lighting, typography, emotion and communication purpose against project standards.
   If asset_contract.design_targets is present, compare actual pixels with its effective observable targets and layout; numbers express intent, not a measurable image score. The packet excludes the design read and override reasons. No additional review round or aesthetic gate is introduced.
4. Inspect full size, relevant details and actual use-size/crops. Compare actual direction samples anonymously and inspect set continuity; grayscale is useful when it helps expose structural similarity.
5. Apply qa_policy.ocr_mode: new streamlined risk_based projects require region/full-image OCR for specified visible copy or asset.ocr_required; no-copy assets without a detection concern may record not_applicable with a reason and still inspect unexpected text visually. Existing absent/required mode retains OCR. Explicit user OCR skips are recorded skipped_by_user, never pass. Use scripts/run_ocr.py with installed languages when applicable; resolve conflicts against pixels, and do not call unavailable OCR a pass or automatically download dependencies.
6. Record specific visible observations, reviewer identity, time, method and exact image hash/version. For revisions, check both requested changes and protected features. Changed images invalidate their reviews; unrelated unchanged assets retain validity.
7. Deliver only current approved scope with applicable single-image and set checks passing. Production approval already authorizes passing delivery. Include real contact sheets/use-size previews, exact-size manifest, complete prompts/style information, QA/version records and explicit unfinished scope.

Program tests and AI self-scores cannot certify commercial acceptance; actual images and user assessment are required.
