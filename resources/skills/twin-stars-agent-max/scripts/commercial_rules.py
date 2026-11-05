"""Commercial workflow v1 checks; records never substitute for inspecting pixels."""
from copy import deepcopy
import hashlib
import json
import math
import re

GRADES = {"S": ("L1", 98, 4), "A": ("L2", 85, 3), "B": ("L3", 75, 2), "C": ("L4", 75, 2)}
WEIGHTS = {"product_requirements": 25, "physical_logic": 20, "typography": 20,
           "composition_expression": 25, "image_quality": 10}
MODULES = [("function", "1:1"), ("material_detail", "1:1"), ("material_exploded", "1:1"),
           ("main_adjustment", "1:1"), ("main_comparison", "1:1"), ("poster", "5:4"),
           ("dimensions", "21:9"), ("certification", "21:9"),
           ("aplus_adjustment", "21:9"), ("aplus_comparison", "21:9")]
CHOICES = ("grade", "generation_route", "sample_mode", "mobile_enabled", "source_export")
LOVART_MODEL = "vertex/nano-banana-2-1"
BRIEF_VERTICAL_STACK = "brief_vertical_stack"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def user_source(source):
    return (isinstance(source, dict) and source.get("type") == "user_message"
            and all(isinstance(source.get(k), str) and source[k].strip() for k in ("reference", "quote")))


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                     separators=(",", ":")).encode()).hexdigest()


def enabled(policy):
    return "commercial_workflow" in policy


def defaults():
    return {"version": 1, "document_grades": [], "grade": None, "generation_route": None,
            "sample_mode": None, "mobile_enabled": False,
            "integrated_preview_layout": BRIEF_VERTICAL_STACK,
            "source_export": {"enabled": False, "formats": [], "asset_ids": []}, "confirmation": None}


def choices(options):
    return {key: deepcopy(options.get(key)) for key in CHOICES}


def validate_options(policy, confirmed=True):
    if not enabled(policy):
        return None
    options = policy["commercial_workflow"]
    require(isinstance(options, dict) and type(options.get("version")) is int and options["version"] == 1,
            "unsupported commercial workflow version")
    require("integrated_preview_layout" not in options or options["integrated_preview_layout"] == BRIEF_VERTICAL_STACK,
            "unsupported integrated preview layout")
    grades = options.get("document_grades")
    require(isinstance(grades, list), "read and record document_grades before choosing project grade")
    for row in grades:
        require(isinstance(row, dict) and row.get("grade") in GRADES
                and all(row.get(k) for k in ("path", "locator", "quote")), "document grade needs source and locator")
    if not grades:
        require(options.get("document_grade_gap") in {"missing", "no_document", "unreadable"},
                "missing document grade must be explicitly recorded")
    require(type(options.get("mobile_enabled")) is bool, "mobile_enabled must be explicit boolean")
    export = options.get("source_export")
    require(isinstance(export, dict) and type(export.get("enabled")) is bool,
            "source export requires an explicit choice")
    formats, ids = export.get("formats"), export.get("asset_ids")
    require(isinstance(formats, list) and len(set(formats)) == len(formats)
            and set(formats) <= {"psd", "psb"}, "source formats must be psd and/or psb")
    require(isinstance(ids, list) and all(isinstance(a, str) and a for a in ids)
            and len(set(ids)) == len(ids), "source export asset IDs must be unique")
    require(bool(formats) == export["enabled"] and bool(ids) == export["enabled"],
            "disabled export must have no scope; enabled export needs formats and asset IDs")
    if confirmed:
        require(options.get("grade") in GRADES, "choose one project grade S/A/B/C")
        routes = {"lovart", "builtin_imagegen"}
        if policy.get("studio_adapter_version") == 1:
            routes.add("model_api")
        require(options.get("generation_route") in routes, "choose generation route")
        require(options.get("sample_mode") in {"single", "integrated_set"}, "choose representative sample mode")
        confirmation = options.get("confirmation") or {}
        require(user_source(confirmation.get("source")) and confirmation.get("choices") == choices(options),
                "explicit user confirmation must bind current grade, route, samples, mobile and export choices")
    return options


def attempt_limit(policy):
    return GRADES[validate_options(policy)["grade"]][2] if enabled(policy) else 2


def engine(policy):
    if not enabled(policy):
        return "codex_builtin_imagegen"
    route = validate_options(policy)["generation_route"]
    return "studio_model_api" if route == "model_api" else "lovart" if route == "lovart" else "codex_builtin_imagegen"


def direction_fingerprint(rows):
    return fingerprint(rows)


def validate_outline(policy, directions):
    if not enabled(policy):
        return
    rows = directions.get("directions", [])
    require({r.get("direction_id") for r in rows} == {"D1", "D2", "D3"} and len(rows) == 3,
            "commercial exploration requires exactly three directions")
    axes = ("core_concept", "visual_organization", "photography_or_expression")
    for row in rows:
        require(all(isinstance(row.get(k), str) and row[k].strip() for k in axes), "outline needs three expression axes")
        rules = row.get("style_rules", {})
        require(all(rules.get(k) for k in ("lighting", "color", "materials", "layout")),
                "outline needs lighting, tone, material and typography/layout rules")
        require(row.get("set_rhythm") and row.get("protected_items"), "outline needs set rhythm and product/cast protection")
    for i, left in enumerate(rows):
        for right in rows[i + 1:]:
            require(sum(left[k].strip() != right[k].strip() for k in axes) >= 2,
                    "directions must differ on at least two expression axes; actual images still require inspection")
    approval = directions.get("outline_confirmation", {})
    require(user_source(approval.get("source")) and approval.get("directions_sha256") == direction_fingerprint(rows),
            "confirm current three-direction visual outline before generation")


def sample_ids(rows, policy):
    mode = validate_options(policy)["sample_mode"]
    result = []
    for did in ("D1", "D2", "D3"):
        group = [row for row in rows.values() if row.get("direction_id") == did]
        candidates = [r for r in group if r.get("sample_role") == ("integrated_preview" if mode == "integrated_set" else "hero")]
        require(len(candidates) == 1, f"{mode} requires one designated sample for {did}")
        result.append(candidates[0]["asset_id"])
    return result


def _matches_ratio(value, width, height):
    match = re.fullmatch(r"([1-9][0-9]*):([1-9][0-9]*)", value) if isinstance(value, str) else None
    return match is not None and width * int(match[2]) == height * int(match[1])


def integrated_preview_geometry(modules):
    """Use the first brief width and the sum of unscaled brief heights, in order."""
    require(isinstance(modules, list) and modules, "integrated preview needs the actual ordered brief images")
    seen = set()
    for module in modules:
        require(isinstance(module, dict), "preview image must be an object")
        module_id = module.get("module_id")
        require(isinstance(module_id, str) and module_id.strip() and module_id not in seen,
                "preview image module_id must be nonempty and unique")
        seen.add(module_id)
        require(all(type(module.get(key)) is int and module[key] > 0 for key in ("width", "height")),
                "preview image width and height must be positive integers from the brief")
        if "aspect_ratio" in module:
            require(_matches_ratio(module["aspect_ratio"], module["width"], module["height"]),
                    "preview image aspect_ratio must match its brief dimensions")
        provenance = module.get("source")
        require(isinstance(module.get("expression"), str) and module["expression"].strip(),
                "preview image needs its brief-derived expression")
        require(isinstance(provenance, dict) and provenance.get("status") == "supplied"
                and isinstance(provenance.get("reference"), str) and provenance["reference"].strip(),
                "preview image dimensions and content need a concrete supplied brief source")
    width, height = modules[0]["width"], sum(module["height"] for module in modules)
    divisor = math.gcd(width, height)
    return {"width": width, "height": height, "aspect_ratio": f"{width // divisor}:{height // divisor}",
            "image_count": len(modules)}


def validate_assets(policy, rows):
    if not enabled(policy):
        return
    options = validate_options(policy)
    brief_layouts = []
    for row in rows:
        require("quality_grade" not in row or row["quality_grade"] == options["grade"], "project uses one uniform grade")
        require(row.get("audience_variant") != "mobile" or options["mobile_enabled"], "mobile assets are not authorized")
        if row.get("sample_role") == "integrated_preview":
            require(options["sample_mode"] == "integrated_set" and row.get("deliverable") is False,
                    "integrated preview must not be a final deliverable")
            modules = row.get("preview_modules", [])
            if options.get("integrated_preview_layout") == BRIEF_VERTICAL_STACK:
                geometry = integrated_preview_geometry(modules)
                require(all(type(row.get(key)) is int and row[key] > 0 for key in ("width", "height")),
                        "integrated preview canvas dimensions must be positive integers")
                require(row["width"] * geometry["height"] == row["height"] * geometry["width"],
                        "integrated preview canvas must follow first brief width : sum of brief heights")
                if "aspect_ratio" in row:
                    require(_matches_ratio(row["aspect_ratio"], geometry["width"], geometry["height"]),
                            "integrated preview aspect_ratio must match its brief-derived canvas")
                brief_layouts.append([{key: module[key] for key in ("module_id", "width", "height", "source")}
                                      for module in modules])
                continue
            # Unmarked existing projects retain their approved ten-module contract.
            require(row["width"] * 5 == row["height"] * 4, "integrated preview canvas must be 4:5")
            require(len(modules) == 10 and [(m.get("module_id"), m.get("aspect_ratio")) for m in modules] == MODULES,
                    "integrated preview needs the ordered ten modules and their specified ratios")
            for module in modules:
                provenance = module.get("source", {})
                require(module.get("expression") and isinstance(provenance, dict)
                        and provenance.get("status") in {"supplied", "missing", "inapplicable"}
                        and provenance.get("reference"), "module needs expression and concrete supplied source or explicit gap")
                if provenance["status"] != "supplied":
                    require(module.get("replacement"), "missing/inapplicable module needs a confirmed replacement")
                if module.get("replacement"):
                    require(user_source(module.get("replacement_confirmation")), "confirm replacement for missing/inapplicable module")
    require(not brief_layouts or all(layout == brief_layouts[0] for layout in brief_layouts),
            "three integrated directions must use the same ordered brief images, dimensions and sources")
    ids = {row["asset_id"] for row in rows if row.get("deliverable", True)}
    require(set(options["source_export"]["asset_ids"]) <= ids, "source export scope must contain real final assets")
    sample_ids({row["asset_id"]: row for row in rows}, policy)


def validate_score(policy, review):
    if not enabled(policy):
        return
    options = validate_options(policy)
    report = review.get("quality_score", {})
    require(report.get("grade") == options["grade"], "score must use the confirmed project grade")
    dimensions = report.get("dimensions", {})
    require(set(dimensions) == set(WEIGHTS), "score needs all five rubric dimensions")
    total = 0
    for key, maximum in WEIGHTS.items():
        item = dimensions[key]
        value = item.get("score")
        require(type(value) in (int, float) and math.isfinite(value) and 0 <= value <= maximum
                and item.get("observations"), f"invalid score/evidence for {key}")
        require(value == maximum or item.get("deduction_reason"), f"explain deductions for {key}")
        total += value
    require(type(report.get("total")) in (int, float) and math.isfinite(report["total"])
            and abs(report["total"] - total) < 1e-8, "score total must equal dimension sum")
    require(total >= GRADES[options["grade"]][1], "image score below project grade threshold")


def validate_lovart_result(payload):
    result = payload.get("lovart_result", {})
    require(result.get("task_id") or result.get("artifact_id") or result.get("tool_result_reference"),
            "Lovart result needs real tool/task/artifact reference")
    require(result.get("status") in {"completed", "failed", "moderated"}, "pending Lovart calls remain reserved until reconciled")
    if payload.get("status") == "candidate":
        require(result["status"] == "completed" and result.get("url") and result.get("project_id"), "candidate needs completed Lovart project/artifact URL")
        require(result.get("model") == LOVART_MODEL and result.get("resolution") == "2K",
                "Lovart must record actual Nano Banana 2.1 / 2K result")


def review_standard(policy):
    options = validate_options(policy)
    return {"grade": options["grade"], "minimum_score": GRADES[options["grade"]][1],
            "weights": dict(WEIGHTS), "hard_failures_cannot_be_averaged": True}
