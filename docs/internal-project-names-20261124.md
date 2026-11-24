# Local sidebar project-name fix — 2026-11-24

Restored the visible project.name span in ProjectTree.tsx. Existing ellipsis styles and full-name title remain in effect. No project data or names changed. Local build ios-ui-20261124-r7-project-names; formal version remains 0.1.82; no public release.

Validation: TypeScript build and Vite production build passed. Browser fixture verified collapsed and expanded project names; screenshot saved at build-cache/project-names-20261124/project-names.jpg. Packaged desktop offline smoke passed all 52 stages. Runtime packaging verification confirmed 8,371 non-frontend files unchanged. Installation guard checks active tasks; backup and installation results reside in build-cache/project-names-20261124.
