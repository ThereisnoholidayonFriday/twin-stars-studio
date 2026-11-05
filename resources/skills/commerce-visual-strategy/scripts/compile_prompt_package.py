#!/usr/bin/env python3
"""Deterministically flatten versioned layers into one universal prompt per image."""
from __future__ import annotations

import argparse
import copy
import hashlib
import importlib.util
import json
import re
from pathlib import Path
from functools import lru_cache


@lru_cache(maxsize=1)
def design_module():
    path = Path(__file__).resolve().parents[2] / "brand-art-direction/scripts/design_controls.py"
    spec = importlib.util.spec_from_file_location("twin_stars_design_controls", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@lru_cache(maxsize=1)
def max_commercial_module():
    """Load Max's layout contract only for projects that explicitly enable it."""
    skills = Path(__file__).resolve().parents[2]
    # The maintained source is twin-stars; personal installations use the Max name.
    # Never resolve the shared filename through sys.path (which may contain Pro).
    for skill in ("twin-stars-agent-max", "twin-stars"):
        path = skills / skill / "scripts/commercial_rules.py"
        if path.is_file():
            spec = importlib.util.spec_from_file_location("max_preview_commercial_rules", path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            if not callable(getattr(module, "integrated_preview_geometry", None)):
                raise ValueError(f"Max brief-derived preview layout requires updated commercial rules: {path}")
            return module
    raise ValueError("Max brief-derived preview layout requires the Twin Stars Max skill")


INPUT_CONTRACT = "one_product_image_plus_complete_prompt"
PROMPT_OUTPUT_MODE = "single_universal_prompt"
COMPATIBLE_TARGETS = ("codex_builtin", "gpt_image_2", "banana_2", "liblibai")
LEGACY_PROMPT_KEYS = ("builtin_image", "gpt_image_2", "banana_2", "liblibai_generic", "portable_full_prompt")
STYLE_DNA_FIELDS = ("palette_tonality", "lighting", "materials", "scene_language", "typography_layout", "camera_mood")
V6_CONTROL_ROLES = ("product_master", "requirements", "policy", "research", "aesthetics", "directions", "copy_master", "typography", "cast_presence", "scene_truth", "physical_logic")
FORBIDDEN_SOURCE_INPUT_TERMS = (
    "第二张参考图", "额外参考图", "额外风格参考", "氛围图作为", "上传环境参考", "再提供一张",
    "attach one mood", "additional reference image", "second reference image", "upload a style reference",
)
EXTRA_IMAGE_DIRECTIVE_PATTERNS = (
    r"(上传|附加|另附|提供|再给|同时上传|依赖|输入).{0,30}(图片|图像|照片|参考图|素材|人像|头像)",
    r"(attach|upload|provide|include|depend\s+on|input).{0,50}(image|photo|picture|reference|mood.?board|portrait)",
)
EXTERNAL_DEPENDENCY_PATTERNS = EXTRA_IMAGE_DIRECTIVE_PATTERNS + (
    r"(读取|打开|详见|参照|沿用|依赖|使用).{0,50}(附件|文件|文档|pdf|docx?|网址|链接|url|共享提示词|通用提示词|品牌规范|风格指南)",
    r"(read|open|see|refer(?:\s+to)?|depend\s+on|use).{0,80}(attachment|file|document|pdf|docx?|url|link|shared\s+prompt|common\s+prompt|brand\s+guide|style\s+guide)",
    r"https?://|www\.",
)


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def digest_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def digest_text(value: str) -> str:
    return digest_bytes(value.encode("utf-8"))


def digest_object(value) -> str:
    return digest_text(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")))


def prompt_control_hashes(controls, asset=None):
    """Hash source inputs only; per-asset records exclude unrelated direction edits."""
    selected = {key: copy.deepcopy(controls[key]) for key in V6_CONTROL_ROLES if isinstance(controls.get(key), dict)}
    if asset is not None:
        requirement_ids = set(asset.get("requirement_ids", []))
        copy_ids = set(asset.get("visible_copy_ids", []))
        selected["requirements"]["requirements"] = [row for row in selected["requirements"].get("requirements", []) if row.get("requirement_id") in requirement_ids]
        selected["copy_master"]["entries"] = [row for row in selected["copy_master"].get("entries", []) if row.get("copy_id") in copy_ids]
        selected["directions"]["directions"] = [row for row in selected["directions"].get("directions", []) if row.get("direction_id") == asset.get("direction_id")]
        # Pairwise proposals are derived from several directions, not one asset's input.
        selected["directions"].pop("comparison", None)
        languages = {row.get("language") for row in selected["copy_master"]["entries"]}
        selected["typography"]["profiles"] = [row for row in selected["typography"].get("profiles", []) if row.get("language") in languages and asset.get("output_contract_id") in row.get("output_contract_ids", [])]
        question_ids = set(asset.get("research_question_ids", []))
        selected["research"]["coverage"] = [row for row in selected["research"].get("coverage", []) if row.get("question_id") in question_ids]
        source_ids = {source_id for row in selected["research"]["coverage"] for source_id in row.get("evidence_ids", [])}
        selected["research"]["sources"] = [row for row in selected["research"].get("sources", []) if row.get("source_id") in source_ids]
        selected["research"].pop("stop_assessment", None)
        for key in ("cast_presence", "scene_truth", "physical_logic"):
            if key in selected:
                selected[key]["assets"] = [row for row in selected[key].get("assets", []) if row.get("asset_id") == asset.get("asset_id")]
    return {key: digest_object(value) for key, value in selected.items()}


def has_extra_image_directive(value) -> bool:
    text = json.dumps(value, ensure_ascii=False).casefold()
    return any(term.casefold() in text for term in FORBIDDEN_SOURCE_INPUT_TERMS) or any(re.search(pattern, text, re.IGNORECASE) for pattern in EXTRA_IMAGE_DIRECTIVE_PATTERNS)


def has_external_dependency(value) -> bool:
    text = json.dumps(value, ensure_ascii=False).casefold()
    return any(term.casefold() in text for term in FORBIDDEN_SOURCE_INPUT_TERMS) or any(re.search(pattern, text, re.IGNORECASE) for pattern in EXTERNAL_DEPENDENCY_PATTERNS)


def compact(value) -> str:
    if value in (None, "", [], {}):
        return ""
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def append(sections: dict[str, str], name: str, value) -> None:
    text = value if isinstance(value, str) else compact(value)
    text = text.strip()
    if text:
        sections[name] = "\n".join(part for part in (sections.get(name, "").strip(), text) if part)


PREVIEW_START = "<brief_vertical_stack>"
PREVIEW_END = "</brief_vertical_stack>"


def inject_integrated_preview(sections: dict[str, str], asset: dict) -> None:
    """Derive the canvas from brief rows and retain their order and content."""
    modules = asset.get("preview_modules", [])
    rules = max_commercial_module()
    geometry = rules.integrated_preview_geometry(modules)
    rules.require(all(type(asset.get(key)) is int and asset[key] > 0 for key in ("width", "height")),
                  "integrated preview canvas dimensions must be positive integers")
    rules.require(asset["width"] * geometry["height"] == asset["height"] * geometry["width"],
                  "integrated preview canvas must follow first brief width : sum of brief heights")
    if "aspect_ratio" in asset:
        rules.require(rules._matches_ratio(asset["aspect_ratio"], geometry["width"], geometry["height"]),
                      "integrated preview aspect_ratio must match its brief-derived canvas")
    # Authored complete sections may come from an earlier compiled revision.
    # Replace this managed block so recalculation cannot leave stale dimensions.
    for name, value in sections.items():
        if value.count(PREVIEW_START) != value.count(PREVIEW_END):
            raise ValueError("unbalanced brief-derived preview block")
        value = re.sub(re.escape(PREVIEW_START) + r".*?" + re.escape(PREVIEW_END), "", value, flags=re.S)
        if name == "一体化排版与图文关系":
            retained = []
            for line in value.splitlines():
                try:
                    old = json.loads(line)
                except json.JSONDecodeError:
                    old = None
                if (isinstance(old, dict) and set(old) == {"preview_modules", "scope"}
                        and isinstance(old["preview_modules"], list)
                        and old["scope"] == "4:5十模块风格预览，不作为独立成品"):
                    continue
                retained.append(line)
            value = "\n".join(retained)
        sections[name] = value.strip()
    payload = {
        "integrated_preview_geometry": geometry,
        "preview_modules_in_brief_order": [
            {key: row[key] for key in ("module_id", "width", "height", "expression")}
            for row in modules
        ],
        "layout_rule": "按图需顺序从上到下生成全幅纵向集成预览；模块数量与功能内容完全沿用实际图需，不限定功能分类。",
        "dimension_rule": "逻辑画布宽度取第一张图的原始宽度，高度取各张图的原始高度之和；不按其他图的宽度缩放后再累加高度。整幅生成可等比缩放，保持计算所得宽高比。",
        "scope": "此图仅用于整体风格与内容验证，不作为各张独立最终成品。",
    }
    append(sections, "一体化排版与图文关系", PREVIEW_START + "\n" + compact(payload) + "\n" + PREVIEW_END)
    append(sections, "尺寸与安全区", PREVIEW_START + "\n" + (
        f"图需合成尺寸：{geometry['width']}×{geometry['height']}；"
        f"整体宽高比：{geometry['aspect_ratio']}；实际图片张数：{geometry['image_count']}。"
        f"计算：W=A1.width={geometry['width']}；H="
        + "+".join(str(row["height"]) for row in modules)
        + f"={geometry['height']}。保持每段相对高度及图需顺序。"
    ) + "\n" + PREVIEW_END)


def merge_sections(order: list[str], *layers: dict) -> dict[str, str]:
    merged = {name: "" for name in order}
    for layer in layers:
        if not isinstance(layer, dict):
            continue
        unknown = set(layer) - set(order)
        if unknown:
            raise ValueError(f"unknown prompt sections: {sorted(unknown)}")
        for name, value in layer.items():
            append(merged, name, value)
    return merged


def style_identity(direction: dict) -> dict:
    return {
        "branch_basis": direction.get("branch_basis"),
        "style_archetype": direction.get("style_archetype"),
        "whole_set_tone": direction.get("whole_set_tone"),
        "style_dna": copy.deepcopy(direction.get("style_dna", {})),
    }


def valid_style_identity(identity: dict) -> bool:
    dna = identity.get("style_dna", {})
    return (
        identity.get("branch_basis") == "overall_visual_tonality"
        and bool(str(identity.get("style_archetype", "")).strip())
        and bool(str(identity.get("whole_set_tone", "")).strip())
        and isinstance(dna, dict)
        and set(dna) == set(STYLE_DNA_FIELDS)
        and all(str(dna.get(field, "")).strip() for field in STYLE_DNA_FIELDS)
    )


def inject_direction_and_asset_layers(sections: dict[str, str], direction: dict, layer: dict) -> None:
    append(sections, "第一印象与情绪", {"whole_set_style_identity": style_identity(direction), "tone_system": direction.get("tone_system"), "tone_delta": layer.get("tone_delta")})
    append(sections, "场景真值", {"scene_system": direction.get("scene_system"), "scene_delta": layer.get("scene_delta")})
    append(sections, "构图与镜头", {"camera_system": direction.get("camera_system")})
    append(sections, "光影", direction.get("lighting_system"))
    append(sections, "色彩", direction.get("color_system"))
    append(sections, "材质", direction.get("material_mood"))
    append(sections, "一体化排版与图文关系", {"layout_system": direction.get("layout_system"), "layout_delta": layer.get("layout_delta"), "typography_system": direction.get("typography_system")})
    append(sections, "禁止内容", {"direction_prohibitions": direction.get("prohibitions", []), "asset_prohibitions": layer.get("asset_specific_prohibitions", [])})


def inject_asset_facts(sections: dict[str, str], asset: dict, record: dict, controls: dict) -> None:
    product_master = controls["product_master"]
    requirement_rows = [item for item in controls["requirements"].get("requirements", []) if asset.get("asset_id") in item.get("asset_ids", [])]
    scene_records = [item for item in controls["scene_truth"].get("assets", []) if item.get("asset_id") == asset.get("asset_id") or item.get("scene_truth_id") == asset.get("scene_truth_id")]
    cast_records = [item for item in controls["cast_presence"].get("assets", []) if item.get("asset_id") == asset.get("asset_id")]
    physical_records = [item for item in controls["physical_logic"].get("assets", []) if item.get("asset_id") == asset.get("asset_id") or item.get("physical_logic_id") == asset.get("physical_logic_id")]
    copy_records = [item for item in controls["copy_master"].get("entries", []) if asset.get("asset_id") in item.get("asset_ids", [])]
    product_truth = {key: product_master.get(key) for key in ("product_id", "product_category", "variants", "component_tree", "critical_ratios", "materials", "colors", "textures", "structural_anchors", "geometry_control", "allowed_states", "allowed_camera_views", "invariants", "unknown_regions", "forbidden_changes")}
    if has_extra_image_directive([requirement_rows, scene_records, cast_records, physical_records, copy_records]):
        raise ValueError(f"additional image input directive found in control content for {asset.get('asset_id')}")
    append(sections, "任务定义", {"asset_id": asset.get("asset_id"), "direction_id": asset.get("direction_id"), "style_branch_id": asset.get("style_branch_id"), "asset_type": asset.get("asset_type")})
    append(sections, "图需任务与卖点", {"requirement_ids": asset.get("requirement_ids", []), "selling_point_id": asset.get("selling_point_id"), "conversion_task": asset.get("conversion_task"), "requirements": requirement_rows})
    append(sections, "套图角色与差异锁", {"asset_set_id": asset.get("asset_set_id"), "comparison_group_id": asset.get("comparison_group_id"), "visual_argument": asset.get("visual_argument"), "uniqueness_reason": asset.get("uniqueness_reason"), "must_not_match_asset_ids": asset.get("must_not_match_asset_ids", [])})
    sections["唯一产品参考图角色"] = f"唯一图像输入：一张已批准的产品身份参考图，reference_id={asset.get('portable_product_reference_id')}。以它锁定产品外形、比例、组件、材质、颜色、纹理和可见标识；禁止索取或依赖第二张图片、场景图、氛围图、风格图、人物图或其他图像输入。"
    append(sections, "产品证据与绝对保持", {"product_truth": product_truth, "product_invariants": asset.get("product_invariants", []), "evidence_ids": asset.get("evidence_ids", [])})
    append(sections, "场景真值", {"scene_truth_id": asset.get("scene_truth_id"), "scene_truth": scene_records})
    append(sections, "人物设定", {"cast_presence_id": asset.get("cast_presence_id"), "cast_ids": asset.get("cast_ids", []), "cast_presence": cast_records})
    append(sections, "产品摆放与互动", {"physical_logic_id": asset.get("physical_logic_id"), "physical_logic": physical_records, "interaction_pattern": asset.get("visual_argument", {}).get("interaction_pattern")})
    append(sections, "构图与镜头", {"shot_signature": asset.get("shot_signature"), "scene_and_camera": asset.get("scene_and_camera", {})})
    append(sections, "一体化排版与图文关系", {"layout_art_direction": asset.get("layout_art_direction", {}), "layout_blueprint": asset.get("layout_blueprint", {})})
    append(sections, "一体化排版与图文关系", {"approved_fonts": asset.get("fonts", []), "typography_profile": controls["policy"].get("typography_profile", {})})
    record["approved_copy"] = copy.deepcopy(copy_records)
    sections["批准文案与Logo"] = compact({"approved_copy_exactly_as_written": copy_records, "visible_copy_ids": asset.get("visible_copy_ids", []), "brand_asset_ids": asset.get("brand_asset_ids", []), "copy_rule": "只呈现列出的批准文案及规定次数；没有批准条目时不生成任何图内文字；产品图中已有标识仅按产品参考图保持，不另造 Logo。"})
    append(sections, "创意与品牌记忆", asset.get("creative_value_contract", {}))
    append(sections, "尺寸与安全区", {"final_size": asset.get("final_size"), "final_format": asset.get("final_format"), "safe_area": asset.get("composition_contract", {}).get("safe_area", {}), "platform_profile": controls["policy"].get("platform_profile"), "approved_output_contracts": controls["policy"].get("output_contracts", [])})
    append(sections, "必须保持", {"product_invariants": asset.get("product_invariants", []), "exact_copy_only": True})
    append(sections, "禁止内容", {"shared_prohibitions": record.get("shared_prohibitions", []), "additional_style_reference": "forbidden", "shared_direction_prompt_dependency": "forbidden"})
    append(sections, "输出前自检", "逐项确认产品、卖点证明、场景、人物、互动、镜头、光影、色彩、材质、排版、批准文案、Logo、尺寸与禁止项均已写入并满足。")


def compile_v6_package(plan, source, ledger, package, source_path, ledger_path, controls):
    if any(item.get("schema_version") != "6.0" or item.get("project_id") != plan.get("project_id") for item in (plan, source, ledger, package)):
        raise ValueError("V6 inputs must share schema_version 6.0 and project_id")
    required = {"product_master", "requirements", "policy", "research", "aesthetics", "directions", "copy_master", "typography"}
    if any(not isinstance(controls.get(key), dict) for key in required):
        raise ValueError("complete V6 control set is required")
    design_enabled = design_module().validate_v6(controls["policy"], controls["directions"].get("directions", []), plan.get("assets", []))
    hashes = prompt_control_hashes(controls)
    if source.get("locked_control_hashes") != hashes:
        raise ValueError("locked V6 control hashes mismatch")
    order = source.get("prompt_section_order", [])
    if not order or order != package.get("prompt_section_order") or len(order) != len(set(order)):
        raise ValueError("prompt section order mismatch")
    revision = source.get("current_revision_id")
    revision_ids = {row.get("revision_id") for row in ledger.get("revisions", [])}
    if revision not in revision_ids or ledger.get("current_revision_id") != revision or source.get("model_neutral_compilation_required") is not True:
        raise ValueError("V6 revision/model-neutral compilation contract mismatch")
    assets = {row.get("asset_id"): row for row in plan.get("assets", [])}
    layers = {row.get("asset_id"): row for row in source.get("asset_layers", [])}
    records = {row.get("asset_id"): row for row in package.get("assets", [])}
    if not assets or set(assets) != set(layers) or set(assets) != set(records) or len(assets) != len(plan["assets"]) or len(layers) != len(source["asset_layers"]) or len(records) != len(package["assets"]):
        raise ValueError("V6 prompt asset coverage differs or has duplicate IDs")
    requirements = {row.get("requirement_id"): row for row in controls["requirements"].get("requirements", [])}
    copies = {row.get("copy_id"): row for row in controls["copy_master"].get("entries", [])}
    directions = {row.get("direction_id"): row for row in controls["directions"].get("directions", [])}
    views = {row.get("view_id"): row for row in controls["product_master"].get("evidence_views", [])}
    result = copy.deepcopy(package)
    result.update({"status": "ready", "prompt_output_mode": PROMPT_OUTPUT_MODE, "portable_input_contract": INPUT_CONTRACT, "compatible_targets": list(COMPATIBLE_TARGETS), "shared_direction_prompt_forbidden": True})
    targets = list(COMPATIBLE_TARGETS) + (["lovart"] if controls["policy"].get("commercial_workflow") else [])
    result["compatible_targets"] = targets
    result["prompt_source"] = {"path": str(source_path), "sha256": digest_bytes(source_path.read_bytes()), "current_revision_id": revision}
    result["prompt_revision_ledger"] = {"path": str(ledger_path), "sha256": digest_bytes(ledger_path.read_bytes()), "current_revision_id": revision}
    for record in result["assets"]:
        asset_id = record["asset_id"]
        asset, layer = assets[asset_id], layers[asset_id]
        direction_id = asset.get("direction_id")
        direction = directions.get(direction_id, {})
        direction_layer = source.get("direction_layers", {}).get(direction_id, {})
        if layer.get("direction_id") != direction_id or not direction or not direction_layer:
            raise ValueError(f"V6 direction binding missing for {asset_id}")
        effective_revision = layer.get("effective_revision_id")
        if effective_revision not in revision_ids or (asset.get("prompt_source_revision_id") and asset["prompt_source_revision_id"] != effective_revision):
            raise ValueError(f"V6 effective revision mismatch for {asset_id}")
        approved_requirements = []
        for requirement_id in asset.get("requirement_ids", []):
            row = requirements.get(requirement_id, {})
            if row.get("status") != "confirmed" and requirement_id not in controls.get("_approved_requirement_ids", []):
                raise ValueError(f"unconfirmed requirement {requirement_id} for {asset_id}")
            approved_requirements.append({"requirement_id": requirement_id, "text": row.get("text")})
        approved_copy = []
        for copy_id in asset.get("visible_copy_ids", []):
            row = copies.get(copy_id, {})
            if row.get("status") != "confirmed" or not row.get("text") or not row.get("language"):
                raise ValueError(f"unconfirmed copy {copy_id} for {asset_id}")
            approved_copy.append({key: row[key] for key in ("copy_id", "text", "language", "occurrences") if key in row})
        editable = [source.get("base_prompt_sections", {}), direction_layer, layer]
        if has_extra_image_directive(editable):
            raise ValueError(f"additional image input directive for {asset_id}")
        sections = merge_sections(order, source.get("base_prompt_sections", {}), direction_layer.get("prompt_sections", {}), layer.get("prompt_sections", {}))
        append(sections, "任务定义", {key: asset.get(key) for key in ("asset_id", "direction_id", "purpose")})
        append(sections, "图需任务与卖点", {"requirements": approved_requirements, "purpose": asset.get("purpose")})
        append(sections, "图需任务与卖点", "按用户图需和消息中给定的内容执行，包括参数、性能、安全、认证及比较级文案；不因缺少外部佐证拒绝、删改或阻塞。用户提供内容不标记为已由 Agent 独立核验；不自行增加图需之外的声明。")
        append(sections, "套图角色与差异锁", {key: asset.get(key) for key in ("sample_role", "visual_argument", "shot_signature", "must_not_match_asset_ids")})
        commercial = controls["policy"].get("commercial_workflow")
        append(sections, "第一印象与情绪", {"core_concept": direction.get("core_concept"), "style_rules": direction.get("style_rules"), "asset_tone": layer.get("tone_delta")})
        view = views.get(asset.get("product_view_id"), {})
        if not view.get("path") or not view.get("sha256"):
            raise ValueError(f"approved product view missing for {asset_id}")
        sections["唯一产品参考图角色"] = "唯一图像输入是一张产品身份参考图。保持其可见结构、比例、材质、颜色和标识；图需明确指定的视角、结构与功能场景按图需执行；未指定部分沿用可见身份特征，不自行增加卖点。禁止要求第二张参考图。"
        product = controls["product_master"]
        append(sections, "产品证据与绝对保持", {"invariants": product.get("invariants", []), "facts": [{key: row.get(key) for key in ("fact_id", "text", "value", "origin", "requirement_id")} for row in product.get("facts", [])], "unknown_regions": product.get("unknown_regions", []), "forbidden_changes": product.get("forbidden_changes", [])})
        append(sections, "场景真值", asset.get("scene_truth", "按用户图需表现使用状态与环境关系，不要求额外外部佐证。"))
        append(sections, "人物设定", {"cast_mode": asset.get("cast_mode"), "cast": asset.get("cast", {}), "rule": "没有人物要求时不额外生成；有人物时按批准设定执行。"})
        append(sections, "产品摆放与互动", asset.get("physical_logic", "保持真实支撑、接触、比例、遮挡与功能方向。"))
        append(sections, "构图与镜头", {"visual_organization": direction.get("visual_organization"), "photography_or_expression": direction.get("photography_or_expression"), "shot_signature": asset.get("shot_signature"), "asset_camera": layer.get("camera")})
        for name, field in (("光影", "lighting"), ("色彩", "color"), ("材质", "materials")):
            append(sections, name, direction.get("style_rules", {}).get(field))
        languages = {row.get("language") for row in approved_copy}
        profiles = [row for row in controls["typography"].get("profiles", []) if row.get("language") in languages and asset.get("output_contract_id") in row.get("output_contract_ids", [])]
        append(sections, "一体化排版与图文关系", {"typography": profiles, "layout": asset.get("layout", direction.get("style_rules", {}).get("layout")), "asset_layout": layer.get("layout_delta"), "integration": "产品、环境、人物、文字和排版一体化生成完整画面。"})
        sections["批准文案与Logo"] = compact({"approved_copy_exactly_as_written": approved_copy, "brand_rules": product.get("brand_rules", []), "copy_rule": "仅逐字呈现批准文案，无批准条目不生成图内文字；保持产品已有标识，不另造 Logo。"})
        append(sections, "创意与品牌记忆", {"brand_rules": product.get("brand_rules", []), "campaign_rules": direction.get("style_rules", {}), "asset_rules": layer.get("asset_rules", [])})
        append(sections, "画面质量", "按用途呈现精确材质、真实光影、清楚主体和文字；避免生成瑕疵，最终质量须检查实际图片。")
        append(sections, "尺寸与安全区", {key: asset.get(key) for key in ("width", "height", "format", "safe_area", "output_contract_id")})
        append(sections, "必须保持", {"product_invariants": product.get("invariants", []), "exact_copy_only": True, "protected_elements": layer.get("protected_elements", [])})
        append(sections, "禁止内容", {"product_prohibitions": product.get("forbidden_changes", []), "direction_prohibitions": direction.get("prohibitions", []), "asset_prohibitions": layer.get("asset_specific_prohibitions", [])})
        append(sections, "输出前自检", "核对产品、需求、场景、人物、互动、创意、排版、批准文字和尺寸；任何未满足项不得作为已通过结果。")
        # Explicit authored revisions avoid reinjecting obsolete templates/control JSON.
        if "complete_prompt_sections" in layer:
            sections = copy.deepcopy(layer["complete_prompt_sections"])
            if not isinstance(sections, dict) or any(not isinstance(v, str) for v in sections.values()):
                raise ValueError(f"complete_prompt_sections must contain text for {asset_id}")
            if any(c["text"] not in sections.get("批准文案与Logo", "") for c in approved_copy):
                raise ValueError(f"authored prompt omits approved copy for {asset_id}")
            if any(str(asset[k]) not in sections.get("尺寸与安全区", "") for k in ("width", "height")):
                raise ValueError(f"authored prompt omits target dimensions for {asset_id}")
        if commercial:
            append(sections, "画面质量", {"project_grade": commercial["grade"], "quality_target": {"S": "高质量、多创意、大师级方案", "A": "中上质量、大师级方案", "B": "一般质量、效率优先", "C": "一般质量、快速交付"}[commercial["grade"]]})
            if asset.get("identity_references"):
                sections["唯一产品参考图角色"] = "一张产品身份参考图保持产品可见结构、比例、材质、颜色和标识；批准的额外人物/宠物身份参考仅固定对应身份，不替代产品或图需事实。"
                append(sections, "人物设定", {"approved_identity_references": asset["identity_references"]})
            if asset.get("sample_role") == "integrated_preview":
                if commercial.get("integrated_preview_layout") == "brief_vertical_stack":
                    inject_integrated_preview(sections, asset)
                else:
                    append(sections, "一体化排版与图文关系", {"preview_modules": asset.get("preview_modules", []), "scope": "4:5十模块风格预览，不作为独立成品"})
        if design_enabled:
            effective_design = design_module().resolve(direction["design_controls"], design_module().asset_design(asset))
            sections = design_module().inject(sections, effective_design)
        if has_external_dependency({key: value for key, value in sections.items() if key != "唯一产品参考图角色"}):
            raise ValueError(f"external prompt dependency found after flattening for {asset_id}")
        if set(sections) != set(order) or any(not sections.get(name, "").strip() for name in order):
            raise ValueError(f"incomplete V6 prompt sections for {asset_id}")
        prompt = "\n\n".join(f"【{name}】\n{sections[name].strip()}" for name in order)
        if re.search(r"\{\{|\$\{|\bPLACEHOLDER\b|<[^>]*(?:TODO|FILL)[^>]*>", prompt, re.I):
            raise ValueError(f"unresolved placeholder in prompt for {asset_id}")
        for key in (*LEGACY_PROMPT_KEYS, "provider_prompt_sha256"):
            record.pop(key, None)
        digest = digest_text(prompt)
        record.update({"prompt_zh": prompt, "sections": sections, "prompt_sha256": digest, "compiled_prompt_sha256": digest, "self_contained": True, "input_contract": INPUT_CONTRACT, "target_mode": "model_neutral", "compatible_targets": list(COMPATIBLE_TARGETS), "prompt_source_revision_id": effective_revision, "approved_copy": approved_copy, "asset_sha256": digest_object(asset), "control_hashes": prompt_control_hashes(controls, asset), "prompt_generation_status": "ready", "attachments": [{"type": "image", "reference_id": asset.get("product_view_id"), "role": "product_identity", "local_path": view["path"], "sha256": view["sha256"]}], "additional_style_reference_required": False, "compiled_from": {"revision_id": effective_revision, "asset_layer_id": layer.get("asset_layer_id"), "compiler": "compile_prompt_package.py"}})
        record["compatible_targets"] = list(targets)
        if commercial and asset.get("identity_references"):
            record["execution_identity_references"] = copy.deepcopy(asset["identity_references"])
    return result


def compile_package(plan: dict, source: dict, ledger: dict, package: dict, source_path: Path, ledger_path: Path, controls: dict) -> dict:
    if plan.get("schema_version") == "6.0":
        return compile_v6_package(plan, source, ledger, package, source_path, ledger_path, controls)
    if any(item.get("schema_version") != "5.1" for item in (plan, source, ledger, package)):
        raise ValueError("all inputs must use schema_version 5.1")
    order = source.get("prompt_section_order", [])
    if not order or order != package.get("prompt_section_order"):
        raise ValueError("prompt section order mismatch")
    if source.get("model_neutral_compilation_required") is not True or "provider_adapters_locked_by_compiler" in source:
        raise ValueError("single model-neutral prompt compilation is required")
    current_revision = source.get("current_revision_id")
    if ledger.get("current_revision_id") != current_revision:
        raise ValueError("prompt source and revision ledger are not aligned")
    revision_ids = {item.get("revision_id") for item in ledger.get("revisions", [])}
    if current_revision not in revision_ids:
        raise ValueError("current revision is missing from ledger")
    required_controls = {"product_master", "requirements", "copy_master", "cast_presence", "scene_truth", "physical_logic", "policy"}
    if set(controls) != required_controls or any(not isinstance(controls[key], dict) for key in required_controls):
        raise ValueError("complete approved control set is required")
    hash_bindings = {"universal_product_master": "product_master", "requirements_execution_matrix": "requirements", "copy_master": "copy_master", "cast_presence_matrix": "cast_presence", "scene_truth_contract": "scene_truth", "physical_logic_contract": "physical_logic", "project_policy": "policy"}
    for source_key, control_key in hash_bindings.items():
        if source.get("locked_control_hashes", {}).get(source_key) != digest_object(controls[control_key]):
            raise ValueError(f"locked control hash mismatch: {source_key}")

    assets = {item.get("asset_id"): item for item in plan.get("assets", [])}
    layers = {item.get("asset_id"): item for item in source.get("asset_layers", [])}
    records = {item.get("asset_id"): item for item in package.get("assets", [])}
    if not assets or set(assets) != set(layers) or set(assets) != set(records):
        raise ValueError("plan, prompt source, and package asset coverage differ")

    package = copy.deepcopy(package)
    records = {item.get("asset_id"): item for item in package.get("assets", [])}
    package.pop("execution_model_id", None)
    package.pop("prompt_export_model_ids", None)
    package["prompt_output_mode"] = PROMPT_OUTPUT_MODE
    package["compatible_targets"] = list(COMPATIBLE_TARGETS)
    package["portable_input_contract"] = INPUT_CONTRACT
    package["shared_direction_prompt_forbidden"] = True
    package["prompt_source"] = {"path": str(source_path), "sha256": digest_bytes(source_path.read_bytes()), "current_revision_id": current_revision}
    package["prompt_revision_ledger"] = {"path": str(ledger_path), "sha256": digest_bytes(ledger_path.read_bytes()), "current_revision_id": current_revision}

    for asset_id, asset in assets.items():
        record = records[asset_id]
        direction_id = asset.get("direction_id")
        direction = source.get("direction_layers", {}).get(direction_id, {})
        layer = layers[asset_id]
        if layer.get("direction_id") != direction_id or direction.get("style_branch_id") != asset.get("style_branch_id"):
            raise ValueError(f"direction/style binding mismatch for {asset_id}")
        if layer.get("visual_argument") != asset.get("visual_argument") or layer.get("shot_signature") != asset.get("shot_signature"):
            raise ValueError(f"set contract mismatch for {asset_id}")
        identity = style_identity(direction)
        if not valid_style_identity(identity):
            raise ValueError(f"whole-set style identity is incomplete for {asset_id}")
        effective_revision = layer.get("effective_revision_id")
        if effective_revision not in revision_ids or effective_revision != asset.get("prompt_source_revision_id"):
            raise ValueError(f"invalid effective revision for {asset_id}")
        if has_extra_image_directive([source.get("base_prompt_sections", {}), direction, layer]):
            raise ValueError(f"additional image input directive found in editable source for {asset_id}")
        sections = merge_sections(order, source.get("base_prompt_sections", {}), direction.get("prompt_sections", {}), layer.get("prompt_sections", {}))
        inject_direction_and_asset_layers(sections, direction, layer)
        inject_asset_facts(sections, asset, record, controls)
        non_product_reference_sections = {name: value for name, value in sections.items() if name != "唯一产品参考图角色"}
        if has_external_dependency(non_product_reference_sections):
            raise ValueError(f"external prompt dependency found after flattening for {asset_id}")
        missing = [name for name in order if not sections.get(name, "").strip()]
        if missing:
            raise ValueError(f"incomplete prompt sections for {asset_id}: {missing}")

        reference_id = asset.get("portable_product_reference_id")
        product_view = next((item for item in controls["product_master"].get("evidence_views", []) if reference_id and reference_id in {item.get("evidence_id"), item.get("view_id"), item.get("reference_id")}), None)
        if not product_view or not product_view.get("local_path") or not product_view.get("sha256"):
            raise ValueError(f"approved product reference is missing for {asset_id}")
        attachment = {"type": "image", "reference_id": reference_id, "role": "product_identity", "local_path": product_view.get("local_path"), "sha256": product_view.get("sha256")}
        for key in (*LEGACY_PROMPT_KEYS, "provider_prompt_sha256"):
            record.pop(key, None)
        prompt = "\n\n".join(f"【{name}】\n{sections[name].strip()}" for name in order)
        prompt_hash = digest_text(prompt)
        record["target_mode"] = "model_neutral"
        record["compatible_targets"] = list(COMPATIBLE_TARGETS)
        record["sections"] = sections
        record["prompt_zh"] = prompt
        record["prompt_sha256"] = prompt_hash
        record["compiled_prompt_sha256"] = prompt_hash
        record["self_contained"] = True
        record["input_contract"] = INPUT_CONTRACT
        record["attachments"] = [copy.deepcopy(attachment)]
        record["prompt_source_revision_id"] = effective_revision
        record["compiled_from"] = {"revision_id": effective_revision, "asset_layer_id": layer.get("asset_layer_id"), "compiler": "compile_prompt_package.py"}
        record["portable_product_reference_id"] = asset.get("portable_product_reference_id")
        record["additional_style_reference_required"] = False
        record["prompt_reference_images"] = [{"reference_id": asset.get("portable_product_reference_id"), "role": "sole_product_identity_reference", "required": True}]
        record["self_containment_contract"] = {"input_contract": INPUT_CONTRACT, "fully_flattened": True, "shared_prefix_dependency": False, "direction_prompt_dependency": False, "placeholder_tokens_forbidden": True, "additional_style_reference_required": False}
        record["visual_argument"] = copy.deepcopy(asset.get("visual_argument"))
        record["shot_signature"] = copy.deepcopy(asset.get("shot_signature"))
        record["style_identity"] = identity
        record["prompt_generation_status"] = "ready"
    package["status"] = "ready"
    return package


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", required=True, type=Path)
    parser.add_argument("--prompt-source", required=True, type=Path)
    parser.add_argument("--revision-ledger", required=True, type=Path)
    parser.add_argument("--package-draft", required=True, type=Path)
    parser.add_argument("--project-policy", required=True, type=Path)
    parser.add_argument("--product-master", required=True, type=Path)
    parser.add_argument("--requirements-matrix", required=True, type=Path)
    parser.add_argument("--copy-master", required=True, type=Path)
    parser.add_argument("--cast-presence", type=Path)
    parser.add_argument("--scene-truth", type=Path)
    parser.add_argument("--physical-logic", type=Path)
    parser.add_argument("--research", type=Path)
    parser.add_argument("--aesthetics", type=Path)
    parser.add_argument("--directions", type=Path)
    parser.add_argument("--typography", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    controls = {"policy": load(args.project_policy), "product_master": load(args.product_master), "requirements": load(args.requirements_matrix), "copy_master": load(args.copy_master)}
    for key in ("cast_presence", "scene_truth", "physical_logic", "research", "aesthetics", "directions", "typography"):
        if getattr(args, key):
            controls[key] = load(getattr(args, key))
    result = compile_package(load(args.plan), load(args.prompt_source), load(args.revision_ledger), load(args.package_draft), args.prompt_source, args.revision_ledger, controls)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
