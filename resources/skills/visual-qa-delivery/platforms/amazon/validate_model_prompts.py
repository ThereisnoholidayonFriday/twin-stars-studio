"""Validate legacy dual-model packages and V5.1 single universal prompts."""

from argparse import ArgumentParser
from pathlib import Path
import hashlib
import json
import re

from validate_amazon_content import (
    VISIBLE_STATUSES, all_strings, assets_of, forbidden_font_hits, load_json, resolved
)


DIRECTIONS = {"D1", "D2", "D3"}
MODELS = {"gpt-image-2", "gemini-3.1-flash-image"}
SOURCE_MODES = {"reference_reverse", "direction_synthesis"}
CONFIDENCE = {"low", "medium", "high"}
SECTIONS = [
    "任务定义", "第一印象与情绪目标", "情绪视觉触发器", "参考图角色", "主体", "场景", "产品角度", "构图", "镜头参数", "光影",
    "色彩", "材质", "氛围", "文案与Logo", "画面质量", "尺寸比例", "必须保持", "禁止内容"
]
CAMERA_FIELDS = {
    "camera_brand", "body_type", "focal_length", "aperture", "depth_of_field", "iso",
    "camera_to_subject_distance"
}
PLACEHOLDERS = {
    "PROJECT_ID", "ASSET_ID", "VERSION", "PROMPT_PACKAGE_ITEM_ID", "TODO", "TBD",
    "PLACEHOLDER", "COMPLETE_INDEPENDENT_CHINESE_PROMPT"
}
FIXED_SIZES = {"main": "2000x2000", "secondary": "2000x2000", "a_plus_pc": "1536x640"}
REFERENCE_FIELDS = {
    "reference_id", "direction_id", "source_url", "source_name", "retrieved_at", "reference_role",
    "allowed_visual_controls", "forbidden_controls", "hard_gates_passed", "score", "validity_status",
    "selection_reason", "risk_notes"
}
EMOTION_FIELDS = {
    "first_glance_keywords", "primary_emotion", "secondary_emotion", "first_visual_focus",
    "second_visual_focus", "three_second_takeaway", "emotional_intensity",
    "visual_emotion_triggers", "avoid_emotions"
}
TRIGGER_FIELDS = {"composition", "camera", "lighting", "color", "materials", "scene", "typography_layout", "people"}
V51_SECTIONS = [
    "任务定义", "图需任务与卖点", "套图角色与差异锁", "第一印象与情绪", "唯一产品参考图角色",
    "产品证据与绝对保持", "场景真值", "人物设定", "产品摆放与互动", "构图与镜头", "光影", "色彩",
    "材质", "一体化排版与图文关系", "批准文案与Logo", "创意与品牌记忆", "画面质量", "尺寸与安全区",
    "必须保持", "禁止内容", "输出前自检"
]
UNIVERSAL_TARGETS = {"codex_builtin", "gpt_image_2", "banana_2", "liblibai"}
LEGACY_PROMPT_FIELDS = {"builtin_image", "gpt_image_2", "banana_2", "liblibai_generic", "portable_full_prompt", "provider_prompt_sha256"}
STYLE_DNA_FIELDS = {"palette_tonality", "lighting", "materials", "scene_language", "typography_layout", "camera_mood"}


def add(failures, asset_id, gate, detail=None):
    item = {"asset_id": asset_id, "gate": gate}
    if detail is not None:
        item["detail"] = detail
    failures.append(item)


def has_chinese(text):
    return any("\u4e00" <= char <= "\u9fff" for char in str(text))


def prompt_is_complete(record):
    prompt = record.get("prompt_zh", "") if isinstance(record, dict) else ""
    sections = record.get("sections", {}) if isinstance(record, dict) else {}
    if not isinstance(sections, dict) or list(sections) != SECTIONS:
        return False
    if not prompt.strip() or not has_chinese(prompt):
        return False
    positions = [prompt.find(f"【{name}】") for name in SECTIONS]
    return all(value >= 0 for value in positions) and positions == sorted(positions)


def validate_camera(asset_id, analysis, failures):
    estimates = analysis.get("camera_estimates", {}) if isinstance(analysis, dict) else {}
    if set(estimates) != CAMERA_FIELDS:
        add(failures, asset_id, "camera_estimate_fields", sorted(set(estimates)))
        return
    for name, record in estimates.items():
        if not isinstance(record, dict) or not record.get("value"):
            add(failures, asset_id, "camera_estimate_value", name)
        elif record.get("basis") != "visual_estimate":
            add(failures, asset_id, "camera_estimate_basis", name)
        elif record.get("confidence") not in CONFIDENCE:
            add(failures, asset_id, "camera_estimate_confidence", name)


def validate_model(asset, model_key, model_id, failures):
    asset_id = asset.get("asset_id")
    record = asset.get(model_key)
    if not isinstance(record, dict):
        add(failures, asset_id, "missing_model_prompt", model_id)
        return
    if record.get("model_id") != model_id:
        add(failures, asset_id, "model_id", model_key)
    if not prompt_is_complete(record):
        add(failures, asset_id, "prompt_not_complete_or_ordered", model_key)
    prompt = record.get("prompt_zh", "")
    if any(token in prompt for token in PLACEHOLDERS) or "<" in prompt or ">" in prompt:
        add(failures, asset_id, "prompt_placeholder", model_key)


def validate_reference_sets(package, failures):
    sets = package.get("direction_reference_sets")
    if not isinstance(sets, dict) or set(sets) != DIRECTIONS:
        add(failures, None, "direction_reference_sets")
        return {}
    current_contract = package.get("schema_version") == "2.0"
    seen, total, valid_ids = set(), 0, {}
    for direction in sorted(DIRECTIONS):
        references = sets.get(direction)
        count_valid = isinstance(references, list) and (len(references) >= 50 if current_contract else 12 <= len(references) <= 18)
        if not count_valid:
            add(failures, None, "direction_reference_count", {"direction": direction, "count": len(references) if isinstance(references, list) else None})
            references = references if isinstance(references, list) else []
        total += len(references)
        valid_ids[direction] = set()
        for reference in references:
            if not isinstance(reference, dict) or REFERENCE_FIELDS - set(reference):
                add(failures, None, "direction_reference_fields", direction)
                continue
            reference_id = reference.get("reference_id")
            if not reference_id or reference_id in seen:
                add(failures, None, "direction_reference_reuse", reference_id)
            seen.add(reference_id)
            valid_ids[direction].add(reference_id)
            score, status = reference.get("score"), reference.get("validity_status")
            if reference.get("direction_id") != direction:
                add(failures, reference_id, "direction_reference_owner")
            if reference.get("hard_gates_passed") is not True:
                add(failures, reference_id, "direction_reference_hard_gate")
            score_valid = isinstance(score, (int, float)) and score >= 70
            if not score_valid:
                add(failures, reference_id, "direction_reference_score")
            if (not score_valid or status not in {"core", "auxiliary"} or
                    (status == "core" and score < 80) or
                    (status == "auxiliary" and not 70 <= score < 80)):
                add(failures, reference_id, "direction_reference_status")
            if not reference.get("source_url") or not reference.get("source_name") or not reference.get("retrieved_at") or not reference.get("selection_reason"):
                add(failures, reference_id, "direction_reference_traceability")
            if not reference.get("allowed_visual_controls") or not reference.get("forbidden_controls"):
                add(failures, reference_id, "direction_reference_controls")
    total_valid = total >= 150 if current_contract else 36 <= total <= 54
    if not total_valid:
        add(failures, None, "total_reference_count", total)
    return valid_ids


def validate_emotion(asset_id, contract, plan_contract, models, failures):
    if not isinstance(contract, dict) or EMOTION_FIELDS - set(contract):
        add(failures, asset_id, "first_impression_fields")
        return
    if contract != plan_contract:
        add(failures, asset_id, "first_impression_plan_mismatch")
    keywords = contract.get("first_glance_keywords")
    if not isinstance(keywords, list) or len(keywords) != 3 or len(set(keywords)) != 3 or not all(str(value).strip() for value in keywords):
        add(failures, asset_id, "first_glance_keywords")
    for field in ("primary_emotion", "first_visual_focus", "second_visual_focus", "three_second_takeaway"):
        if not str(contract.get(field, "")).strip():
            add(failures, asset_id, "first_impression_value", field)
    intensity = contract.get("emotional_intensity")
    if not isinstance(intensity, int) or not 1 <= intensity <= 5:
        add(failures, asset_id, "emotional_intensity")
    avoid = contract.get("avoid_emotions")
    if not isinstance(avoid, list) or not avoid:
        add(failures, asset_id, "avoid_emotions")
    triggers = contract.get("visual_emotion_triggers")
    if not isinstance(triggers, dict) or set(triggers) != TRIGGER_FIELDS or not all(str(value).strip() for value in triggers.values()):
        add(failures, asset_id, "emotion_visual_triggers")
        return
    targets = [*keywords, contract.get("primary_emotion"), contract.get("first_visual_focus"), contract.get("three_second_takeaway"), *avoid]
    for model_key, model in models.items():
        goal = model.get("sections", {}).get("第一印象与情绪目标", "") if isinstance(model, dict) else ""
        trigger_text = model.get("sections", {}).get("情绪视觉触发器", "") if isinstance(model, dict) else ""
        if not all(str(value) in goal for value in targets if value):
            add(failures, asset_id, "emotion_prompt_goal", model_key)
        if not all(str(value) in trigger_text for value in triggers.values()):
            add(failures, asset_id, "emotion_prompt_triggers", model_key)


def validate_v51_universal(plan, package, failures):
    if package.get("prompt_output_mode") != "single_universal_prompt" or set(package.get("compatible_targets", [])) != UNIVERSAL_TARGETS:
        add(failures, None, "prompt_package_output_mode")
    if any(field in package for field in ("execution_model_id", "prompt_export_model_ids")):
        add(failures, None, "legacy_prompt_package_fields")
    if package.get("prompt_section_order") != V51_SECTIONS:
        add(failures, None, "package_section_order")
    planned = {item.get("asset_id"): item for item in assets_of(plan)}
    packaged = package.get("assets", [])
    records = {item.get("asset_id"): item for item in packaged}
    if len(records) != len(packaged) or set(records) != set(planned):
        add(failures, None, "asset_coverage")
    parameter_pattern = r"(?i)(\bcfg(?:\s*scale)?\b|\bsampler\b|\bsteps?\s*[:=]?\s*\d+\b|guidance\s*scale\s*[:=]?\s*\d+(?:\.\d+)?|quality\s*[:=]\s*(?:high|medium|low)|image_size\s*[:=]|采样器|采样步数|引导系数|质量档位|模型专用尺寸)"
    for asset_id, planned_asset in planned.items():
        record = records.get(asset_id, {})
        legacy = sorted(LEGACY_PROMPT_FIELDS.intersection(record))
        if legacy:
            add(failures, asset_id, "legacy_provider_prompt_fields", legacy)
        if record.get("target_mode") != "model_neutral" or set(record.get("compatible_targets", [])) != UNIVERSAL_TARGETS:
            add(failures, asset_id, "universal_prompt_target_contract")
        prompt = str(record.get("prompt_zh", ""))
        sections = record.get("sections", {})
        if not prompt.strip() or not has_chinese(prompt) or list(sections) != V51_SECTIONS or any(not str(sections.get(name, "")).strip() for name in V51_SECTIONS):
            add(failures, asset_id, "universal_prompt_not_complete_or_ordered")
        if record.get("self_contained") is not True or record.get("input_contract") != "one_product_image_plus_complete_prompt":
            add(failures, asset_id, "universal_prompt_input_contract")
        style = record.get("style_identity", {})
        dna = style.get("style_dna", {}) if isinstance(style, dict) else {}
        style_values = [style.get("style_archetype"), style.get("whole_set_tone"), *dna.values()] if isinstance(dna, dict) else []
        if not isinstance(style, dict) or style.get("branch_basis") != "overall_visual_tonality" or not isinstance(dna, dict) or set(dna) != STYLE_DNA_FIELDS or any(not str(value).strip() or str(value) not in prompt for value in style_values):
            add(failures, asset_id, "prompt_whole_set_style_identity")
        attachments = record.get("attachments", [])
        if len(attachments) != 1 or attachments[0].get("role") != "product_identity" or attachments[0].get("reference_id") != planned_asset.get("portable_product_reference_id"):
            add(failures, asset_id, "single_product_attachment")
        prompt_hash = hashlib.sha256(prompt.encode("utf-8")).hexdigest()
        if record.get("prompt_sha256") != prompt_hash or record.get("compiled_prompt_sha256") != prompt_hash:
            add(failures, asset_id, "universal_prompt_hash")
        if record.get("final_size") != planned_asset.get("final_size"):
            add(failures, asset_id, "plan_package_mismatch", "final_size")
        if "parameters" in record or re.search(parameter_pattern, prompt):
            add(failures, asset_id, "universal_prompt_model_parameters")
        for entry in record.get("approved_copy", []):
            text = str(entry.get("exact_text", entry.get("text", "")))
            count = entry.get("required_occurrences", 1)
            if text and prompt.count(text) != count:
                add(failures, asset_id, "prompt_copy_occurrences", entry.get("copy_id"))


def main():
    parser = ArgumentParser()
    parser.add_argument("--plan", required=True)
    parser.add_argument("--prompt-package", required=True)
    parser.add_argument("--root")
    parser.add_argument("--copy-lock")
    parser.add_argument("--report")
    args = parser.parse_args()

    plan_path = Path(args.plan)
    root = Path(args.root) if args.root else plan_path.parent
    plan = load_json(plan_path)
    package = load_json(args.prompt_package)
    planned = assets_of(plan)
    packaged = package.get("assets", [])
    copy_entries = {}
    if args.copy_lock:
        lock = load_json(args.copy_lock)
        copy_entries = {item.get("copy_id"): item for item in lock.get("entries", [])}

    failures = []
    if package.get("schema_version") == "5.1":
        validate_v51_universal(plan, package, failures)
        report = {"status": "pass" if not failures else "fail", "failures": failures, "assets": len(package.get("assets", []))}
        if args.report:
            Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False))
        raise SystemExit(1 if failures else 0)

    required_meta = ("project_id", "package_version", "evidence_version", "direction_version", "asset_plan_version")
    for field in required_meta:
        if not package.get(field):
            add(failures, None, "package_metadata", field)
    if set(package.get("direction_ids", [])) != DIRECTIONS:
        add(failures, None, "package_directions")
    if set(package.get("model_ids", [])) != MODELS:
        add(failures, None, "package_models")
    if package.get("prompt_section_order") != SECTIONS:
        add(failures, None, "package_section_order")
    direction_reference_ids = validate_reference_sets(package, failures)

    plan_ids = [item.get("asset_id") for item in planned]
    package_ids = [item.get("asset_id") for item in packaged]
    if len(plan_ids) != len(set(plan_ids)) or len(package_ids) != len(set(package_ids)):
        add(failures, None, "duplicate_asset_id")
    if set(plan_ids) != set(package_ids):
        add(failures, None, "asset_coverage", {"planned": len(plan_ids), "packaged": len(package_ids)})

    groups = {}
    for asset in planned:
        groups.setdefault((asset.get("asset_type"), asset.get("sequence")), set()).add(asset.get("direction_id"))
    for key, directions in groups.items():
        if directions != DIRECTIONS:
            add(failures, None, "three_direction_asset_set", {"asset": key, "directions": sorted(directions)})

    plan_by_id = {item.get("asset_id"): item for item in planned}
    seen_package_ids = set()
    for asset in packaged:
        asset_id = asset.get("asset_id")
        planned_asset = plan_by_id.get(asset_id, {})
        package_id = asset.get("prompt_package_id")
        if not package_id or package_id in seen_package_ids or package_id != planned_asset.get("prompt_package_id"):
            add(failures, asset_id, "prompt_package_id")
        seen_package_ids.add(package_id)

        for field in ("direction_id", "asset_type", "sequence", "final_size", "final_format", "prompt_source_mode"):
            expected = planned_asset.get(field)
            if field == "final_format":
                expected = str(expected or "PNG").upper()
                actual = str(asset.get(field) or "PNG").upper()
            else:
                actual = asset.get(field)
            if actual != expected:
                add(failures, asset_id, "plan_package_mismatch", field)

        asset_type = asset.get("asset_type")
        if asset.get("final_size") != FIXED_SIZES.get(asset_type) or str(asset.get("final_format")).upper() != "PNG":
            add(failures, asset_id, "fixed_delivery")
        if asset.get("prompt_generation_status") != "ready" or planned_asset.get("prompt_generation_status") != "ready":
            add(failures, asset_id, "prompt_generation_status")

        bindings = asset.get("control_bindings", {})
        expected_bindings = {
            "evidence_ids": planned_asset.get("evidence_ids", []),
            "visible_copy_ids": planned_asset.get("visible_copy_ids", []),
            "brand_asset_ids": planned_asset.get("brand_asset_ids", []),
            "font_file_paths": [font.get("file_path") for font in planned_asset.get("fonts", []) if isinstance(font, dict)]
        }
        if bindings != expected_bindings:
            add(failures, asset_id, "control_bindings")

        mode = asset.get("prompt_source_mode")
        references = asset.get("prompt_reference_images", [])
        if mode not in SOURCE_MODES:
            add(failures, asset_id, "prompt_source_mode")
        elif mode == "reference_reverse":
            if not references:
                add(failures, asset_id, "missing_reference_image")
            for reference in references:
                missing = {"reference_id", "path", "sequence", "role", "authority", "allowed_visual_controls"} - set(reference)
                if missing:
                    add(failures, asset_id, "reference_fields", sorted(missing))
                path = reference.get("path")
                if not path or not resolved(root, path).is_file() or resolved(root, path).stat().st_size == 0:
                    add(failures, asset_id, "reference_unreadable", path)
                if reference.get("reference_id") not in direction_reference_ids.get(asset.get("direction_id"), set()):
                    add(failures, asset_id, "reference_wrong_direction", reference.get("reference_id"))
        elif not asset.get("source_note"):
            add(failures, asset_id, "direction_synthesis_note")

        analysis = asset.get("reverse_analysis", {})
        required_analysis = {
            "subject", "scene", "product_placement", "composition", "camera_estimates", "style_tone",
            "tonal_data", "lighting", "color_system", "material_details", "atmosphere",
            "commercial_quality", "aspect_classification"
        }
        if not isinstance(analysis, dict) or required_analysis - set(analysis):
            add(failures, asset_id, "reverse_analysis_fields")
        validate_camera(asset_id, analysis, failures)

        validate_model(asset, "gpt_image_2", "gpt-image-2", failures)
        validate_model(asset, "banana_2", "gemini-3.1-flash-image", failures)
        gpt = asset.get("gpt_image_2", {})
        banana = asset.get("banana_2", {})
        validate_emotion(
            asset_id, asset.get("first_impression_contract"), planned_asset.get("first_impression_contract"),
            {"gpt_image_2": gpt, "banana_2": banana}, failures
        )
        if gpt.get("prompt_zh") == banana.get("prompt_zh"):
            add(failures, asset_id, "prompts_not_independent")
        gpt_params = gpt.get("parameters", {})
        if gpt_params.get("quality") != "high" or gpt_params.get("output_format") != "PNG" or gpt_params.get("final_size") != asset.get("final_size"):
            add(failures, asset_id, "gpt_parameters")

        banana_params = banana.get("parameters", {})
        if banana_params.get("image_size") != "2K" or banana_params.get("final_size") != asset.get("final_size"):
            add(failures, asset_id, "banana_parameters")
        if asset_type in {"main", "secondary"}:
            if banana_params.get("native_aspect_ratio") != "1:1" or banana_params.get("postprocess") != "deterministic_scale":
                add(failures, asset_id, "banana_square_contract")
        elif asset_type == "a_plus_pc":
            crop = asset.get("a_plus_safe_crop", {})
            if (banana_params.get("native_aspect_ratio") != "21:9" or
                    banana_params.get("postprocess") != "deterministic_safe_crop" or
                    crop.get("safe_area_ratio") != "12:5" or crop.get("final_size") != "1536x640"):
                add(failures, asset_id, "banana_a_plus_crop_contract")

        approved_copy = asset.get("approved_copy", [])
        approved_ids = [item.get("copy_id") for item in approved_copy if isinstance(item, dict)]
        if set(approved_ids) != set(planned_asset.get("visible_copy_ids", [])):
            add(failures, asset_id, "approved_copy_ids")
        if asset_type == "main":
            rules = asset.get("amazon_main_rules", {})
            required_rules = {
                "pure_white_background": True, "actual_product_only": True, "no_visible_copy": True,
                "no_logo": True, "no_decorative_graphics": True, "product_complete": True
            }
            if approved_copy or any(rules.get(key) is not value for key, value in required_rules.items()) or rules.get("coverage_range") != "0.85-0.95":
                add(failures, asset_id, "amazon_main_prompt_contract")

        for copy in approved_copy:
            copy_id, text = copy.get("copy_id"), copy.get("text", "")
            entry = copy_entries.get(copy_id)
            if copy_entries and (not entry or entry.get("status") not in VISIBLE_STATUSES or entry.get("text") != text):
                add(failures, asset_id, "copy_not_approved", copy_id)
            if text and gpt.get("prompt_zh", "").count(text) != 1:
                add(failures, asset_id, "gpt_copy_exactly_once", copy_id)
            if text and text not in banana.get("prompt_zh", ""):
                add(failures, asset_id, "banana_copy_missing", copy_id)

        blocked_ids = set(planned_asset.get("blocked_copy_ids", []))
        for blocked_id in blocked_ids:
            text = copy_entries.get(blocked_id, {}).get("text")
            if text and any(text in prompt for prompt in (gpt.get("prompt_zh", ""), banana.get("prompt_zh", ""))):
                add(failures, asset_id, "blocked_copy_in_prompt", blocked_id)

    for hit in {hit for text in all_strings(package) for hit in forbidden_font_hits(text)}:
        add(failures, None, "forbidden_font", hit)

    report = {"status": "pass" if not failures else "fail", "failures": failures, "assets": len(packaged)}
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))
    raise SystemExit(1 if failures else 0)


if __name__ == "__main__":
    main()
