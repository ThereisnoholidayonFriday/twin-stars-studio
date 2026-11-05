"""Bind optional Photoshop jobs to current V6 independent QA and user acceptance."""
from pathlib import Path
import v6_runtime as runtime
import commercial_rules as rules


def require_settled_source_calls(project, asset_id):
    state = runtime.load_state(Path(project).resolve())
    runtime.require(not any(r["asset_id"] == asset_id and r["status"] in {"reserved", "unknown"}
                            for r in state.get("postprocess_calls", [])), "source postprocessing remains pending")


def current_binding(project, asset_id):
    root = Path(project).resolve()
    state = runtime.load_state(root)
    data = runtime.controls(root, state)
    options = rules.validate_options(data["policy"])
    runtime.require(options and options["source_export"]["enabled"] and asset_id in options["source_export"]["asset_ids"], "source export is not authorized for this asset")
    approval_scope = runtime.approval_valid(state, "production")
    runtime.require(asset_id in approval_scope["asset_ids"], "source export is limited to selected final images")
    runtime.require_reviews(root, state, [asset_id])
    row = runtime.assets(data)[asset_id]
    attempt = runtime.current_attempt(state, asset_id)
    approval = state.get("source_acceptances", {}).get(asset_id, {})
    runtime.require(approval.get("image_sha256") == attempt["image"]["sha256"]
                    and approval.get("attempt_id") == attempt["attempt_id"]
                    and approval.get("scope_hash") == runtime.scope_hash(state, True)
                    and rules.user_source(approval.get("source")), "confirm this exact image version before source export")
    budget = approval.get("postprocess_budget", {})
    runtime.require(type(budget.get("max_calls")) is int and budget["max_calls"] >= 0
                    and rules.user_source(budget.get("source")), "authorize a separate bounded postprocessing budget")
    copies = {r["copy_id"]: r["text"] for r in data["copy_master"]["entries"]}
    text = [copies[k] for k in row.get("visible_copy_ids", [])]
    roles = ["background", "product"]
    if row.get("cast_mode") == "present":
        roles.append("person")
    roles += row.get("required_layer_roles", [])
    if text:
        roles.append("headline")
    if len(text) > 1:
        roles.append("subtitle")
    return {"workflow": "v6", "asset_id": asset_id, "attempt_id": attempt["attempt_id"], "image": attempt["image"],
            "scope_hash": runtime.scope_hash(state, True), "size": [row["width"], row["height"]],
            "copy": text, "formats": options["source_export"]["formats"],
            "required_layer_roles": sorted(set(roles)), "acceptance": approval}
