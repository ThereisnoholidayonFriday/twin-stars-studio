# Studio direction selection adapter v2

Bundled as `6.0-commercial-v1-studio.3`. This is a software adaptation, not a change to the original Max skill in the user's Codex directory.

The current user may explicitly select one, two or three actual sample directions. The UI displays the selected complete asset scope and total attempt ceiling before confirmation. Multiple selections require `selection_mode=user`, `studio_selection_version=2` and an exact sorted `selected_direction_ids` binding. Every deliverable in the chosen directions must be included; integrated previews are excluded.

The original controller continues to validate current scope hash, actual sample image hashes, passing sample reviews, source identity, per-logical-asset budgets, independent image review and set review. All chosen directions enter one authoritative production approval; existing attempts are reused and counted. Cross-direction review is required for multiple directions.

Existing studio.2 tasks keep their immutable runtime and single-direction contract. No automatic migration or historical approval is created. The previous manifest and changed runtime file are retained in `skill-history/6.0-commercial-v1-studio.2`; unchanged files are hash-verified against that manifest.
