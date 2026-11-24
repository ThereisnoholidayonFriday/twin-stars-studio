# Local model-role and composer correction — 2026-11-24

Local build: `0.1.82 / ios-ui-20261124-r6-model-roles`. Not publicly released.

The only role settings UI is Model Services. Project settings no longer duplicate the controls. Roles are plan (`analysis`), image generation/editing (`image`), and optional source analysis/recognition/review (`reading`). The optional selector includes GLM-OCR. Pure OCR handles scanned requirement/training/custom documents using the existing dedicated OCR adapter; its extracted text goes to the planner. Product/reference images and generated-image review use a vision-capable reader, or the planner when the reader is absent or OCR-only. Incompatible combinations fail before source-reading requests. No unrelated configured provider is silently selected.

Legacy editable defaults resolve OCR first, otherwise the former vision selection. Existing frozen task configurations remain unchanged. New analysis freezes all three roles; a composer-selected planner is included in the task snapshot so later review uses the same fallback. New messages pick the current global plan default unless the user explicitly chose another composer model.

Composer clears before dispatch, restores a rejected draft only when the same conversation has no newer edit, and does not restore an accepted message when subsequent refresh fails. A newer draft remains after completion.

Verification: TypeScript and production build passed; 43 targeted integration tests passed, including six role-coordination tests covering no reader, multimodal reader, dedicated OCR, incorrect combinations, actual image-review routing and legacy snapshot preservation. Final packaged desktop completed 52 offline smoke stages. Browser verified immediate clearing with a deliberately delayed response, rejected-send restoration, later-draft preservation, OCR selection, live routing explanation, default synchronization and aligned selects.

Installed archive SHA256: `2d102dd1127789c54a598561bc6d1b9f2b867bdca7509401a7873fd3eed8988b`. Existing client archive and 403 profile files were backed up (about 1.06 GB). Installed hash matched candidate; client window responded after normal activation. Initial installer report decoding was corrected to UTF-8 before any client changes; the initial hidden launch was revealed through the application's existing single-instance handler. No API keys were read into output or changed.

Project 01 completed its running attempt before installation with a failed state: the spreadsheet requirements read returned empty content. Its data and execution records were retained; no automatic retry or new paid API calls were made.

Evidence: `build-cache/model-roles-20261124/{validation.json,package-report.json,installation-report.json,candidate-final-check/report.json,model-roles.jpg,backup/manifest.json}` relative to the outer workspace.

Model capability references checked:
- https://developers.openai.com/api/docs/models/gpt-6.2-astra
- https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst
- https://docs.bigmodel.cn/cn/guide/models/vlm/glm-ocr.md
- https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash.md
- https://mimo.mi.com/docs/updates/model

These describe model modalities, not proof of account access or production-call success. Tests used isolated fixtures and did not claim live provider validation.
