#!/usr/bin/env python3
"""Core deterministic validator for Twin Stars cross-category projects."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import struct
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse

try:
    from PIL import Image, ImageFilter, ImageStat
except ImportError:  # hard-failed only when V5 delivery quality inspection is requested
    Image = ImageFilter = ImageStat = None


DIRECTIONS = {"D1", "D2", "D3"}
SOURCE_STRATEGIES = {
    "direct_evidence_asset", "reference_guided_generation", "hybrid_composite",
    "integrated_full_canvas", "technical_diagram"
}
INTEGRATION_FIELDS = {
    "scale", "camera_and_horizon", "contact_and_support", "light_direction",
    "shadow", "color_spill_and_reflection", "occlusion", "depth"
}
MODELS = {"gpt-image-2", "gemini-3.1-flash-image"}
BUILTIN_MODEL = "codex_builtin_imagegen"
UNIVERSAL_PROMPT_TARGETS = {"codex_builtin", "gpt_image_2", "banana_2", "liblibai"}
LEGACY_PROMPT_FIELDS = {"builtin_image", "gpt_image_2", "banana_2", "liblibai_generic", "portable_full_prompt", "provider_prompt_sha256"}
STYLE_DNA_FIELDS = {"palette_tonality", "lighting", "materials", "scene_language", "typography_layout", "camera_mood"}
REFERENCE_FAMILIES = {
    "commerce_platform", "design_platform", "official_media", "community_platform"
}
REFERENCE_FAMILY_MINIMUM = 10
REFERENCE_MINIMUM = 50
REFERENCE_TOTAL_MINIMUM = 150
REFERENCE_DOMAIN_MINIMUM = 8
REFERENCE_DOMAINS_PER_FAMILY_MINIMUM = 2
REFERENCE_SINGLE_DOMAIN_MAX_SHARE = 0.2
VISUAL_UTILITY_MINIMUMS = {
    "commercial_scene_or_campaign": 12,
    "layout_art_direction": 10,
    "camera_and_composition": 8,
    "people_or_usage_emotion": 6,
    "material_and_lighting": 8,
    "cross_category_innovation": 6,
}
V4_HARD_GATES = {
    "product_fidelity", "requirement_fidelity", "scene_truth", "cast_fidelity",
    "integrated_generation", "creative_value", "layout_art_direction",
    "selling_point_clarity", "emotion_and_brand", "copy_ocr", "logo", "font",
    "dimensions_format", "platform_compliance",
}
V5_HARD_GATES = V4_HARD_GATES | {
    "cast_presence", "physical_logic", "copy_exactness", "image_quality"
}
V51_HARD_GATES = V5_HARD_GATES | {"shot_signature_fidelity"}
V51_SET_HARD_GATES = {
    "within_direction_visual_diversity",
    "cross_direction_selling_point_diversity",
}
VISUAL_ARGUMENT_FIELDS = {
    "proof_mode", "buyer_objection", "proof_action", "narrative_role",
    "scene_archetype", "interaction_pattern", "three_second_takeaway", "truth_boundary",
}
SHOT_SIGNATURE_FIELDS = {
    "shot_size", "product_azimuth", "camera_elevation", "perspective_family",
    "product_scale_bucket", "composition_family", "motion_or_state", "supported_view_id",
}
REQUIRED_PROMPT_SECTIONS = (
    "任务定义", "图需任务与卖点", "套图角色与差异锁", "第一印象与情绪", "唯一产品参考图角色",
    "产品证据与绝对保持", "场景真值", "人物设定", "产品摆放与互动", "构图与镜头", "光影",
    "色彩", "材质", "一体化排版与图文关系", "批准文案与Logo", "创意与品牌记忆", "画面质量",
    "尺寸与安全区", "必须保持", "禁止内容", "输出前自检",
)
WITHIN_VISUAL_FIELDS = ("proof_mode", "narrative_role", "scene_archetype", "interaction_pattern")
CROSS_SEMANTIC_FIELDS = ("narrative_role", "scene_archetype", "interaction_pattern")
WITHIN_SHOT_FIELDS = ("shot_size", "product_azimuth", "camera_elevation", "composition_family")
CROSS_SHOT_FIELDS = WITHIN_SHOT_FIELDS + ("perspective_family",)
ANGLE_FIELDS = ("product_azimuth", "camera_elevation", "perspective_family")
PROOF_MODES = {
    "direct_demonstration", "comparative_contrast", "quantified_capacity", "process_sequence",
    "close_detail", "environmental_stress", "before_after", "usage_outcome", "scale_context",
    "spatial_fit", "human_interaction", "material_evidence",
}
SHOT_SIZES = {"macro", "detail", "close", "medium_close", "medium", "medium_wide", "wide", "full"}
PRODUCT_AZIMUTHS = {"front", "front_left_3q", "left_profile", "rear_left_3q", "rear", "rear_right_3q", "right_profile", "front_right_3q"}
CAMERA_ELEVATIONS = {"worm", "low", "eye", "high", "top_down"}
PERSPECTIVE_FAMILIES = {"orthographic", "normal", "wide_angle", "telephoto_compressed", "macro", "isometric"}
PRODUCT_SCALE_BUCKETS = {"dominant", "large", "medium", "small", "detail_crop"}
COMPOSITION_FAMILIES = {"centered", "diagonal", "split", "asymmetrical", "radial", "layered_depth", "negative_space", "grid", "sequence", "comparison"}
RESOLVED_CAST_MODES = {
    "none", "hand_only", "partial_body", "single_model", "multi_person",
    "family_group", "background_people",
}
LAYOUT_BLUEPRINT_FIELDS = {
    "canvas", "safe_margin_px", "product_region", "cast_region", "copy_regions",
    "logo_region", "alignment_anchors", "reading_order", "negative_space_ratio",
    "product_visibility_min", "edge_clearance_px", "typography_tokens",
}
FORBIDDEN_FONT_PARTS = (
    ("思源", "宋体"),
    ("source", "han", "serif"),
    ("noto", "serif", "cjk"),
)
REFERENCE_FIELDS = {
    "reference_id", "direction_id", "source_family", "source_platform", "source_domain",
    "source_url", "canonical_url", "image_url", "local_path", "sha256", "source_name",
    "visual_duplicate_group", "retrieved_at", "authority", "width", "height", "format",
    "allowed_visual_controls", "forbidden_controls", "observation", "inference",
    "selection_reason", "rights_risk", "risk_notes", "reference_role", "hard_gates_passed", "score", "validity_status"
}


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def resolve(root: Path, value: str) -> Path:
    path = Path(value)
    return path if path.is_absolute() else root / path


def dimensions(path: Path) -> tuple[int, int] | None:
    with path.open("rb") as handle:
        head = handle.read(32)
        if head.startswith(b"\x89PNG\r\n\x1a\n"):
            return struct.unpack(">II", head[16:24])
        if head[:2] == b"\xff\xd8":
            handle.seek(2)
            while True:
                marker = handle.read(2)
                if len(marker) < 2:
                    return None
                if marker[0] != 0xFF:
                    continue
                while marker[1] == 0xFF:
                    marker = bytes([0xFF]) + handle.read(1)
                if marker[1] in {0xD8, 0xD9}:
                    continue
                size_raw = handle.read(2)
                if len(size_raw) < 2:
                    return None
                size = struct.unpack(">H", size_raw)[0]
                if marker[1] in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}:
                    data = handle.read(size - 2)
                    return struct.unpack(">HH", data[1:5])[::-1]
                handle.seek(size - 2, 1)
    return None


def edge_variance(path: Path) -> float | None:
    """Return a real-pixel global sharpness signal; ROI judgments remain visual gates."""
    if Image is None:
        return None
    try:
        with Image.open(path) as source:
            image = source.convert("L")
            image.thumbnail((1024, 1024))
            edges = image.filter(ImageFilter.FIND_EDGES)
            return round(float(ImageStat.Stat(edges).var[0]), 4)
    except (OSError, ValueError):
        return None


def add(failures: list[dict], gate: str, asset_id: str | None = None, detail=None) -> None:
    item = {"gate": gate}
    if asset_id:
        item["asset_id"] = asset_id
    if detail is not None:
        item["detail"] = detail
    failures.append(item)


def normalized_domain(value: str) -> str:
    host = (urlparse(value).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def normalize_text(value) -> str:
    return "".join(char for char in str(value).casefold() if char.isalnum())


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


def forbidden_font_hits(value) -> list[str]:
    text = normalize_text(value)
    return ["".join(parts) for parts in FORBIDDEN_FONT_PARTS if normalize_text("".join(parts)) in text]


def validate_reference_library(package: dict, root: Path, failures: list[dict]) -> None:
    sets = package.get("direction_reference_sets")
    if not isinstance(sets, dict) or set(sets) != DIRECTIONS:
        add(failures, "direction_reference_sets")
        return
    contract = package.get("reference_contract", {})
    v4 = package.get("schema_version") in {"4.0", "5.0", "5.1"}
    expected_contract = {
        "valid_minimum_per_direction": REFERENCE_MINIMUM,
        "valid_minimum_total": REFERENCE_TOTAL_MINIMUM,
        "source_family_minimums": {family: REFERENCE_FAMILY_MINIMUM for family in REFERENCE_FAMILIES},
        "minimum_unique_domains_per_direction": REFERENCE_DOMAIN_MINIMUM,
        "minimum_domains_per_source_family": REFERENCE_DOMAINS_PER_FAMILY_MINIMUM,
        "maximum_single_domain_share": REFERENCE_SINGLE_DOMAIN_MAX_SHARE,
        "deduplication_required": True,
    }
    if v4:
        for key, expected in expected_contract.items():
            if contract.get(key) != expected:
                add(failures, "reference_contract", detail={"field": key, "expected": expected})
        if contract.get("visual_utility_minimums") != VISUAL_UTILITY_MINIMUMS or contract.get("minimum_campaign_or_integrated_layout_references") != 12:
            add(failures, "reference_visual_utility_contract")
    elif contract != expected_contract:
        add(failures, "reference_contract")

    seen_ids, seen_urls, seen_hashes, seen_visual_groups = set(), set(), set(), set()
    total_valid = 0
    for direction in sorted(DIRECTIONS):
        references = sets.get(direction)
        if not isinstance(references, list):
            add(failures, "direction_reference_count", direction, None)
            continue
        family_counts = Counter()
        domain_counts = Counter()
        family_domains = defaultdict(set)
        utility_counts = Counter()
        integrated_layout_count = 0
        valid_count = 0
        for reference in references:
            reference_id = reference.get("reference_id") if isinstance(reference, dict) else None
            valid = isinstance(reference, dict) and not (REFERENCE_FIELDS - set(reference))
            if v4 and isinstance(reference, dict):
                v4_fields = {"primary_visual_utility", "secondary_visual_utilities", "integrated_layout_or_campaign", "visual_utility_status"}
                valid = valid and not (v4_fields - set(reference))
            if not valid:
                add(failures, "direction_reference_fields", reference_id or direction)
                continue
            if not reference_id or not reference.get("canonical_url") or not reference.get("sha256") or not reference.get("visual_duplicate_group"):
                add(failures, "reference_identity", reference_id or direction)
                valid = False
            if reference.get("direction_id") != direction:
                add(failures, "direction_reference_owner", reference_id)
                valid = False
            family = reference.get("source_family")
            if family not in REFERENCE_FAMILIES:
                add(failures, "reference_source_family", reference_id)
                valid = False
            source_url = str(reference.get("source_url", ""))
            canonical_url = str(reference.get("canonical_url", ""))
            domain = normalized_domain(source_url)
            recorded_domain = str(reference.get("source_domain", "")).lower().removeprefix("www.")
            if not domain or domain != recorded_domain or normalized_domain(canonical_url) != domain:
                add(failures, "reference_domain", reference_id)
                valid = False
            local_path = resolve(root, str(reference.get("local_path", "")))
            if not local_path.is_file() or local_path.stat().st_size == 0:
                add(failures, "reference_unreadable", reference_id, str(local_path))
                valid = False
            else:
                actual_hash = hashlib.sha256(local_path.read_bytes()).hexdigest()
                if reference.get("sha256") != actual_hash:
                    add(failures, "reference_sha256", reference_id)
                    valid = False
            if reference_id in seen_ids or canonical_url in seen_urls or reference.get("sha256") in seen_hashes or reference.get("visual_duplicate_group") in seen_visual_groups:
                add(failures, "reference_duplicate", reference_id)
                valid = False
            seen_ids.add(reference_id)
            seen_urls.add(canonical_url)
            seen_hashes.add(reference.get("sha256"))
            seen_visual_groups.add(reference.get("visual_duplicate_group"))
            minimum_score = 75 if v4 else 70
            if reference.get("hard_gates_passed") is not True or reference.get("validity_status") not in {"core", "auxiliary"} or not isinstance(reference.get("score"), (int, float)) or reference.get("score") < minimum_score:
                add(failures, "reference_validity", reference_id)
                valid = False
            utility = reference.get("primary_visual_utility")
            if v4:
                if utility in {"people_and_emotion", "usage_emotion_without_people"}:
                    utility = "people_or_usage_emotion"
                if utility not in VISUAL_UTILITY_MINIMUMS or reference.get("visual_utility_status") != "pass":
                    add(failures, "reference_visual_utility", reference_id)
                    valid = False
            if not isinstance(reference.get("width"), int) or reference.get("width") <= 0 or not isinstance(reference.get("height"), int) or reference.get("height") <= 0 or not reference.get("format"):
                add(failures, "reference_image_metadata", reference_id)
                valid = False
            required_values = ("source_platform", "image_url", "retrieved_at", "authority", "observation", "inference", "selection_reason", "rights_risk")
            if any(not str(reference.get(field, "")).strip() for field in required_values) or not reference.get("allowed_visual_controls") or not reference.get("forbidden_controls"):
                add(failures, "reference_traceability", reference_id)
                valid = False
            if valid:
                valid_count += 1
                family_counts[family] += 1
                domain_counts[domain] += 1
                family_domains[family].add(domain)
                if v4:
                    utility_counts[utility] += 1
                    integrated_layout_count += int(reference.get("integrated_layout_or_campaign") is True)
        if valid_count < REFERENCE_MINIMUM:
            add(failures, "direction_reference_count", direction, valid_count)
        for family in sorted(REFERENCE_FAMILIES):
            if family_counts[family] < REFERENCE_FAMILY_MINIMUM:
                add(failures, "reference_family_count", direction, {"family": family, "count": family_counts[family]})
            if len(family_domains[family]) < REFERENCE_DOMAINS_PER_FAMILY_MINIMUM:
                add(failures, "reference_family_domains", direction, {"family": family, "count": len(family_domains[family])})
        if len(domain_counts) < REFERENCE_DOMAIN_MINIMUM:
            add(failures, "reference_domain_count", direction, len(domain_counts))
        if valid_count and max(domain_counts.values(), default=0) / valid_count > REFERENCE_SINGLE_DOMAIN_MAX_SHARE:
            add(failures, "reference_domain_concentration", direction)
        if v4:
            for utility, minimum in VISUAL_UTILITY_MINIMUMS.items():
                if utility_counts[utility] < minimum:
                    add(failures, "reference_visual_utility_count", direction, {"utility": utility, "count": utility_counts[utility], "minimum": minimum})
            if integrated_layout_count < 12:
                add(failures, "reference_integrated_layout_count", direction, integrated_layout_count)
        total_valid += valid_count
    if total_valid < REFERENCE_TOTAL_MINIMUM:
        add(failures, "total_reference_count", detail=total_valid)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sha256_object(value) -> str:
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def prompt_is_portable(model: dict) -> bool:
    text = str(model.get("prompt_zh", "")).strip()
    forbidden_markers = (
        "{{", "}}", "PLACEHOLDER", "SHARED_PREFIX", "引用上文", "沿用通用方向", "见通用提示词",
        "再上传风格参考", "第二张参考图", "额外风格参考", "另附风格图", "参考前文", "同上",
        "再提供一张", "氛围图作为", "上传环境参考", "场景风格输入", "请上传环境参考图",
        "upload a style reference", "second reference image", "additional reference image", "use the shared prompt", "same as above", "attach one mood", "mood-board image",
    )
    lowered = text.casefold()
    sections = model.get("sections", {})
    dependency_text = "\n".join(str(value) for key, value in sections.items() if key != "唯一产品参考图角色") if isinstance(sections, dict) and sections else text
    dependency_patterns = (
        r"(?:上传|附加|另附|提供|再给|同时上传|读取|打开|详见|参照|沿用|依赖|输入).{0,50}(?:图片|图像|照片|参考图|素材|人像|头像|附件|文件|文档|pdf|docx?|网址|链接|url|规范|指南|共享提示词|通用提示词)",
        r"(?:attach|upload|provide|include|read|open|see|refer(?:\s+to)?|depend\s+on|input).{0,80}(?:image|photo|picture|reference|mood.?board|portrait|attachment|file|document|pdf|docx?|url|link|guide|spec)",
        r"https?://|www\.",
    )
    has_dependency = any(re.search(pattern, dependency_text, re.IGNORECASE) for pattern in dependency_patterns)
    return bool(text) and model.get("self_contained") is True and model.get("input_contract") == "one_product_image_plus_complete_prompt" and not any(marker.casefold() in lowered for marker in forbidden_markers) and not has_dependency


def prompt_sections_complete(model: dict) -> bool:
    sections = model.get("sections", {})
    text = str(model.get("prompt_zh", ""))
    return set(sections) == set(REQUIRED_PROMPT_SECTIONS) and all(str(sections.get(name, "")).strip() and normalize_text(sections[name]) in normalize_text(text) for name in REQUIRED_PROMPT_SECTIONS)


def strings_in_prompt(values, prompt: str) -> bool:
    normalized = normalize_text(prompt)
    return all(value is None or not str(value).strip() or normalize_text(value) in normalized for value in values)


def style_identity_is_complete(identity: dict) -> bool:
    dna = identity.get("style_dna", {}) if isinstance(identity, dict) else {}
    return (
        isinstance(identity, dict)
        and identity.get("branch_basis") == "overall_visual_tonality"
        and bool(str(identity.get("style_archetype", "")).strip())
        and bool(str(identity.get("whole_set_tone", "")).strip())
        and isinstance(dna, dict)
        and set(dna) == STYLE_DNA_FIELDS
        and all(str(dna.get(field, "")).strip() for field in STYLE_DNA_FIELDS)
    )


def style_branch_is_whole_set(branch: dict) -> bool:
    selling_point_keys = {"selling_point_id", "primary_selling_point_id", "feature_id", "benefit_id", "proof_action"}
    return (
        style_identity_is_complete(branch)
        and branch.get("applies_to") == "entire_direction_asset_set"
        and branch.get("selling_point_scope") == "all_approved_selling_points"
        and not selling_point_keys.intersection(branch)
    )


def validate_prompt_source_files(package: dict, root: Path, failures: list[dict]) -> tuple[dict | None, dict | None]:
    loaded = []
    for field, gate in (("prompt_source", "prompt_source"), ("prompt_revision_ledger", "prompt_revision_ledger")):
        record = package.get(field, {})
        path = resolve(root, str(record.get("path", "")))
        if not path.is_file():
            add(failures, f"{gate}_file", detail=str(path))
            loaded.append(None)
            continue
        digest = sha256_file(path)
        if record.get("sha256") != digest:
            add(failures, f"{gate}_sha256")
        try:
            data = load(path)
        except (OSError, ValueError, json.JSONDecodeError):
            add(failures, f"{gate}_readable")
            data = None
        loaded.append(data)
    return loaded[0], loaded[1]


def validate_prompt_package(plan: dict, package: dict, root: Path, failures: list[dict], controls: dict[str, dict | None] | None = None) -> None:
    if package.get("schema_version") in {"2.0", "4.0", "5.0", "5.1"}:
        validate_reference_library(package, root, failures)
    v4 = plan.get("schema_version") in {"4.0", "5.0", "5.1"}
    v5 = plan.get("schema_version") in {"5.0", "5.1"}
    v51 = plan.get("schema_version") == "5.1"
    expected_schema = "5.1" if v51 else "5.0"
    if v5 and package.get("schema_version") != expected_schema:
        add(failures, "prompt_package_schema_version")
    packaged = package.get("assets", [])
    by_id = {item.get("asset_id"): item for item in packaged}
    plan_assets = plan.get("assets", [])
    if len(by_id) != len(packaged) or set(by_id) != {item.get("asset_id") for item in plan_assets}:
        add(failures, "prompt_asset_coverage")
    if set(package.get("direction_ids", [])) != DIRECTIONS:
        add(failures, "prompt_package_models_or_directions")
    if v51:
        if package.get("prompt_output_mode") != "single_universal_prompt" or set(package.get("compatible_targets", [])) != UNIVERSAL_PROMPT_TARGETS:
            add(failures, "prompt_package_output_mode")
        if any(field in package for field in ("execution_model_id", "prompt_export_model_ids")):
            add(failures, "legacy_prompt_package_fields")
    elif v5:
        expected_models = MODELS
        if package.get("execution_model_id") != BUILTIN_MODEL or set(package.get("prompt_export_model_ids", [])) != expected_models:
            add(failures, "prompt_package_models_or_directions")
    elif set(package.get("model_ids", [])) != MODELS:
        add(failures, "prompt_package_models_or_directions")

    prompt_source = revision_ledger = None
    current_affected_assets: set[str] = set()
    if v51:
        if package.get("portable_input_contract") != "one_product_image_plus_complete_prompt" or package.get("shared_direction_prompt_forbidden") is not True:
            add(failures, "portable_prompt_package_contract")
        if tuple(package.get("prompt_section_order", [])) != REQUIRED_PROMPT_SECTIONS:
            add(failures, "prompt_section_order")
        prompt_source, revision_ledger = validate_prompt_source_files(package, root, failures)
        current_revision = package.get("prompt_source", {}).get("current_revision_id")
        if not current_revision or package.get("prompt_revision_ledger", {}).get("current_revision_id") != current_revision:
            add(failures, "prompt_revision_alignment")
        if prompt_source and (prompt_source.get("current_revision_id") != current_revision or prompt_source.get("portable_input_contract") != "one_product_image_plus_complete_prompt" or prompt_source.get("model_neutral_compilation_required") is not True or "provider_adapters_locked_by_compiler" in prompt_source):
            add(failures, "prompt_source_revision")
        if prompt_source:
            hash_bindings = {
                "universal_product_master": "product_master",
                "requirements_execution_matrix": "requirements",
                "copy_master": "copy_master",
                "cast_presence_matrix": "cast_presence",
                "scene_truth_contract": "scene_truth",
                "physical_logic_contract": "physical_logic",
                "project_policy": "policy",
            }
            recorded_hashes = prompt_source.get("locked_control_hashes", {})
            for source_key, control_key in hash_bindings.items():
                control = (controls or {}).get(control_key)
                if control is not None and recorded_hashes.get(source_key) != sha256_object(control):
                    add(failures, "prompt_locked_control_hash", detail=source_key)
        if revision_ledger and revision_ledger.get("current_revision_id") != current_revision:
            add(failures, "prompt_revision_ledger_current")
        if revision_ledger:
            revisions = revision_ledger.get("revisions", [])
            revision_ids = [item.get("revision_id") for item in revisions]
            if len(set(revision_ids)) != len(revision_ids) or current_revision not in revision_ids:
                add(failures, "prompt_revision_ids")
            seen = set()
            for revision in revisions:
                parent = revision.get("parent_revision_id")
                if parent is not None and parent not in seen:
                    add(failures, "prompt_revision_parent", detail=revision.get("revision_id"))
                seen.add(revision.get("revision_id"))
            if plan.get("run_profile") == "prompt_revision":
                current_record = next((item for item in revisions if item.get("revision_id") == current_revision), {})
                scope = current_record.get("scope", {})
                selected = scope.get("selected_direction_id")
                directions = scope.get("direction_ids", [])
                affected = set(current_record.get("affected_asset_ids", []))
                current_affected_assets = affected
                scoped = set(scope.get("asset_ids", []))
                if selected not in DIRECTIONS or directions != [selected] or affected != scoped:
                    add(failures, "prompt_revision_single_direction_scope")
                if scope.get("scope_mode") == "direction_full_set":
                    expected = {asset.get("asset_id") for asset in plan_assets if asset.get("direction_id") == selected}
                    if affected != expected:
                        add(failures, "prompt_revision_full_set_coverage")
                if current_record.get("locked_control_hashes_before") != current_record.get("locked_control_hashes_after") or not current_record.get("field_diffs"):
                    add(failures, "prompt_revision_lock_integrity")
                locked_hashes = (prompt_source or {}).get("locked_control_hashes", {})
                if current_record.get("locked_control_hashes_before") != locked_hashes:
                    add(failures, "prompt_revision_lock_hash_binding")
                editable = {"style_archetype", "whole_set_tone", "style_dna", "scene_system", "tone_system", "lighting_system", "color_system", "material_mood", "camera_system", "layout_system", "typography_system", "prompt_sections", "scene_delta", "tone_delta", "layout_delta"}
                for diff in current_record.get("field_diffs", []):
                    path = str(diff.get("field_path", "")) if isinstance(diff, dict) else ""
                    allowed_path = path.startswith(f"direction_layers.{selected}.") or path.startswith("asset_layers.")
                    allowed_field = any(f".{field}" in path for field in editable)
                    before_hash = str(diff.get("before_sha256", "")) if isinstance(diff, dict) else ""
                    after_hash = str(diff.get("after_sha256", "")) if isinstance(diff, dict) else ""
                    value_hashes_match = isinstance(diff, dict) and before_hash == sha256_object(diff.get("before_value")) and after_hash == sha256_object(diff.get("after_value"))
                    if path.startswith("asset_layers."):
                        parts = path.split(".")
                        layer_token = parts[1] if len(parts) > 2 else ""
                        matched_layer = next((item for item in (prompt_source or {}).get("asset_layers", []) if layer_token in {item.get("asset_layer_id"), item.get("asset_id")}), None)
                        if not matched_layer or matched_layer.get("asset_id") not in affected or matched_layer.get("direction_id") != selected:
                            allowed_path = False
                    if not allowed_path or not allowed_field or not re.fullmatch(r"[0-9a-fA-F]{64}", before_hash) or not re.fullmatch(r"[0-9a-fA-F]{64}", after_hash) or before_hash == after_hash or not value_hashes_match:
                        add(failures, "prompt_revision_field_diff", detail=path)
                required_invalidations = {"compiled_prompts", "generated_candidates", "qa_results"}
                if not required_invalidations.issubset(set(current_record.get("invalidated_outputs", []))):
                    add(failures, "prompt_revision_invalidation_scope")

    source_layers = {item.get("asset_id"): item for item in (prompt_source or {}).get("asset_layers", [])}
    ledger_revision_ids = {item.get("revision_id") for item in (revision_ledger or {}).get("revisions", [])}

    for asset in plan_assets:
        asset_id = asset.get("asset_id")
        record = by_id.get(asset_id, {})
        if record.get("final_size") != asset.get("final_size"):
            add(failures, "prompt_final_size", asset_id)
        if v5 and not v51:
            built_in = record.get("builtin_image", {})
            if built_in.get("model_id") != BUILTIN_MODEL or not str(built_in.get("prompt_zh", "")).strip():
                add(failures, "missing_builtin_prompt", asset_id)
        model_specs = [("gpt_image_2", "gpt-image-2"), ("banana_2", "gemini-3.1-flash-image")]
        for key, model_id in ([] if v51 else model_specs):
            model = record.get(key, {})
            if model.get("model_id") != model_id or not str(model.get("prompt_zh", "")).strip():
                add(failures, "missing_model_prompt", asset_id, model_id)
        estimates = record.get("reverse_analysis", {}).get("camera_estimates", {})
        if not estimates or any(value.get("basis") != "visual_estimate" or value.get("confidence") not in {"low", "medium", "high"} for value in estimates.values() if isinstance(value, dict)):
            add(failures, "camera_estimate_contract", asset_id)
        if v4:
            if record.get("requirement_ids") != asset.get("requirement_ids") or record.get("scene_truth_id") != asset.get("scene_truth_id") or record.get("cast_ids", []) != asset.get("cast_ids", []):
                add(failures, "prompt_control_bindings", asset_id)
            integrated = record.get("integrated_generation_contract", {})
            if integrated.get("all_in_one") is not True or integrated.get("separate_layer_delivery_forbidden") is not True:
                add(failures, "prompt_integrated_generation", asset_id)
            if not record.get("layout_art_direction") or not record.get("creative_value_contract"):
                add(failures, "prompt_art_direction", asset_id)
            if v51:
                text = str(record.get("prompt_zh", ""))
                if any(term not in text for term in ("一体化", "产品", "场景", "排版", "禁止")):
                    add(failures, "prompt_integrated_sections", asset_id, "universal")
            else:
                integrated_keys = [key for key, _ in model_specs]
                if v5:
                    integrated_keys.append("builtin_image")
                for key in integrated_keys:
                    text = str(record.get(key, {}).get("prompt_zh", ""))
                    if any(term not in text for term in ("一体化", "产品", "场景", "排版", "禁止")):
                        add(failures, "prompt_integrated_sections", asset_id, key)
        if v51:
            contract = record.get("self_containment_contract", {})
            expected_contract = {
                "input_contract": "one_product_image_plus_complete_prompt",
                "fully_flattened": True,
                "shared_prefix_dependency": False,
                "direction_prompt_dependency": False,
                "placeholder_tokens_forbidden": True,
                "additional_style_reference_required": False,
            }
            if contract != expected_contract or record.get("additional_style_reference_required") is not False:
                add(failures, "prompt_self_containment_contract", asset_id)
            if record.get("portable_product_reference_id") != asset.get("portable_product_reference_id"):
                add(failures, "portable_product_reference_binding", asset_id)
            references = record.get("prompt_reference_images", [])
            if len(references) != 1 or references[0].get("reference_id") != asset.get("portable_product_reference_id") or references[0].get("role") != "sole_product_identity_reference" or references[0].get("required") is not True:
                add(failures, "portable_product_reference_count", asset_id)
            reference_id = asset.get("portable_product_reference_id")
            evidence_views = ((controls or {}).get("product_master") or {}).get("evidence_views", [])
            view = next((item for item in evidence_views if reference_id and reference_id in {item.get("evidence_id"), item.get("view_id"), item.get("reference_id")}), None)
            if not view:
                add(failures, "portable_product_reference_evidence", asset_id)
            else:
                view_path = resolve(root, str(view.get("local_path", "")))
                view_status = view.get("status", view.get("approval_status"))
                if view_status not in {"approved", "pass", "locked"} or not view_path.is_file() or not view.get("sha256") or view.get("sha256") != sha256_file(view_path):
                    add(failures, "portable_product_reference_file", asset_id)
            if record.get("visual_argument") != asset.get("visual_argument") or record.get("shot_signature") != asset.get("shot_signature"):
                add(failures, "prompt_set_contract_binding", asset_id)
            revision_id = package.get("prompt_source", {}).get("current_revision_id")
            compiled = record.get("compiled_from", {})
            layer = source_layers.get(asset_id, {})
            effective_revision = asset.get("prompt_source_revision_id")
            if effective_revision not in ledger_revision_ids or record.get("prompt_source_revision_id") != effective_revision or compiled.get("revision_id") != effective_revision or compiled.get("asset_layer_id") != asset.get("asset_layer_id") or layer.get("effective_revision_id") != effective_revision or layer.get("asset_layer_id") != asset.get("asset_layer_id"):
                add(failures, "compiled_prompt_revision", asset_id)
            if layer.get("visual_argument") != asset.get("visual_argument") or layer.get("shot_signature") != asset.get("shot_signature") or layer.get("direction_id") != asset.get("direction_id"):
                add(failures, "prompt_source_asset_binding", asset_id)
            source_direction = (prompt_source or {}).get("direction_layers", {}).get(asset.get("direction_id"), {})
            if source_direction.get("style_branch_id") != asset.get("style_branch_id"):
                add(failures, "prompt_source_direction_binding", asset_id)
            source_style_dna = source_direction.get("style_dna", {})
            if not isinstance(source_style_dna, dict):
                source_style_dna = {}
            expected_style_identity = {
                "branch_basis": source_direction.get("branch_basis"),
                "style_archetype": source_direction.get("style_archetype"),
                "whole_set_tone": source_direction.get("whole_set_tone"),
                "style_dna": source_style_dna,
            }
            style_fragments = [expected_style_identity.get("style_archetype"), expected_style_identity.get("whole_set_tone"), *expected_style_identity.get("style_dna", {}).values()]
            if record.get("style_identity") != expected_style_identity or not style_identity_is_complete(expected_style_identity) or not strings_in_prompt(style_fragments, str(record.get("prompt_zh", ""))):
                add(failures, "prompt_whole_set_style_identity", asset_id)
            if asset_id in current_affected_assets and effective_revision != package.get("prompt_source", {}).get("current_revision_id"):
                add(failures, "affected_asset_not_recompiled", asset_id)
            legacy_fields = sorted(LEGACY_PROMPT_FIELDS.intersection(record))
            if legacy_fields:
                add(failures, "legacy_provider_prompt_fields", asset_id, legacy_fields)
            if record.get("target_mode") != "model_neutral" or set(record.get("compatible_targets", [])) != UNIVERSAL_PROMPT_TARGETS:
                add(failures, "universal_prompt_target_contract", asset_id)
            if not prompt_is_portable(record) or not prompt_sections_complete(record):
                add(failures, "portable_prompt_self_containment", asset_id)
            copy_entries = ((controls or {}).get("copy_master") or {}).get("entries", [])
            exact_copy = [item.get("exact_text") for item in copy_entries if asset_id in item.get("asset_ids", [])]
            required_fragments = [
                *record.get("visual_argument", {}).values(), *record.get("shot_signature", {}).values(),
                *asset.get("product_invariants", []), *exact_copy, asset.get("final_size"),
                asset.get("portable_product_reference_id"), asset.get("selling_point_id"), asset.get("scene_truth_id"),
                asset.get("physical_logic_id"), asset.get("cast_presence_id"),
            ]
            text = str(record.get("prompt_zh", ""))
            prompt_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
            if record.get("prompt_sha256") != prompt_hash:
                add(failures, "prompt_sha256", asset_id)
            if not strings_in_prompt(required_fragments, text):
                add(failures, "prompt_required_fact_coverage", asset_id, "universal")
            unique_section = record.get("sections", {}).get("唯一产品参考图角色", "")
            if not str(unique_section).startswith("唯一图像输入：一张已批准的产品身份参考图") or "禁止索取或依赖第二张图片" not in str(unique_section):
                add(failures, "prompt_single_image_input_section", asset_id, "universal")
            attachments = record.get("attachments", [])
            expected_attachment = {"type": "image", "reference_id": reference_id, "role": "product_identity", "local_path": view.get("local_path") if view else None, "sha256": view.get("sha256") if view else None}
            if len(attachments) != 1 or attachments[0] != expected_attachment:
                add(failures, "prompt_single_product_attachment", asset_id, "universal")
            for copy_entry in [item for item in copy_entries if asset_id in item.get("asset_ids", [])]:
                exact = str(copy_entry.get("exact_text", ""))
                required_count = copy_entry.get("required_occurrences", 1)
                if exact and text.count(exact) != required_count:
                    add(failures, "prompt_exact_copy_occurrences", asset_id, {"model": "universal", "copy_id": copy_entry.get("copy_id")})
            model_parameter_pattern = r"(?i)(\bcfg(?:\s*scale)?\b|\bsampler\b|\bsteps?\s*[:=]?\s*\d+\b|\b\d+\s*steps?\b|\beuler(?:\s+a)?\b|guidance\s*scale\s*[:=]?\s*\d+(?:\.\d+)?|quality\s*[:=]\s*(?:high|medium|low)|image_size\s*[:=]|采样器|采样步数|引导系数|质量档位|模型专用尺寸|模型尺寸上限)"
            if "parameters" in record or re.search(model_parameter_pattern, text):
                add(failures, "universal_prompt_model_parameters", asset_id)
            if record.get("compiled_prompt_sha256") != prompt_hash:
                add(failures, "compiled_prompt_sha256", asset_id)


def field_difference(left: dict, right: dict, fields: tuple[str, ...]) -> int:
    return sum(normalize_text(left.get(field, "")) != normalize_text(right.get(field, "")) for field in fields)


def validate_set_diversity_plan(plan: dict, failures: list[dict], controls: dict[str, dict | None] | None = None) -> None:
    """Reject camera/proof convergence before prompt compilation or image generation."""
    def approved_exemption(asset: dict) -> bool:
        exemption = asset.get("diversity_exemption", {})
        route = (asset.get("asset_type"), asset.get("source_strategy"), exemption.get("basis") if isinstance(exemption, dict) else None)
        expected_type = {
            ("main", "direct_evidence_asset", "platform_white_background_requirement"): "platform_white_background",
            ("technical_diagram", "technical_diagram", "requirements_document_technical_diagram"): "technical_diagram",
        }.get(route)
        if not expected_type or not isinstance(exemption, dict) or exemption.get("status") != "approved":
            return False
        control_set = controls or {}
        requirements = (control_set.get("requirements") or {}).get("requirements", [])
        rows = {row.get("requirement_id"): row for row in requirements if isinstance(row, dict)}
        evidence_ids = exemption.get("evidence_ids", [])
        policy = (control_set.get("policy") or {}).get("diversity_exemption_policy", {})
        allowed_field = "white_background_asset_ids" if expected_type == "platform_white_background" else "technical_diagram_asset_ids"
        if asset.get("asset_id") not in policy.get(allowed_field, []):
            return False
        if not isinstance(evidence_ids, list) or not evidence_ids:
            return False
        return all(
            evidence_id in rows
            and asset.get("asset_id") in rows[evidence_id].get("asset_ids", [])
            and rows[evidence_id].get("requirement_type") == expected_type
            and rows[evidence_id].get("status") in {"mapped", "approved"}
            and rows[evidence_id].get("confidence") == "high"
            for evidence_id in evidence_ids
        )

    narrative_assets = [asset for asset in plan.get("assets", []) if not approved_exemption(asset)]
    for asset in narrative_assets:
        if asset.get("set_diversity_scope") is not True:
            add(failures, "set_diversity_scope_missing", asset.get("asset_id"))
    scoped_assets = [asset for asset in plan.get("assets", []) if asset.get("set_diversity_scope") is True]
    by_id = {asset.get("asset_id"): asset for asset in scoped_assets}
    contract = plan.get("set_story_contract", {})
    required_contract = {
        "minimum_pairwise_core_differences": 3,
        "minimum_within_direction_shot_differences": 2,
        "minimum_angle_differences": 1,
        "minimum_cross_direction_differences": 4,
        "maximum_dominant_share_for_sets_of_four_or_more": 0.5,
        "duplicate_full_shot_signature_forbidden": True,
        "proof_mode_must_differ_across_directions": True,
        "minimum_cross_direction_semantic_differences": 1,
        "minimum_cross_direction_shot_differences": 2,
        "color_light_decoration_cast_only_difference_forbidden": True,
    }
    if contract != required_contract:
        add(failures, "set_story_contract")

    asset_sets = plan.get("asset_sets", [])
    set_by_id = {item.get("asset_set_id"): item for item in asset_sets}
    if len(set_by_id) != len(asset_sets):
        add(failures, "asset_set_ids")
    if set(by_id) != {asset_id for item in asset_sets for asset_id in item.get("asset_ids", [])}:
        add(failures, "asset_set_coverage")

    for asset in scoped_assets:
        asset_id = asset.get("asset_id")
        visual = asset.get("visual_argument", {})
        shot = asset.get("shot_signature", {})
        if set(visual) != VISUAL_ARGUMENT_FIELDS or any(not str(visual.get(field, "")).strip() for field in VISUAL_ARGUMENT_FIELDS):
            add(failures, "visual_argument_contract", asset_id)
        if set(shot) != SHOT_SIGNATURE_FIELDS or any(not str(shot.get(field, "")).strip() for field in SHOT_SIGNATURE_FIELDS):
            add(failures, "shot_signature_contract", asset_id)
        if visual.get("proof_mode") not in PROOF_MODES:
            add(failures, "proof_mode_vocabulary", asset_id, visual.get("proof_mode"))
        controlled_shot_values = {
            "shot_size": SHOT_SIZES,
            "product_azimuth": PRODUCT_AZIMUTHS,
            "camera_elevation": CAMERA_ELEVATIONS,
            "perspective_family": PERSPECTIVE_FAMILIES,
            "product_scale_bucket": PRODUCT_SCALE_BUCKETS,
            "composition_family": COMPOSITION_FAMILIES,
        }
        for field, allowed in controlled_shot_values.items():
            if shot.get(field) not in allowed:
                add(failures, "shot_signature_vocabulary", asset_id, {"field": field, "value": shot.get(field)})
        if asset.get("asset_set_id") not in set_by_id or not str(asset.get("uniqueness_reason", "")).strip():
            add(failures, "asset_set_binding", asset_id)
        view_support = ((controls or {}).get("product_master") or {}).get("geometry_control", {}).get("view_support", [])
        if view_support:
            if not all(isinstance(item, dict) and item.get("view_id") for item in view_support):
                add(failures, "view_support_contract", asset_id)
            else:
                support = {item.get("view_id"): item for item in view_support}
                selected = support.get(shot.get("supported_view_id"))
                if not selected:
                    add(failures, "unsupported_shot_view", asset_id, shot.get("supported_view_id"))
                else:
                    constraints = {
                        "product_azimuth": "allowed_azimuths",
                        "camera_elevation": "allowed_elevations",
                        "perspective_family": "allowed_perspectives",
                    }
                    for shot_field, support_field in constraints.items():
                        allowed = selected.get(support_field, [])
                        if not isinstance(allowed, list) or not allowed or shot.get(shot_field) not in allowed:
                            add(failures, "unsupported_shot_geometry", asset_id, {"view_id": selected.get("view_id"), "field": shot_field, "value": shot.get(shot_field)})

    for set_id, asset_set in set_by_id.items():
        members = [by_id.get(asset_id) for asset_id in asset_set.get("asset_ids", [])]
        if any(member is None for member in members):
            add(failures, "asset_set_member", set_id)
            continue
        if any(member.get("asset_set_id") != set_id or member.get("direction_id") != asset_set.get("direction_id") or member.get("style_branch_id") != asset_set.get("style_branch_id") for member in members):
            add(failures, "asset_set_owner", set_id)
        signatures = []
        for index, left in enumerate(members):
            signatures.append(tuple(normalize_text(left.get("shot_signature", {}).get(field, "")) for field in sorted(SHOT_SIGNATURE_FIELDS)))
            for right in members[index + 1:]:
                visual_diff = field_difference(left.get("visual_argument", {}), right.get("visual_argument", {}), WITHIN_VISUAL_FIELDS)
                shot_diff = field_difference(left.get("shot_signature", {}), right.get("shot_signature", {}), WITHIN_SHOT_FIELDS)
                if visual_diff + shot_diff < 3:
                    add(failures, "within_direction_pairwise_diversity", set_id, {"asset_ids": [left.get("asset_id"), right.get("asset_id")], "differences": visual_diff + shot_diff})
                if shot_diff < 2:
                    add(failures, "within_direction_shot_diversity", set_id, {"asset_ids": [left.get("asset_id"), right.get("asset_id")], "shot_differences": shot_diff})
                if field_difference(left.get("shot_signature", {}), right.get("shot_signature", {}), ANGLE_FIELDS) < 1:
                    add(failures, "within_direction_angle_diversity", set_id, {"asset_ids": [left.get("asset_id"), right.get("asset_id")]})
        if len(signatures) != len(set(signatures)):
            add(failures, "duplicate_full_shot_signature", set_id)
        count = len(members)
        proof_modes = Counter(normalize_text(member.get("visual_argument", {}).get("proof_mode", "")) for member in members)
        compositions = Counter(normalize_text(member.get("shot_signature", {}).get("composition_family", "")) for member in members)
        elevations = Counter(normalize_text(member.get("shot_signature", {}).get("camera_elevation", "")) for member in members)
        shot_sizes = Counter(normalize_text(member.get("shot_signature", {}).get("shot_size", "")) for member in members)
        if 2 <= count <= 3 and (len(proof_modes) < 2 or len(compositions) < 2):
            add(failures, "within_direction_set_distribution", set_id)
        if count >= 4:
            if len(proof_modes) < 3 or len(compositions) < 3 or len(elevations) < 2:
                add(failures, "within_direction_set_distribution", set_id)
            if any(max(counter.values(), default=0) / count > 0.5 for counter in (proof_modes, compositions, shot_sizes)):
                add(failures, "within_direction_dominant_share", set_id)

    comparison_groups = plan.get("cross_direction_comparison_groups", [])
    comparison_ids = {item.get("comparison_group_id") for item in comparison_groups}
    if len(comparison_ids) != len(comparison_groups):
        add(failures, "comparison_group_ids")
    grouped_selling_points = defaultdict(set)
    for asset in scoped_assets:
        if asset.get("selling_point_id"):
            grouped_selling_points[asset.get("selling_point_id")].add(asset.get("direction_id"))
    required_selling_points = {selling_point for selling_point, directions in grouped_selling_points.items() if directions == DIRECTIONS}
    declared_selling_points = {item.get("selling_point_id") for item in comparison_groups}
    if not required_selling_points.issubset(declared_selling_points):
        add(failures, "comparison_group_selling_point_coverage", detail=sorted(required_selling_points - declared_selling_points))
    for group in comparison_groups:
        group_id = group.get("comparison_group_id")
        slot_id = group.get("comparison_slot_id")
        if not str(slot_id or "").strip():
            add(failures, "comparison_slot_id", group_id)
        expected_locks = {"same_selling_point", "same_evidence_strength", "same_conversion_task", "same_dimensions", "same_qa_level"}
        if set(group.get("fairness_locks", [])) != expected_locks or group.get("status") not in {"approved", "pass", "locked"}:
            add(failures, "comparison_group_fairness_contract", group_id)
        mapping = group.get("asset_ids_by_direction", {})
        if set(mapping) != DIRECTIONS:
            add(failures, "comparison_group_direction_coverage", group_id)
            continue
        members = [by_id.get(mapping[direction]) for direction in sorted(DIRECTIONS)]
        if any(member is None for member in members):
            add(failures, "comparison_group_member", group_id)
            continue
        if any(member.get("direction_id") != direction for direction, member in zip(sorted(DIRECTIONS), members)) or any(member.get("comparison_group_id") != group_id for member in members):
            add(failures, "comparison_group_binding", group_id)
        if any(member.get("selling_point_id") != group.get("selling_point_id") for member in members):
            add(failures, "comparison_group_selling_point", group_id)
        if any(member.get("comparison_slot_id") != slot_id for member in members):
            add(failures, "comparison_group_slot_binding", group_id)
        for field in ("conversion_task", "final_size", "final_format", "comparison_evidence_strength", "comparison_qa_level"):
            values = {normalize_text(member.get(field, "")) for member in members}
            if len(values) != 1 or not next(iter(values), ""):
                add(failures, "comparison_group_fairness_value", group_id, field)
        control_set = controls or {}
        evidence_views = (control_set.get("product_master") or {}).get("evidence_views", [])
        evidence_index = {
            item.get("evidence_id", item.get("view_id")): item
            for item in evidence_views if isinstance(item, dict) and (item.get("evidence_id") or item.get("view_id"))
        }
        qa_level = (control_set.get("policy") or {}).get("qa_policy", {}).get("comparison_qa_level")
        for member in members:
            evidence_ids = member.get("evidence_ids", [])
            declared_strength = member.get("comparison_evidence_strength")
            evidence_rows = [evidence_index.get(evidence_id) for evidence_id in evidence_ids] if isinstance(evidence_ids, list) else []
            if not evidence_rows or any(
                not row or row.get("status") != "approved" or row.get("comparison_strength") != declared_strength
                for row in evidence_rows
            ):
                add(failures, "comparison_evidence_binding", member.get("asset_id"))
            if not qa_level or member.get("comparison_qa_level") != qa_level:
                add(failures, "comparison_qa_policy_binding", member.get("asset_id"))
        for index, left in enumerate(members):
            for right in members[index + 1:]:
                semantic_diff = field_difference(left.get("visual_argument", {}), right.get("visual_argument", {}), CROSS_SEMANTIC_FIELDS)
                shot_diff = field_difference(left.get("shot_signature", {}), right.get("shot_signature", {}), CROSS_SHOT_FIELDS)
                same_proof = normalize_text(left.get("visual_argument", {}).get("proof_mode", "")) == normalize_text(right.get("visual_argument", {}).get("proof_mode", ""))
                total_diff = (0 if same_proof else 1) + semantic_diff + shot_diff
                if same_proof or semantic_diff < 1 or shot_diff < 2 or total_diff < 4:
                    add(failures, "cross_direction_selling_point_diversity", group_id, {"asset_ids": [left.get("asset_id"), right.get("asset_id")], "semantic_differences": semantic_diff, "shot_differences": shot_diff, "same_proof_mode": same_proof})
                if field_difference(left.get("shot_signature", {}), right.get("shot_signature", {}), ANGLE_FIELDS) < 1:
                    add(failures, "cross_direction_angle_diversity", group_id, {"asset_ids": [left.get("asset_id"), right.get("asset_id")]})

    membership_counts = Counter(asset_id for group in comparison_groups for asset_id in group.get("asset_ids_by_direction", {}).values())
    for asset in scoped_assets:
        selling_point = asset.get("selling_point_id")
        if selling_point and grouped_selling_points.get(selling_point) == DIRECTIONS:
            asset_id = asset.get("asset_id")
            if membership_counts[asset_id] != 1 or not asset.get("comparison_group_id") or not asset.get("comparison_slot_id"):
                add(failures, "comparison_group_exact_membership", asset_id, membership_counts[asset_id])


def validate_v4_controls(plan: dict, controls: dict[str, dict | None], failures: list[dict]) -> None:
    required = ("policy", "product_master", "requirements", "scene_truth", "direction_set", "divergence")
    for name in required:
        if controls.get(name) is None:
            add(failures, "missing_control_artifact", detail=name)
    if any(controls.get(name) is None for name in required):
        return

    project_id = plan.get("project_id")
    for name, data in controls.items():
        if data is not None and data.get("project_id") != project_id:
            add(failures, "control_project_id", detail=name)

    policy = controls["policy"]
    generation = policy.get("generation_policy", {})
    if generation.get("mode") != "integrated_full_canvas" or generation.get("separate_layer_delivery_forbidden") is not True or generation.get("attempt_limit") not in {2, 4}:
        add(failures, "project_policy_generation")
    if policy.get("qa_policy", {}).get("hard_gates_cannot_be_averaged") is not True:
        add(failures, "project_policy_qa")

    master = controls["product_master"]
    if master.get("status") not in {"approved", "pass", "locked"} or not master.get("invariants") or master.get("blockers"):
        add(failures, "product_master_status")
    coverage = master.get("evidence_coverage", {})
    if coverage.get("status") not in {"pass", "approved"} or coverage.get("unsupported_planned_views"):
        add(failures, "product_master_evidence_coverage")

    requirements = controls["requirements"]
    rows = requirements.get("requirements", [])
    by_requirement = {row.get("requirement_id"): row for row in rows}
    if requirements.get("status") not in {"approved", "pass", "locked"} or not rows or len(by_requirement) != len(rows):
        add(failures, "requirements_matrix_status")
    if requirements.get("unmapped_requirements") or requirements.get("orphan_asset_ids") or requirements.get("blockers"):
        add(failures, "requirements_matrix_coverage")

    scenes = controls["scene_truth"].get("assets", [])
    by_scene = {item.get("scene_truth_id"): item for item in scenes}
    for asset in plan.get("assets", []):
        asset_id = asset.get("asset_id")
        requirement_ids = asset.get("requirement_ids")
        if not isinstance(requirement_ids, list) or not requirement_ids or any(req_id not in by_requirement for req_id in requirement_ids):
            add(failures, "asset_requirement_mapping", asset_id)
        else:
            for req_id in requirement_ids:
                if asset_id not in by_requirement[req_id].get("asset_ids", []):
                    add(failures, "requirement_asset_backlink", asset_id, req_id)
        scene = by_scene.get(asset.get("scene_truth_id"))
        if not scene or scene.get("asset_id") != asset_id or scene.get("status") != "approved":
            add(failures, "scene_truth_binding", asset_id)

    direction_set = controls["direction_set"]
    if {item.get("direction_id") for item in direction_set.get("directions", [])} != DIRECTIONS:
        add(failures, "direction_set_coverage")
    divergence = controls["divergence"]
    if divergence.get("status") != "pass" or divergence.get("blind_thumbnail_test", {}).get("result") != "pass":
        add(failures, "direction_divergence_status")
    minimum = divergence.get("minimum_materially_different_dimensions", 9)
    mandatory = set(divergence.get("mandatory_distinct_dimensions", []))
    for pair, values in divergence.get("pairwise", {}).items():
        if not isinstance(values, dict):
            add(failures, "direction_divergence_pair", detail=pair)
            continue
        different = {key for key, value in values.items() if value == "materially_different" or (isinstance(value, dict) and value.get("status") == "materially_different")}
        if len(different) < minimum or not mandatory.issubset(different):
            add(failures, "direction_divergence_pair", detail={"pair": pair, "different": len(different)})

    cast = controls.get("cast_bible")
    cast_needed = any(asset.get("cast_ids") for asset in plan.get("assets", []))
    if cast_needed and cast is None:
        add(failures, "missing_control_artifact", detail="cast_bible")
    elif cast is not None:
        if cast.get("cross_direction_similarity_check", {}).get("status") != "pass":
            add(failures, "cast_cross_direction_similarity")
        casts = {item.get("cast_id"): item for item in cast.get("casts", [])}
        for asset in plan.get("assets", []):
            for cast_id in asset.get("cast_ids", []):
                record = casts.get(cast_id)
                if not record or record.get("direction_id") != asset.get("direction_id") or record.get("approval_status") != "approved":
                    add(failures, "cast_binding", asset.get("asset_id"), cast_id)


def validate_v5_controls(plan: dict, controls: dict[str, dict | None], root: Path, failures: list[dict]) -> None:
    """Validate only the new V5 control surfaces; V4-compatible controls run first."""
    validate_v4_controls(plan, controls, failures)
    v51 = plan.get("schema_version") == "5.1"
    required = ("copy_master", "cast_presence", "physical_logic", "style_branches", "typography")
    for name in required:
        if controls.get(name) is None:
            add(failures, "missing_control_artifact", detail=name)
    if any(controls.get(name) is None for name in required):
        return

    policy = controls["policy"]
    generation = policy.get("generation_policy", {})
    if any((
        generation.get("provider") != "codex_builtin",
        generation.get("model_recording_id") != BUILTIN_MODEL,
        generation.get("selection_mode") != "fixed",
        generation.get("external_fallback") != "forbidden",
        (generation.get("prompt_output_mode") != "single_universal_prompt" or set(generation.get("compatible_prompt_targets", [])) != UNIVERSAL_PROMPT_TARGETS) if v51 else set(generation.get("prompt_export_models", [])) != MODELS,
    )):
        add(failures, "builtin_generation_policy")
    if v51 and (generation.get("portable_input_contract") != "one_product_image_plus_complete_prompt" or generation.get("shared_direction_prompt_forbidden") is not True):
        add(failures, "portable_generation_policy")

    if v51:
        blind = controls.get("divergence", {}).get("blind_thumbnail_test", {})
        if blind.get("product_names_hidden") is not True or blind.get("selling_point_text_hidden") is not True or blind.get("style_only_branch_identifiability") != "pass":
            add(failures, "style_only_branch_identifiability")
        direction_records = controls.get("direction_set", {}).get("directions", [])
        for direction in direction_records:
            direction_id = direction.get("direction_id")
            camera = direction.get("camera_system", {})
            proof = direction.get("selling_point_proof_system", {})
            camera_fields = {"shot_palette", "viewpoint_rhythm", "perspective_rules", "supported_view_ids", "forbidden_repetitions"}
            proof_fields = {"proof_modes", "narrative_roles", "scene_causality", "interaction_patterns", "forbidden_templates"}
            if not camera_fields.issubset(camera) or any(not camera.get(field) for field in camera_fields):
                add(failures, "direction_camera_system", direction_id)
            if not proof_fields.issubset(proof) or any(not proof.get(field) for field in proof_fields):
                add(failures, "direction_proof_system", direction_id)
            if direction.get("direction_basis") != "overall_art_direction" or direction.get("selling_point_scope") != "all_approved_selling_points" or not str(direction.get("style_thesis", "")).strip():
                add(failures, "direction_whole_set_style_basis", direction_id)

    geometry = controls["product_master"].get("geometry_control", {})
    geometry_fields = {"silhouette_masks", "component_regions", "keypoints", "component_graph", "ratio_constraints", "view_support", "complexity_level"}
    if not geometry_fields.issubset(geometry) or not geometry.get("component_regions") or not geometry.get("keypoints") or not geometry.get("ratio_constraints") or not geometry.get("view_support") or geometry.get("complexity_level") not in {"low", "medium", "high"}:
        add(failures, "product_geometry_control")

    copy_master = controls["copy_master"]
    copy_entries = copy_master.get("entries", [])
    copy_by_id = {item.get("copy_id"): item for item in copy_entries}
    if copy_master.get("status") not in {"approved", "pass", "locked"} or len(copy_by_id) != len(copy_entries) or copy_master.get("blockers"):
        add(failures, "copy_master_status")
    invalid_locator_terms = {"derived", "controlledsample", "derivedcontrolledsample", "推导", "模型生成"}
    for copy_id, entry in copy_by_id.items():
        locator = entry.get("source_locator", {})
        locator_text = normalize_text(locator)
        required_locator = all(str(locator.get(key, "")).strip() for key in ("file", "sheet_or_page", "cell_or_range"))
        if not copy_id or not str(entry.get("exact_text", "")).strip() or not required_locator or any(term in locator_text for term in invalid_locator_terms):
            add(failures, "copy_source_locator", detail=copy_id)
        if entry.get("allow_rewrite") is not False or entry.get("status") not in {"approved", "approved_with_disclaimer", "annotation_only"}:
            add(failures, "copy_lock", detail=copy_id)
        if not isinstance(entry.get("required_occurrences"), int) or entry.get("required_occurrences") < 1 or not entry.get("asset_ids"):
            add(failures, "copy_occurrence_contract", detail=copy_id)

    cast_records = controls["cast_presence"].get("assets", [])
    cast_by_asset = {item.get("asset_id"): item for item in cast_records}
    if controls["cast_presence"].get("status") not in {"approved", "pass", "locked"} or controls["cast_presence"].get("blockers") or len(cast_by_asset) != len(cast_records):
        add(failures, "cast_presence_status")

    physical_records = controls["physical_logic"].get("assets", [])
    physical_by_asset = {item.get("asset_id"): item for item in physical_records}
    if controls["physical_logic"].get("status") not in {"approved", "pass", "locked"} or controls["physical_logic"].get("blockers") or len(physical_by_asset) != len(physical_records):
        add(failures, "physical_logic_status")

    branch_groups = controls["style_branches"].get("directions", [])
    groups_by_direction = {item.get("direction_id"): item for item in branch_groups}
    branch_by_id = {}
    if set(groups_by_direction) != DIRECTIONS:
        add(failures, "style_branch_direction_coverage")
    branch_fields = {
        "style_branch_id", "name_zh", "visual_impression", "coverage_commitment",
        "key_difference", "advantage", "risk",
    }
    if v51 and controls["style_branches"].get("schema_version") != "5.1":
        add(failures, "style_branch_schema_version")
    for direction, group in groups_by_direction.items():
        branches = group.get("branches", [])
        if not 3 <= len(branches) <= 5:
            add(failures, "style_branch_count", direction, len(branches))
        signatures = set()
        for branch in branches:
            branch_id = branch.get("style_branch_id")
            if not branch_fields.issubset(branch) or not branch_id or branch_id in branch_by_id:
                add(failures, "style_branch_contract", direction, branch_id)
                continue
            if any(not branch.get(field) for field in branch_fields):
                add(failures, "style_branch_contract", direction, branch_id)
            if branch.get("coverage_commitment") != "full_requirements_after_selection":
                add(failures, "style_branch_coverage_commitment", direction, branch_id)
            if v51 and not style_branch_is_whole_set(branch):
                add(failures, "style_branch_whole_set_style_basis", direction, branch_id)
            signatures.add(normalize_text([
                branch.get("style_archetype"), branch.get("whole_set_tone"), branch.get("style_dna"),
            ] if v51 else [branch.get("visual_impression"), branch.get("key_difference")]))
            branch_by_id[branch_id] = (direction, branch)
        if len(signatures) != len(branches):
            add(failures, "style_branch_duplicate", direction)
        recommendations = group.get("recommended_branch_ids", [])
        if not 1 <= len(recommendations) <= 2 or any(item not in {branch.get("style_branch_id") for branch in branches} for item in recommendations):
            add(failures, "style_branch_recommendation", direction)

    typography = controls["typography"]
    font = typography.get("font", {})
    title = typography.get("title", {})
    subtitle = typography.get("subtitle", {})
    spacing = typography.get("letter_spacing_px", {})
    if typography.get("status") not in {"approved", "pass", "locked"} or typography.get("blockers"):
        add(failures, "typography_status")
    if typography.get("source") == "twin_stars_baseline" and font.get("family") != "Montserrat":
        add(failures, "typography_baseline_family")
    if font.get("approval_status") != "approved" or font.get("license_status") not in {"approved", "licensed", "open_source", "brand_owned"} or not resolve(root, str(font.get("file_path", ""))).is_file():
        add(failures, "typography_font_file")
    if not (75 <= title.get("size_px_min", -1) <= title.get("size_px_max", -1) <= 100 and 600 <= title.get("weight_min", -1) <= title.get("weight_max", -1) <= 800):
        add(failures, "typography_title_range")
    if not (35 <= subtitle.get("size_px_min", -1) <= subtitle.get("size_px_max", -1) <= 50 and 400 <= subtitle.get("weight_min", -1) <= subtitle.get("weight_max", -1) <= 500):
        add(failures, "typography_subtitle_range")
    if not (0 <= spacing.get("minimum", -1) <= spacing.get("maximum", -1) <= 20 and spacing.get("negative_forbidden") is True):
        add(failures, "typography_letter_spacing")

    blank_assets = set(copy_master.get("blank_copy_assets", []))
    for asset in plan.get("assets", []):
        asset_id = asset.get("asset_id")
        if v51 and asset.get("product_invariants") != controls["product_master"].get("invariants"):
            add(failures, "asset_product_invariant_coverage", asset_id)
        expected_copy = {copy_id for copy_id, item in copy_by_id.items() if asset_id in item.get("asset_ids", [])}
        visible_copy = set(asset.get("visible_copy_ids", []))
        if visible_copy != expected_copy or (asset_id in blank_assets and visible_copy):
            add(failures, "asset_copy_mapping", asset_id, {"expected": sorted(expected_copy), "actual": sorted(visible_copy)})
        expected_occurrences = {copy_id: copy_by_id[copy_id]["required_occurrences"] for copy_id in expected_copy}
        if asset.get("copy_occurrences", {}) != expected_occurrences:
            add(failures, "asset_copy_occurrences", asset_id)

        presence = cast_by_asset.get(asset_id)
        if not presence or presence.get("cast_presence_id") != asset.get("cast_presence_id") or presence.get("mode") not in RESOLVED_CAST_MODES or presence.get("status") != "approved" or presence.get("confidence") != "high":
            add(failures, "cast_presence_binding", asset_id)
        elif presence.get("mode") == "none" and asset.get("cast_ids"):
            add(failures, "cast_forbidden", asset_id)
        elif presence.get("mode") != "none" and not asset.get("cast_ids"):
            add(failures, "cast_required", asset_id)

        physical = physical_by_asset.get(asset_id)
        if not physical or physical.get("physical_logic_id") != asset.get("physical_logic_id") or physical.get("status") != "approved" or physical.get("confidence") != "high" or physical.get("mode") not in {"required", "not_applicable"}:
            add(failures, "physical_logic_binding", asset_id)
        elif physical.get("mode") == "required" and (not physical.get("relations") or not physical.get("must_hold") or not physical.get("forbidden_states")):
            add(failures, "physical_logic_rules", asset_id)

        branch = branch_by_id.get(asset.get("style_branch_id"))
        if not branch or branch[0] != asset.get("direction_id"):
            add(failures, "style_branch_binding", asset_id)

    if plan.get("run_profile") == "production_selected":
        selected_branch_id = plan.get("selected_style_branch_id")
        planned_asset_ids = {item.get("asset_id") for item in plan.get("assets", [])}
        if selected_branch_id not in branch_by_id or any(item.get("style_branch_id") != selected_branch_id for item in plan.get("assets", [])):
            add(failures, "selected_style_branch_binding")
        required_rows = [row for row in controls["requirements"].get("requirements", []) if row.get("priority", "required") == "required"]
        required_selling_points = set()
        for row in required_rows:
            mapped_assets = set(row.get("asset_ids", []))
            if not mapped_assets or not mapped_assets.issubset(planned_asset_ids):
                add(failures, "confirmed_style_requirement_coverage", detail=row.get("requirement_id"))
            for key in ("primary_selling_point_id", "secondary_selling_point_id"):
                value = row.get(key)
                if value:
                    required_selling_points.add(value)
            required_selling_points.update(row.get("selling_point_ids", []))
        planned_selling_points = {item.get("selling_point_id") for item in plan.get("assets", []) if item.get("selling_point_id")}
        for item in plan.get("assets", []):
            planned_selling_points.update(item.get("selling_point_ids", []))
        if planned_selling_points != required_selling_points:
            add(failures, "confirmed_style_selling_point_coverage", detail={"required": sorted(required_selling_points), "planned": sorted(planned_selling_points)})


def qa_artifact_exists(root: Path, value) -> bool:
    if isinstance(value, dict):
        value = value.get("path")
    if not isinstance(value, str) or not value.strip():
        return False
    path = resolve(root, value)
    return path.is_file() and path.stat().st_size > 0 and dimensions(path) is not None


def qa_source_binding(record, expected_asset_ids: set[str], manifest_records: dict[str, dict]) -> bool:
    if not isinstance(record, dict):
        return False
    sources = record.get("source_assets", [])
    by_id = {item.get("asset_id"): item for item in sources if isinstance(item, dict)}
    if set(by_id) != expected_asset_ids:
        return False
    for asset_id, source in by_id.items():
        if not str(source.get("sha256", "")).strip():
            return False
        manifest = manifest_records.get(asset_id)
        if manifest is None or source.get("sha256") != manifest.get("sha256"):
            return False
    return True


def validate_visual_qa(plan: dict, qa_result: dict, root: Path, failures: list[dict], manifest: dict | None = None, prompt_package: dict | None = None, controls: dict[str, dict | None] | None = None) -> None:
    schema_version = plan.get("schema_version")
    required_gates = V51_HARD_GATES if schema_version == "5.1" else V5_HARD_GATES if schema_version == "5.0" else V4_HARD_GATES
    records = {item.get("asset_id"): item for item in qa_result.get("assets", [])}
    prompt_records = {item.get("asset_id"): item for item in (prompt_package or {}).get("assets", [])}
    for asset in plan.get("assets", []):
        asset_id = asset.get("asset_id")
        record = records.get(asset_id)
        if not record:
            add(failures, "visual_qa_asset", asset_id)
            continue
        gates = record.get("hard_gates", {})
        if set(gates) != required_gates:
            add(failures, "visual_qa_gate_coverage", asset_id)
            continue
        allowed = {"pass", "not_applicable"}
        for gate, result in gates.items():
            status = result.get("status") if isinstance(result, dict) else None
            if status not in allowed:
                add(failures, f"visual_gate_{gate}", asset_id, status)
            if gate in {"product_fidelity", "requirement_fidelity", "scene_truth", "cast_presence", "physical_logic", "shot_signature_fidelity", "integrated_generation", "creative_value", "layout_art_direction", "selling_point_clarity", "emotion_and_brand", "copy_exactness", "image_quality"} and (not isinstance(result, dict) or not result.get("evidence")):
                add(failures, "visual_gate_evidence", asset_id, gate)
        if asset.get("visible_copy_ids") and gates.get("copy_ocr", {}).get("status") != "pass":
            add(failures, "copy_ocr_required", asset_id)
        if asset.get("visible_copy_ids") and gates.get("copy_exactness", {}).get("status") != "pass":
            add(failures, "copy_exactness_required", asset_id)
        if record.get("overall_status") != "pass":
            add(failures, "visual_qa_overall", asset_id)
        if schema_version == "5.1" and prompt_package is not None:
            prompt_record = prompt_records.get(asset_id, {})
            if record.get("prompt_source_revision_id") != prompt_record.get("prompt_source_revision_id") or record.get("compiled_prompt_sha256") != prompt_record.get("compiled_prompt_sha256") or record.get("stale_due_to_revision") is not False:
                add(failures, "qa_prompt_revision_binding", asset_id)
        if schema_version == "5.1" and manifest is not None:
            manifest_record = {item.get("asset_id"): item for item in manifest.get("assets", [])}.get(asset_id, {})
            reviewed_path = resolve(root, str(record.get("reviewed_file", "")))
            output_path = resolve(root, str(manifest_record.get("output_path", "")))
            if reviewed_path != output_path or not reviewed_path.is_file() or record.get("reviewed_file_sha256") != manifest_record.get("sha256") or (reviewed_path.is_file() and record.get("reviewed_file_sha256") != sha256_file(reviewed_path)):
                add(failures, "qa_reviewed_file_binding", asset_id)

    if schema_version == "5.1":
        manifest_records = {item.get("asset_id"): item for item in (manifest or {}).get("assets", [])}
        observed_plan = dict(plan)
        observed_assets = []
        for asset in plan.get("assets", []):
            observed = records.get(asset.get("asset_id"), {})
            observed_asset = dict(asset)
            observed_asset["visual_argument"] = observed.get("observed_visual_argument", {})
            observed_asset["shot_signature"] = observed.get("observed_shot_signature", {})
            observed_assets.append(observed_asset)
        observed_plan["assets"] = observed_assets
        observed_failures = []
        validate_set_diversity_plan(observed_plan, observed_failures, controls or {})
        for failure in observed_failures:
            copied = dict(failure)
            copied["gate"] = f"observed_{copied['gate']}"
            failures.append(copied)

        set_gates = qa_result.get("set_hard_gates", {})
        if set(set_gates) != V51_SET_HARD_GATES:
            add(failures, "set_visual_qa_gate_coverage")
            return
        for gate_name, gate in set_gates.items():
            if gate.get("status") != "pass":
                add(failures, f"set_visual_gate_{gate_name}", detail=gate.get("status"))
            if not gate.get("evidence") or not gate.get("pairwise_difference_records"):
                add(failures, "set_visual_gate_evidence", detail=gate_name)
        within = set_gates.get("within_direction_visual_diversity", {})
        planned_directions = {asset.get("direction_id") for asset in plan.get("assets", []) if asset.get("set_diversity_scope") is True}
        for key in ("color_contact_sheets", "grayscale_contact_sheets"):
            paths = within.get(key, {})
            if not planned_directions.issubset(paths) or any(not qa_artifact_exists(root, paths.get(direction)) for direction in planned_directions):
                add(failures, "set_contact_sheet_evidence", detail=key)
            for direction in planned_directions:
                expected_assets = {asset.get("asset_id") for asset in plan.get("assets", []) if asset.get("set_diversity_scope") is True and asset.get("direction_id") == direction}
                if not qa_source_binding(paths.get(direction), expected_assets, manifest_records):
                    add(failures, "set_contact_sheet_source_binding", detail={"kind": key, "direction_id": direction})
        expected_within_pairs = set()
        for asset_set in plan.get("asset_sets", []):
            members = asset_set.get("asset_ids", [])
            for index, left in enumerate(members):
                for right in members[index + 1:]:
                    expected_within_pairs.add(tuple(sorted((left, right))))
        actual_within_pairs = set()
        for difference in within.get("pairwise_difference_records", []):
            pair = difference.get("asset_ids", []) if isinstance(difference, dict) else []
            if len(pair) == 2:
                actual_within_pairs.add(tuple(sorted(pair)))
            if len(difference.get("core_differences", [])) < 3 or not difference.get("reviewer") or not difference.get("evidence"):
                add(failures, "set_pairwise_difference_record", detail=pair)
        if not expected_within_pairs.issubset(actual_within_pairs):
            add(failures, "set_pairwise_difference_coverage")
        cross = set_gates.get("cross_direction_selling_point_diversity", {})
        triptychs = {item.get("comparison_group_id"): item for item in cross.get("comparison_triptychs", [])}
        expected_groups = {item.get("comparison_group_id") for item in plan.get("cross_direction_comparison_groups", [])}
        if not expected_groups.issubset(triptychs):
            add(failures, "set_triptych_coverage")
        for group_id in expected_groups:
            record = triptychs.get(group_id, {})
            if not qa_artifact_exists(root, record.get("color_path")) or not qa_artifact_exists(root, record.get("grayscale_path")):
                add(failures, "set_triptych_evidence", detail=group_id)
            group = next(item for item in plan.get("cross_direction_comparison_groups", []) if item.get("comparison_group_id") == group_id)
            if not qa_source_binding(record, set(group.get("asset_ids_by_direction", {}).values()), manifest_records):
                add(failures, "set_triptych_source_binding", detail=group_id)
        expected_cross_pairs = set()
        for group in plan.get("cross_direction_comparison_groups", []):
            members = list(group.get("asset_ids_by_direction", {}).values())
            for index, left in enumerate(members):
                for right in members[index + 1:]:
                    expected_cross_pairs.add((group.get("comparison_group_id"), *sorted((left, right))))
        actual_cross_pairs = set()
        for difference in cross.get("pairwise_difference_records", []):
            pair = difference.get("asset_ids", []) if isinstance(difference, dict) else []
            group_id = difference.get("comparison_group_id") if isinstance(difference, dict) else None
            if len(pair) == 2:
                actual_cross_pairs.add((group_id, *sorted(pair)))
            if difference.get("proof_mode_different") is not True or len(difference.get("semantic_differences", [])) < 1 or len(difference.get("shot_differences", [])) < 2 or not difference.get("reviewer") or not difference.get("evidence"):
                add(failures, "cross_pairwise_difference_record", detail={"comparison_group_id": group_id, "asset_ids": pair})
        if not expected_cross_pairs.issubset(actual_cross_pairs):
            add(failures, "cross_pairwise_difference_coverage")


def validate(plan: dict, root: Path, manifest: dict | None, prompt_package: dict | None,
             controls: dict[str, dict | None] | None = None, qa_result: dict | None = None) -> dict:
    if plan.get("schema_version") == "6.0":
        import importlib.util
        spec = importlib.util.spec_from_file_location("twin_stars_v6_visual", Path(__file__).with_name("validate_v6.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        failures = module.validate_v6_project(plan, root, controls or {}, qa_result, manifest, prompt_package)
        return {"status": "pass" if not failures else "fail", "asset_count": len(plan.get("assets", [])), "failure_count": len(failures), "failures": failures}
    failures: list[dict] = []
    schema_version = plan.get("schema_version")
    v4 = schema_version in {"4.0", "5.0", "5.1"}
    v5 = schema_version in {"5.0", "5.1"}
    v51 = schema_version == "5.1"
    if schema_version not in {"3.0", "4.0", "5.0", "5.1"}:
        add(failures, "schema_version")
    requests = {item.get("output_id"): item for item in plan.get("output_requests", [])}
    if not requests or len(requests) != len(plan.get("output_requests", [])):
        add(failures, "output_requests")
    assets = plan.get("assets", [])
    asset_ids = [item.get("asset_id") for item in assets]
    if not assets or len(set(asset_ids)) != len(asset_ids):
        add(failures, "asset_ids")

    for asset in assets:
        asset_id = asset.get("asset_id")
        request = requests.get(asset.get("output_id"))
        if not request:
            add(failures, "missing_output_request", asset_id)
            continue
        expected = (request.get("width"), request.get("height"))
        actual_plan = asset.get("final_dimensions", {})
        if expected != (actual_plan.get("width"), actual_plan.get("height")) or asset.get("final_size") != f"{expected[0]}x{expected[1]}":
            add(failures, "planned_dimensions", asset_id)
        if str(asset.get("final_format", "PNG")).upper() != str(request.get("format", "PNG")).upper():
            add(failures, "planned_format", asset_id)
        if asset.get("source_strategy") not in SOURCE_STRATEGIES:
            add(failures, "source_strategy", asset_id)
        if v4:
            narrative = asset.get("asset_type") not in {"main", "technical_diagram"}
            if narrative and asset.get("source_strategy") != "integrated_full_canvas":
                add(failures, "integrated_source_strategy", asset_id)
            integrated = asset.get("integrated_generation_contract", {})
            allowed_post = {"safe_crop_or_scale", "exact_dimensions", "format_conversion", "metadata", "hash"}
            if narrative and (integrated.get("all_in_one") is not True or integrated.get("separate_layer_delivery_forbidden") is not True or not set(integrated.get("allowed_postprocess", [])).issubset(allowed_post)):
                add(failures, "integrated_generation_contract", asset_id)
            layout = asset.get("layout_art_direction", {})
            layout_fields = {"visual_hierarchy", "type_scale_contrast", "image_text_relationship", "reading_rhythm", "visual_tension", "brand_memory_point", "negative_space_strategy", "alignment_logic", "anti_template_rules"}
            if set(layout) != layout_fields or any(not layout.get(field) for field in layout_fields):
                add(failures, "layout_art_direction_contract", asset_id)
            creative = asset.get("creative_value_contract", {})
            creative_fields = {"novel_idea", "category_credibility", "selling_point_visualization", "reference_inspiration_ids", "anti_mediocrity_controls"}
            if set(creative) != creative_fields or any(not creative.get(field) for field in creative_fields):
                add(failures, "creative_value_contract", asset_id)
            if v5:
                blueprint = asset.get("layout_blueprint", {})
                if set(blueprint) != LAYOUT_BLUEPRINT_FIELDS:
                    add(failures, "layout_blueprint_contract", asset_id)
                else:
                    if blueprint.get("canvas") != {"width": expected[0], "height": expected[1]}:
                        add(failures, "layout_blueprint_canvas", asset_id)
                    margins = blueprint.get("safe_margin_px", {})
                    if set(margins) != {"top", "right", "bottom", "left"} or any(not isinstance(value, (int, float)) or value < 0 for value in margins.values()):
                        add(failures, "layout_safe_margins", asset_id)
                    if not blueprint.get("product_region") or not blueprint.get("alignment_anchors") or not blueprint.get("reading_order"):
                        add(failures, "layout_regions", asset_id)
                    if not 0.1 <= blueprint.get("negative_space_ratio", -1) <= 0.7 or not 0.85 <= blueprint.get("product_visibility_min", -1) <= 1.0 or blueprint.get("edge_clearance_px", -1) < 0:
                        add(failures, "layout_numeric_bounds", asset_id)
                    if asset.get("visible_copy_ids") and (not blueprint.get("copy_regions") or not blueprint.get("typography_tokens")):
                        add(failures, "layout_copy_regions", asset_id)
                    if not asset.get("visible_copy_ids") and blueprint.get("copy_regions"):
                        add(failures, "layout_unapproved_copy_region", asset_id)
        composition = asset.get("composition_contract", {})
        canvas = composition.get("canvas", {})
        if (canvas.get("width"), canvas.get("height")) != expected:
            add(failures, "composition_canvas", asset_id)
        if not composition.get("safe_area"):
            add(failures, "safe_area", asset_id)
        if asset.get("source_strategy") == "hybrid_composite":
            integration = asset.get("integration_contract", {})
            if set(integration) != INTEGRATION_FIELDS or not all(str(integration.get(field, "")).strip() for field in INTEGRATION_FIELDS):
                add(failures, "integration_contract", asset_id)
        for font in asset.get("fonts", []):
            if not isinstance(font, dict) or font.get("approval_status") != "approved" or font.get("license_status") not in {"approved", "licensed", "open_source", "brand_owned"}:
                add(failures, "font_approval", asset_id)
                continue
            path = resolve(root, str(font.get("file_path", "")))
            if not path.is_file():
                add(failures, "font_file", asset_id, str(path))
        attempts = asset.get("attempt_count", 0)
        if not isinstance(attempts, int) or attempts < 0 or attempts > 2:
            add(failures, "attempt_count", asset_id)
        if attempts >= 2 and asset.get("production_status") not in {"failed_attempt_limit", "pass"}:
            add(failures, "failed_attempt_limit_status", asset_id)

    profile = plan.get("run_profile")
    direction_sets = plan.get("concept_presentation", {}).get("direction_sets", [])
    by_direction = {item.get("direction_id"): item for item in direction_sets}
    if profile in {"auto_concept_fast", "auto_concept_full"}:
        if set(by_direction) != DIRECTIONS:
            add(failures, "concept_direction_coverage")
        for direction in DIRECTIONS:
            item = by_direction.get(direction, {})
            if not item.get("sample_asset_ids"):
                add(failures, "concept_sample", direction)
            if profile == "auto_concept_full" and (not item.get("overview_board_id") or not item.get("long_board_id")):
                add(failures, "full_concept_boards", direction)
        presentation = plan.get("concept_presentation", {})
        if presentation.get("presentation_only") is not True or presentation.get("production_approval") is not False:
            add(failures, "concept_authorization")

    if v51:
        validate_set_diversity_plan(plan, failures, controls or {})

    prompt_cfg = plan.get("prompt_generation", {})
    if prompt_cfg.get("enabled"):
        if v51 and (prompt_cfg.get("prompt_output_mode") != "single_universal_prompt" or set(prompt_cfg.get("compatible_targets", [])) != UNIVERSAL_PROMPT_TARGETS or any(field in prompt_cfg for field in ("execution_model_id", "prompt_export_model_ids"))):
            add(failures, "prompt_generation_output_mode")
        if prompt_package is None:
            add(failures, "prompt_package_required")
        else:
            validate_prompt_package(plan, prompt_package, root, failures, controls or {})

    if v5:
        validate_v5_controls(plan, controls or {}, root, failures)
        if qa_result is not None:
            if v51 and manifest is None:
                add(failures, "manifest_required_for_v51_qa")
            validate_visual_qa(plan, qa_result, root, failures, manifest, prompt_package, controls)
    elif v4:
        validate_v4_controls(plan, controls or {}, failures)
        if qa_result is not None:
            validate_visual_qa(plan, qa_result, root, failures, manifest, prompt_package, controls)

    searchable = [plan, prompt_package, *(value for value in (controls or {}).values() if value is not None)]
    for hit in {hit for value in searchable if value is not None for text in all_strings(value) for hit in forbidden_font_hits(text)}:
        add(failures, "forbidden_font", detail=hit)

    if manifest is not None:
        if v51 and manifest.get("schema_version") != "5.1":
            add(failures, "manifest_schema_version")
        records = {item.get("asset_id"): item for item in manifest.get("assets", [])}
        prompt_records = {item.get("asset_id"): item for item in (prompt_package or {}).get("assets", [])}
        for asset in assets:
            asset_id = asset.get("asset_id")
            record = records.get(asset_id)
            if not record:
                add(failures, "manifest_asset", asset_id)
                continue
            path = resolve(root, str(record.get("output_path", "")))
            if not path.is_file():
                add(failures, "output_file", asset_id, str(path))
                continue
            actual = dimensions(path)
            expected = (asset["final_dimensions"]["width"], asset["final_dimensions"]["height"])
            if actual != expected or record.get("actual_dimensions") != f"{expected[0]}x{expected[1]}":
                add(failures, "actual_dimensions", asset_id, actual)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            if record.get("sha256") != digest:
                add(failures, "sha256", asset_id)
            if v5:
                if record.get("provider") != "codex_builtin" or record.get("requested_model") != BUILTIN_MODEL or not record.get("actual_model") or not record.get("model_version"):
                    add(failures, "generation_provenance", asset_id)
                native = record.get("native_dimensions")
                if not isinstance(native, str) or "x" not in native or record.get("final_dimensions") != asset.get("final_size"):
                    add(failures, "native_final_dimensions", asset_id)
                policy_data = (controls or {}).get("policy") or {}
                maximum_upscale = policy_data.get("qa_policy", {}).get("maximum_upscale_factor", 1.05)
                maximum_resamples = policy_data.get("qa_policy", {}).get("maximum_resample_count", 1)
                upscale = record.get("upscale_factor")
                resamples = record.get("resample_count")
                if not isinstance(upscale, (int, float)) or upscale > maximum_upscale or not isinstance(resamples, int) or resamples < 0 or resamples > maximum_resamples:
                    add(failures, "quality_resampling", asset_id, {"upscale_factor": upscale, "resample_count": resamples})
                if not isinstance(record.get("postprocess_history"), list):
                    add(failures, "postprocess_history", asset_id)
                measured = edge_variance(path)
                minimum_sharpness = policy_data.get("qa_policy", {}).get("minimum_global_edge_variance", 4.0)
                if measured is None:
                    add(failures, "image_quality_runtime", asset_id)
                elif measured < minimum_sharpness:
                    add(failures, "global_sharpness", asset_id, {"measured": measured, "minimum": minimum_sharpness})
                quality = record.get("quality_metrics", {})
                expected_rois = {"product_roi": "pass"}
                if asset.get("visible_copy_ids"):
                    expected_rois["copy_roi"] = "pass"
                if asset.get("brand_asset_ids"):
                    expected_rois["logo_roi"] = "pass"
                if asset.get("cast_ids"):
                    expected_rois["face_roi"] = "pass"
                if any(quality.get(key) != value for key, value in expected_rois.items()) or quality.get("compression_artifacts") != "pass":
                    add(failures, "image_quality_regions", asset_id)
                if v51:
                    prompt_record = prompt_records.get(asset_id, {})
                    qa_record = {item.get("asset_id"): item for item in (qa_result or {}).get("assets", [])}.get(asset_id, {})
                    if record.get("asset_set_id") != asset.get("asset_set_id") or record.get("comparison_group_id") != asset.get("comparison_group_id"):
                        add(failures, "manifest_set_binding", asset_id)
                    if record.get("planned_visual_argument") != asset.get("visual_argument") or record.get("planned_shot_signature") != asset.get("shot_signature"):
                        add(failures, "manifest_planned_set_contract", asset_id)
                    if not record.get("observed_visual_argument") or not record.get("observed_shot_signature"):
                        add(failures, "manifest_observed_set_contract", asset_id)
                    if qa_record and (record.get("observed_visual_argument") != qa_record.get("observed_visual_argument") or record.get("observed_shot_signature") != qa_record.get("observed_shot_signature")):
                        add(failures, "manifest_qa_observed_mismatch", asset_id)
                    if record.get("prompt_source_revision_id") != prompt_record.get("prompt_source_revision_id") or record.get("compiled_prompt_sha256") != prompt_record.get("compiled_prompt_sha256"):
                        add(failures, "manifest_prompt_revision", asset_id)
                    if record.get("portable_product_reference_id") != asset.get("portable_product_reference_id"):
                        add(failures, "manifest_product_reference", asset_id)
                    if record.get("stale_due_to_revision") is not False:
                        add(failures, "manifest_stale_revision", asset_id)
                    if record.get("delivery_status") == "pass" and record.get("set_diversity_status") != "pass":
                        add(failures, "delivery_without_set_diversity", asset_id)
                    if record.get("delivery_status") == "pass":
                        attempts = record.get("full_image_attempts", [])
                        latest = attempts[-1] if attempts else {}
                        if latest.get("prompt_source_revision_id") != record.get("prompt_source_revision_id") or latest.get("compiled_prompt_sha256") != record.get("compiled_prompt_sha256") or latest.get("output_sha256") != record.get("sha256"):
                            add(failures, "production_attempt_revision_binding", asset_id)
            if record.get("delivery_status") == "pass" and record.get("qa_status") != "pass":
                add(failures, "delivery_without_qa", asset_id)
            if v4 and record.get("delivery_status") == "pass" and qa_result is None:
                add(failures, "delivery_without_visual_qa", asset_id)

    return {"status": "pass" if not failures else "fail", "asset_count": len(assets), "failure_count": len(failures), "failures": failures}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", required=True, type=Path)
    parser.add_argument("--root", type=Path)
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--prompt-package", type=Path)
    parser.add_argument("--project-policy", type=Path)
    parser.add_argument("--product-master", type=Path)
    parser.add_argument("--requirements-matrix", type=Path)
    parser.add_argument("--scene-truth", type=Path)
    parser.add_argument("--direction-set", type=Path)
    parser.add_argument("--direction-divergence", type=Path)
    parser.add_argument("--cast-bible", type=Path)
    parser.add_argument("--copy-master", type=Path)
    parser.add_argument("--cast-presence", type=Path)
    parser.add_argument("--physical-logic", type=Path)
    parser.add_argument("--style-branches", type=Path)
    parser.add_argument("--typography-contract", type=Path)
    parser.add_argument("--research", type=Path)
    parser.add_argument("--aesthetics", type=Path)
    parser.add_argument("--qa-result", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    root = args.root or args.plan.parent
    controls = {
        "policy": load(args.project_policy) if args.project_policy else None,
        "product_master": load(args.product_master) if args.product_master else None,
        "requirements": load(args.requirements_matrix) if args.requirements_matrix else None,
        "scene_truth": load(args.scene_truth) if args.scene_truth else None,
        "direction_set": load(args.direction_set) if args.direction_set else None,
        "divergence": load(args.direction_divergence) if args.direction_divergence else None,
        "cast_bible": load(args.cast_bible) if args.cast_bible else None,
        "copy_master": load(args.copy_master) if args.copy_master else None,
        "cast_presence": load(args.cast_presence) if args.cast_presence else None,
        "physical_logic": load(args.physical_logic) if args.physical_logic else None,
        "style_branches": load(args.style_branches) if args.style_branches else None,
        "typography": load(args.typography_contract) if args.typography_contract else None,
        "research": load(args.research) if args.research else None,
        "aesthetics": load(args.aesthetics) if args.aesthetics else None,
        "directions": load(args.direction_set) if args.direction_set else None,
    }
    report = validate(
        load(args.plan), root,
        load(args.manifest) if args.manifest else None,
        load(args.prompt_package) if args.prompt_package else None,
        controls,
        load(args.qa_result) if args.qa_result else None,
    )
    payload = json.dumps(report, ensure_ascii=False, indent=2)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(payload + "\n", encoding="utf-8")
    print(payload)
    return 0 if report["status"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
