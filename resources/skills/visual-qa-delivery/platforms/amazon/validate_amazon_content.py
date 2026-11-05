"""Validate asset-plan content, copy, font, attempt, and Amazon hard gates."""

from argparse import ArgumentParser
from pathlib import Path
import json


VISIBLE_STATUSES = {"approved", "approved_with_disclaimer"}
EVIDENCE_AUTHORIZATIONS = {
    "product_evidence", "requirements_reference", "user_confirmed", "external_verified"
}
FONT_FIELDS = {
    "family", "localized_family", "file_path", "weight", "glyph_coverage",
    "license_status", "approval_status"
}
# Split tokens keep removed legacy family names out of reusable instructions while
# still enforcing the project-wide hard gate.
FORBIDDEN_FONT_PARTS = (
    ("思源", "宋体"),
    ("source", "han", "serif"),
    ("noto", "serif", "cjk"),
)
CONCEPT_TEMPLATES = {
    "S": {"canvas_size": "2000x4000", "banner_size": "2000x1000", "card_size": "904x904"},
    "P": {"canvas_size": "2000x6700", "banner_size": "2000x1000", "card_size": "904x1808"},
}
CONCEPT_SLOT_ROLES = {
    "core_function", "user_benefit", "material_or_structure", "usage_scene",
    "audience_fit", "differentiation_or_trust"
}


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def assets_of(plan):
    return plan.get("assets", plan.get("images", []))


def normalize(value):
    return "".join(ch for ch in str(value).casefold() if ch.isalnum())


def forbidden_font_hits(value):
    text = normalize(value)
    return ["".join(parts) for parts in FORBIDDEN_FONT_PARTS if normalize("".join(parts)) in text]


def all_strings(value):
    if isinstance(value, dict):
        for key, item in value.items():
            yield str(key)
            yield from all_strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from all_strings(item)
    elif isinstance(value, str):
        yield value


def resolved(root, value):
    path = Path(value)
    return path if path.is_absolute() else root / path


def expected_size(asset_type, policy):
    return policy["fixed_delivery"].get(asset_type)


def validate_concept_presentation(plan, failures):
    concept = plan.get("concept_presentation")
    if plan.get("run_profile") != "auto_concept" and concept is None:
        return
    if not isinstance(concept, dict) or concept.get("enabled") is not True:
        failures.append({"asset_id": None, "gate": "missing_concept_presentation"})
        return
    if concept.get("presentation_only") is not True or concept.get("production_approval") is not False:
        failures.append({"asset_id": None, "gate": "concept_authorization_boundary"})

    recommended = concept.get("recommended_direction_id")
    if recommended not in {"D1", "D2", "D3"}:
        failures.append({"asset_id": None, "gate": "concept_recommended_direction"})
    asset_index = {asset.get("asset_id"): asset for asset in assets_of(plan)}
    samples = concept.get("comparison_samples")
    if not isinstance(samples, list) or len(samples) != 3:
        failures.append({"asset_id": None, "gate": "concept_sample_count"})
    else:
        sample_directions = [item.get("direction_id") for item in samples if isinstance(item, dict)]
        if set(sample_directions) != {"D1", "D2", "D3"} or len(sample_directions) != 3:
            failures.append({"asset_id": None, "gate": "concept_sample_directions"})
        for sample in samples:
            if not isinstance(sample, dict):
                failures.append({"asset_id": None, "gate": "concept_sample_fields"})
                continue
            asset_id = sample.get("asset_id")
            asset = asset_index.get(asset_id)
            if not asset or asset.get("direction_id") != sample.get("direction_id"):
                failures.append({"asset_id": asset_id, "gate": "concept_sample_asset_binding"})
            if not sample.get("prompt_package_id"):
                failures.append({"asset_id": asset_id, "gate": "concept_sample_prompt_binding"})

    overview = concept.get("selling_point_overview")
    if not isinstance(overview, dict):
        failures.append({"asset_id": None, "gate": "concept_overview_missing"})
    else:
        template = overview.get("template")
        expected = CONCEPT_TEMPLATES.get(template)
        if not expected:
            failures.append({"asset_id": None, "gate": "concept_overview_template"})
        else:
            for field, value in expected.items():
                if overview.get(field) != value:
                    failures.append({"asset_id": None, "gate": f"concept_overview_{field}", "expected": value})
        fixed = {"grid": "2x3", "outer_margin": 80, "gap": 32, "card_safe_margin": 48}
        for field, value in fixed.items():
            if overview.get(field) != value:
                failures.append({"asset_id": None, "gate": f"concept_overview_{field}", "expected": value})
        if overview.get("direction_id") != recommended:
            failures.append({"asset_id": None, "gate": "concept_overview_direction"})
        if overview.get("single_card_ratio") is not True or overview.get("native_composition") is not True:
            failures.append({"asset_id": None, "gate": "concept_overview_mixed_ratio"})
        slots = overview.get("slots")
        if not isinstance(slots, list) or len(slots) != 6:
            failures.append({"asset_id": None, "gate": "concept_overview_slot_count"})
        elif {slot.get("role") for slot in slots if isinstance(slot, dict)} != CONCEPT_SLOT_ROLES:
            failures.append({"asset_id": None, "gate": "concept_overview_slot_roles"})

    preview = concept.get("a_plus_preview")
    if not isinstance(preview, dict):
        failures.append({"asset_id": None, "gate": "concept_a_plus_preview_missing"})
    else:
        if preview.get("direction_id") != recommended:
            failures.append({"asset_id": None, "gate": "concept_a_plus_preview_direction"})
        if preview.get("canvas_size") != "1500x6000":
            failures.append({"asset_id": None, "gate": "concept_a_plus_preview_size"})
        if preview.get("module_heights") != [1000, 900, 1000, 1100, 1000, 1000]:
            failures.append({"asset_id": None, "gate": "concept_a_plus_modules"})
        if preview.get("final_a_plus_asset_size_unchanged") != "1536x640":
            failures.append({"asset_id": None, "gate": "concept_a_plus_final_contract"})


def main():
    parser = ArgumentParser()
    parser.add_argument("--plan", required=True)
    parser.add_argument("--root")
    parser.add_argument("--copy-lock")
    parser.add_argument("--report")
    args = parser.parse_args()

    script_root = Path(__file__).resolve().parent
    policy = load_json(script_root / "listing-content-policy.json")
    main_policy = load_json(script_root / "main-image-policy.json")
    plan_path = Path(args.plan)
    root = Path(args.root) if args.root else plan_path.parent
    plan = load_json(plan_path)
    copy_entries = {}
    if args.copy_lock:
        lock = load_json(args.copy_lock)
        copy_entries = {item.get("copy_id"): item for item in lock.get("entries", [])}

    failures = []
    for hit in {hit for text in all_strings(plan) for hit in forbidden_font_hits(text)}:
        failures.append({"asset_id": None, "gate": "forbidden_font", "detail": hit})

    seen = set()
    for asset in assets_of(plan):
        asset_id = asset.get("asset_id", asset.get("id", "unknown"))
        asset_type = asset.get("asset_type")
        if asset_id in seen:
            failures.append({"asset_id": asset_id, "gate": "duplicate_asset_id"})
        seen.add(asset_id)

        size = expected_size(asset_type, policy)
        if not size:
            failures.append({"asset_id": asset_id, "gate": "unsupported_asset_type", "detail": asset_type})
        elif asset.get("final_size") != size:
            failures.append({"asset_id": asset_id, "gate": "fixed_delivery", "expected": size})

        final_format = str(asset.get("final_format", policy["default_format"])).upper()
        if final_format not in {"PNG", "JPG", "JPEG"}:
            failures.append({"asset_id": asset_id, "gate": "final_format", "detail": final_format})

        visible_ids = asset.get("visible_copy_ids", [])
        blocked_ids = set(asset.get("blocked_copy_ids", []))
        if blocked_ids.intersection(visible_ids):
            failures.append({"asset_id": asset_id, "gate": "copy_visible_and_blocked"})
        for copy_id in visible_ids:
            if copy_entries:
                entry = copy_entries.get(copy_id)
                if not entry or entry.get("status") not in VISIBLE_STATUSES:
                    failures.append({"asset_id": asset_id, "gate": "copy_not_approved", "copy_id": copy_id})

        authorization = asset.get("evidence_authorization")
        if authorization and authorization not in EVIDENCE_AUTHORIZATIONS:
            failures.append({"asset_id": asset_id, "gate": "evidence_authorization", "detail": authorization})

        for field in ("brand_asset_ids", "layout_regions", "safe_area"):
            if field not in asset:
                failures.append({"asset_id": asset_id, "gate": f"missing_{field}"})
        if asset_type == "a_plus_pc" and not asset.get("brand_asset_ids"):
            failures.append({"asset_id": asset_id, "gate": "a_plus_approved_brand_assets"})

        fonts = asset.get("fonts", asset.get("font_assets", []))
        if visible_ids and not fonts:
            failures.append({"asset_id": asset_id, "gate": "missing_font_record"})
        for font in fonts:
            if not isinstance(font, dict):
                failures.append({"asset_id": asset_id, "gate": "font_record_must_be_object"})
                continue
            missing = sorted(FONT_FIELDS - set(font))
            if missing:
                failures.append({"asset_id": asset_id, "gate": "font_fields", "detail": missing})
            path = font.get("file_path")
            if path and not resolved(root, path).exists():
                failures.append({"asset_id": asset_id, "gate": "font_file_missing", "detail": path})
            if font.get("approval_status") != "approved":
                failures.append({"asset_id": asset_id, "gate": "font_not_approved"})
            if not font.get("glyph_coverage") or not font.get("license_status"):
                failures.append({"asset_id": asset_id, "gate": "font_evidence_incomplete"})
            if font.get("fallback_used") not in (None, False):
                failures.append({"asset_id": asset_id, "gate": "unrecorded_font_fallback"})

        attempts = int(asset.get("attempt_count", 0))
        if attempts > 2:
            failures.append({"asset_id": asset_id, "gate": "attempt_limit", "detail": attempts})
        if attempts >= 2 and asset.get("qa_status") != "pass" and asset.get("production_status") != "failed_attempt_limit":
            failures.append({"asset_id": asset_id, "gate": "attempt_limit_status"})

        if asset_type == "main":
            if normalize(asset.get("background")) not in {"purewhite", "ffffff", "white"}:
                failures.append({"asset_id": asset_id, "gate": "main_background"})
            if asset.get("product_only") is not True:
                failures.append({"asset_id": asset_id, "gate": "main_product_only"})
            if asset.get("product_complete") is not True:
                failures.append({"asset_id": asset_id, "gate": "main_product_complete"})
            try:
                coverage = float(asset.get("product_coverage_ratio"))
            except (TypeError, ValueError):
                coverage = -1
            if not main_policy["product_coverage_min"] <= coverage <= main_policy["product_coverage_max"]:
                failures.append({"asset_id": asset_id, "gate": "main_product_coverage", "detail": coverage})
            if visible_ids or asset.get("visible_text"):
                failures.append({"asset_id": asset_id, "gate": "main_visible_copy"})
            if asset.get("logo_visible") not in (None, False):
                failures.append({"asset_id": asset_id, "gate": "main_extra_logo"})
            if asset.get("graphics_visible") not in (None, False):
                failures.append({"asset_id": asset_id, "gate": "main_marketing_graphics"})

    validate_concept_presentation(plan, failures)
    report = {"status": "pass" if not failures else "fail", "failures": failures, "assets": len(assets_of(plan))}
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))
    raise SystemExit(1 if failures else 0)


if __name__ == "__main__":
    main()
