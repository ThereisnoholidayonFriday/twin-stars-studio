---
name: commerce-visual-strategy
description: "Translate V6 product requirements, market insight and art directions into an asset plan, sample scope and one complete Chinese Prompt per image. Use for original prompt writing, reference-image analysis, planning, compilation and scoped revisions."
---

# Commerce Visual Strategy V6

Give each asset a communication purpose, from brand emotion to technical explanation. User-supplied claims and requested scenes are execution inputs, not independently verified facts; preserve them without extra substantiation gates. Agent additions remain proposals until plan approval.

## Plan and compile

Commercial workflow v1 follows the [commercial contract](../twin-stars/references/commercial-workflow.md): explicit grade/route/sample/mobile/source choices, current three-direction outline confirmation, one single or integrated preview image per direction, and actual user sample selection. Integrated boards have ten modules but are marked non-deliverable; final independent assets use confirmed brief/platform dimensions. Carry grade targets, module content and shared product/cast/style locks into each complete Prompt. Default no mobile outputs. Do not require a new XMind; interpret one when supplied. These rules supersede the earlier delegation/sample defaults below only for enabled projects.

Apply [prompt-writing-method.md](references/prompt-writing-method.md) whenever drafting or revising an image Prompt, with or without visual references. Use the relevant photography, rendering or campaign branch to turn design intent into concrete composition, interaction, material, lighting and information relationships. When interpreting a supplied image, also read [reference-image-prompt.md](references/reference-image-prompt.md); its observation-only restrictions apply to faithful reverse prompting, not to original design decisions.

1. Use current product, requirements, policy, research, aesthetics, directions and applicable copy/cast/scene controls.
2. Research only outstanding market questions using [market-research-contract.md](references/market-research-contract.md); do not repeat completed research. For campaign concepts and sample decisions, use [auto-concept-contract.md](references/auto-concept-contract.md).
3. Map each asset to its audience, purpose and visible expression. Use [selling-point-contract.md](references/selling-point-contract.md) when developing benefits or copy; brand emotion does not require invented functional proof.
4. Plan set rhythm and individual assets with [asset-plan-contract.md](references/asset-plan-contract.md): scenes, exact copy, layout, supported shots, interactions, dimensions and protected product/brand features.
5. Present concise decision impacts: main messages, set sequence, chosen route, representative scope and budget. The asset task table is the common source for planning, Prompt and QA, not another report. In streamlined projects record existing delegation covering sample creativity/copy and, when given, production selection/scope/budget; only missing consequential authority needs a question. Prompt-only tasks stop at the requested artifact.
6. Streamlined defaults to one representative sample per direction (D1 only for existing style). Add sample_required and a specific sample_reason only for an uncovered difficulty. Classic retains three samples capped by actual assets. Use target formats and text density; samples can later become finals.
7. Author the actual visual instructions with the prompt-writing method above, then read [model-prompt-contract.md](references/model-prompt-contract.md), export authorized V6 controls and compile using `scripts/compile_prompt_package.py --help`. Produce exactly one self-contained model-neutral Chinese Prompt per image; visible text remains in the target language. A filled schema alone is not a written visual direction. Planning/compilation does not itself invoke generation; production uses the user's confirmed route.
8. For revisions, record concrete changes and protected features; recompile only affected prompts and invalidate their dependent reviews. Fact or scope changes update the owning controls and authorization.

When design_controls_version:1 is enabled, resolve direction dials plus creative_controls.design for each asset using the [static design contract](../brand-art-direction/references/design-controls.md). Carry concrete targets through the task table and complete Prompt; pattern names/numbers alone are insufficient. Distinguish preservation edits from an authorized visual overhaul and protect existing product, copy and brand requirements.

Prefer one authored bind-bundle JSON plus a concise plan; the runtime creates role snapshots and indices. Do not duplicate full prompts or machine records in multiple documents. Word/PDF variants are conditional on requested delivery. Portable execution uses one product identity image plus the complete per-image Prompt, without hidden shared instructions.
