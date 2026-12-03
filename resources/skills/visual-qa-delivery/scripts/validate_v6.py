#!/usr/bin/env python3
"""V6 evidence checks. A passing report verifies records, not artistic quality.

Actual image judgment remains an independently recorded tool/human operation.
This module has no runtime/state mutations and keeps legacy gates untouched.
"""
from __future__ import annotations

import hashlib
import importlib.util
from io import BytesIO
import json
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

try:
    from PIL import Image
except ImportError:
    Image = None

CRITICAL_GATES = {
    "product_fidelity", "requirement_fidelity", "physical_logic",
    "integrated_generation", "art_direction", "commercial_expression",
    "image_quality", "dimensions_format", "platform_compliance", "usage_context",
}
REQUIRED_CONTROLS = {
    "product_master", "requirements", "policy", "research", "aesthetics",
    "directions", "copy_master", "typography",
}


def issue(failures, gate, asset_id=None, detail=None):
    row = {"gate": gate}
    if asset_id is not None:
        row["asset_id"] = asset_id
    if detail is not None:
        row["detail"] = detail
    failures.append(row)


def object_hash(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def commercial_rules():
    skills = Path(__file__).resolve().parents[2]
    path = next((skills / name / "scripts" / "commercial_rules.py" for name in ("twin-stars-agent-max", "twin-stars")
                 if (skills / name / "scripts" / "commercial_rules.py").is_file()), None)
    if path is None:
        raise ValueError("Max commercial workflow runtime is unavailable")
    spec = importlib.util.spec_from_file_location("visual_commercial_rules", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def qa_option(policy, key, default):
    """V6 policy groups QA settings; retain earlier top-level project values."""
    return policy.get("qa_policy", {}).get(key, policy.get(key, default))


def user_source(value):
    return (isinstance(value, dict) and value.get("type") == "user_message"
            and all(isinstance(value.get(k), str) and value[k].strip() for k in ("reference", "quote")))


def workflow_skip(policy, stage):
    """Explicit user exceptions affect new streamlined runs, never silent legacy migration."""
    override = policy.get("workflow_overrides", {})
    return (policy.get("workflow_profile") == "streamlined" and isinstance(override, dict)
            and user_source(override.get("source")) and isinstance(override.get("skip"), list)
            and stage in override["skip"])


def resolve(root, value):
    path = Path(str(value or ""))
    return path if path.is_absolute() else Path(root) / path


def file_hash(root, value):
    path = resolve(root, value)
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None


def image_info(root, value):
    if Image is None:
        return None
    try:
        with Image.open(resolve(root, value)) as image:
            image.load()
            return {"width": image.width, "height": image.height, "format": image.format}
    except (OSError, ValueError, Image.DecompressionBombError):
        return None


def indexed(rows, key, failures, gate):
    if not isinstance(rows, list) or any(not isinstance(row, dict) or not row.get(key) for row in rows):
        issue(failures, gate, detail="expected rows with unique identifiers")
        return {}
    result = {row[key]: row for row in rows}
    if len(result) != len(rows):
        issue(failures, gate, detail="duplicate identifiers")
    return result


def validate_research(research, root, requirements=None):
    failures = []
    sources = indexed(research.get("sources", []), "source_id", failures, "research_sources")
    coverage = indexed(research.get("coverage", []), "question_id", failures, "research_coverage")
    if not coverage:
        issue(failures, "research_coverage_missing")
    for source_id, source in sources.items():
        if user_supplied_content(source, requirements or {}):
            continue
        url = urlparse(str(source.get("url", "")))
        locator_valid = (url.scheme in {"http", "https"} and bool(url.netloc)) or (source.get("path") and resolve(root, source["path"]).is_file())
        if not locator_valid or not source.get("accessed_at") or not source.get("observation"):
            issue(failures, "research_source_evidence", detail=source_id)
        if source.get("path") and source.get("sha256") != file_hash(root, source["path"]):
            issue(failures, "research_source_hash", detail=source_id)
    for question_id, row in coverage.items():
        if user_supplied_content(row, requirements or {}):
            continue
        if not row.get("topic") or row.get("status") not in {"supported", "hypothesis", "conflict"}:
            issue(failures, "research_question_status", detail=question_id)
        evidence = row.get("evidence_ids", [])
        if any(value not in sources for value in evidence) or (row.get("status") == "supported" and not evidence):
            issue(failures, "research_question_evidence", detail=question_id)
    # No universal source/domain/reference quotas: coverage is question based.
    return failures


def validate_aesthetics(aesthetics, research, root, failures):
    references = indexed(aesthetics.get("references", []), "reference_id", failures, "aesthetic_references")
    source_ids = {row.get("source_id") for row in research.get("sources", [])}
    if {row.get("kind") for row in references.values()} != {"positive", "negative"}:
        issue(failures, "aesthetic_reference_polarity")
    for reference_id, row in references.items():
        if row.get("source_id") not in source_ids or not row.get("observation") or not row.get("design_implication"):
            issue(failures, "aesthetic_reference_anchor", detail=reference_id)
        inspected = row.get("inspected_image", {})
        if row.get("inspection_method") != "actual_image_inspection" or not image_info(root, inspected.get("path")) or not inspected.get("sha256") or inspected.get("sha256") != file_hash(root, inspected.get("path")):
            issue(failures, "aesthetic_actual_image_evidence", detail=reference_id)
    rubric = aesthetics.get("rubric", [])
    if not rubric:
        issue(failures, "aesthetic_rubric_missing")
    for row in rubric:
        if not row.get("criterion") or not row.get("observable_target") or not row.get("reference_ids") or any(ref not in references for ref in row.get("reference_ids", [])):
            issue(failures, "aesthetic_rubric_observable", detail=row.get("criterion"))


def validate_ocr(asset, report, copy_master, image_sha256, confidence_threshold=0.9):
    """Exact approved text; OCR uncertainty needs an image-bound manual decision."""
    failures = []
    asset_id = asset.get("asset_id")
    visible_ids = asset.get("visible_copy_ids", [])
    copies = {row.get("copy_id"): row for row in copy_master.get("entries", [])}
    languages = {copies[copy_id].get("language") for copy_id in visible_ids if copy_id in copies}
    if report.get("image_sha256") != image_sha256 or not image_sha256:
        issue(failures, "ocr_image_binding", asset_id)
    if report.get("status") == "unavailable":
        issue(failures, "blocked_runtime_ocr_unavailable", asset_id)
        return failures
    regions = report.get("regions", [])
    ids = [row.get("copy_id") for row in regions]
    expected_counts = {copy_id: copies.get(copy_id, {}).get("occurrences", 1) for copy_id in visible_ids}
    if any(type(value) is not int or value < 1 for value in expected_counts.values()) or Counter(ids) != expected_counts:
        issue(failures, "ocr_region_coverage", asset_id)
    if visible_ids and (not report.get("engine") or not languages.issubset(set(report.get("languages", []))) or None in languages):
        issue(failures, "ocr_language_engine", asset_id)
    uncertain = []
    for region in regions:
        copy_id = region.get("copy_id")
        approved = copies.get(copy_id, {})
        expected = approved.get("text")
        confidence = region.get("confidence")
        bounds = region.get("bbox")
        if not isinstance(bounds, list) or len(bounds) != 4 or not all(isinstance(n, (int, float)) for n in bounds) or (bounds[2] <= bounds[0] or bounds[3] <= bounds[1]):
            issue(failures, "ocr_region_bounds", asset_id, copy_id)
        if approved.get("status") != "confirmed" or not isinstance(expected, str):
            issue(failures, "ocr_unapproved_copy", asset_id, copy_id)
        if region.get("observed_text") != expected or not isinstance(confidence, (int, float)) or not confidence_threshold <= confidence <= 1:
            uncertain.append(copy_id)
    scan = report.get("full_image_scan", {})
    if scan.get("status") != "pass" or scan.get("extra_text") != []:
        uncertain.append("full_image_scan")
    if uncertain:
        manual = report.get("manual_review", {})
        observed = manual.get("observed_copy", {})
        resolved = (
            manual.get("status") == "pass" and manual.get("image_sha256") == image_sha256
            and bool(manual.get("reviewer_id")) and bool(manual.get("reviewed_at"))
            and bool(manual.get("observation")) and manual.get("extra_text") == []
            and set(observed) == set(visible_ids)
            and all(observed.get(copy_id) == (copies.get(copy_id, {}).get("text") if expected_counts[copy_id] == 1 else [copies.get(copy_id, {}).get("text")] * expected_counts[copy_id]) for copy_id in visible_ids)
        )
        if not resolved:
            issue(failures, "ocr_needs_review", asset_id, uncertain)
    if report.get("status") != "pass":
        issue(failures, "ocr_status", asset_id, report.get("status", "missing"))
    return failures


def validate_review(asset, review, root, controls, manifest_record=None):
    failures = []
    manifest_record = manifest_record or {}
    asset_id = asset.get("asset_id")
    digest = file_hash(root, manifest_record.get("output_path"))
    if not digest or review.get("image_sha256") != digest or file_hash(root, review.get("image_path")) != digest:
        issue(failures, "review_image_binding", asset_id)
    producer = manifest_record.get("producer_id")
    self_check = (controls.get("policy", {}).get("workflow_profile") == "streamlined"
                  and controls.get("_stage") == "sample" and review.get("review_type") == "creator_self")
    if not producer or review.get("producer_id") != producer or not review.get("reviewer_id") or (review.get("reviewer_id") == producer) != self_check:
        issue(failures, "review_independence", asset_id)
    if (review.get("review_type") not in {"independent_agent", "human"} and not self_check) or not review.get("reviewed_at"):
        issue(failures, "review_identity", asset_id)
    required_methods = {"actual_image_inspection", "usage_context_inspection"}
    if not required_methods.issubset(set(review.get("methods", []))) or not review.get("observations"):
        issue(failures, "review_actual_observation", asset_id)
    allowed_blind_inputs = {"actual_image", "original_requirements", "product_evidence", "aesthetic_standard"}
    if not self_check and set(review.get("first_round_inputs", [])) != allowed_blind_inputs:
        issue(failures, "review_blind_inputs", asset_id)
    if review.get("stale_due_to_revision") is not False:
        issue(failures, "review_stale_revision", asset_id)
    expected_bindings = review_bindings(asset, controls)
    if any(review.get("bindings", {}).get(key) != value for key, value in expected_bindings.items()):
        issue(failures, "review_control_binding", asset_id)
    gates = review.get("hard_gates", {})
    required = CRITICAL_GATES | {"cast_presence"}
    if asset.get("cast_mode") == "present":
        required.add("cast_fidelity")
    if asset.get("visible_copy_ids"):
        required |= {"copy_exactness", "font"}
    if asset.get("brand_asset_ids"):
        required.add("logo")
    for name in required:
        gate = gates.get(name, {})
        if gate.get("status") != "pass" or not gate.get("evidence"):
            issue(failures, "review_hard_gate", asset_id, name)
    na_allowed = {"copy_exactness", "font"} if not asset.get("visible_copy_ids") else set()
    if not asset.get("brand_asset_ids"):
        na_allowed.add("logo")
    if asset.get("cast_mode") == "none":
        na_allowed.add("cast_fidelity")
    for name, gate in gates.items():
        if gate.get("status") == "not_applicable" and (name not in na_allowed or not gate.get("reason")):
            issue(failures, "review_invalid_not_applicable", asset_id, name)
        if gate.get("status") not in {"pass", "not_applicable"}:
            issue(failures, "review_unresolved_gate", asset_id, name)
    # OCR and visual typography are distinct. A font file cannot pass the latter.
    policy = controls["policy"]
    risk_based = policy.get("workflow_profile") == "streamlined" and qa_option(policy, "ocr_mode", "required") == "risk_based"
    skip_ocr = workflow_skip(policy, "ocr") or (risk_based and not asset.get("visible_copy_ids") and not asset.get("ocr_required"))
    if not self_check and not skip_ocr:
        failures.extend(validate_ocr(asset, review.get("ocr", {}), controls["copy_master"], digest, qa_option(controls["policy"], "ocr_confidence_threshold", 0.9)))
    elif not self_check:
        expected = "skipped_by_user" if workflow_skip(policy, "ocr") else "not_applicable"
        if review.get("ocr", {}).get("status") != expected or not review.get("ocr", {}).get("reason"):
            issue(failures, "ocr_skip_disclosure", asset_id)
    if review.get("overall_status") != "pass":
        issue(failures, "review_status", asset_id)
    if not self_check:
        try:
            commercial_rules().validate_score(policy, review)
        except ValueError as error:
            issue(failures, "quality_score", asset_id, str(error))
    return failures


def validate_output(asset, manifest_record, root, policy):
    """Inspect both files and replay only permitted deterministic post-processing."""
    failures = []
    record = manifest_record or {}
    asset_id = asset.get("asset_id")
    info = image_info(root, record.get("output_path"))
    if info != {key: asset.get(key) for key in ("width", "height", "format")}:
        issue(failures, "actual_dimensions_format", asset_id, info)
    if not record.get("sha256") or record.get("sha256") != file_hash(root, record.get("output_path")):
        issue(failures, "manifest_output_hash", asset_id)
    native = image_info(root, record.get("native_path"))
    if not native or not record.get("native_sha256") or record.get("native_sha256") != file_hash(root, record.get("native_path")):
        issue(failures, "native_image_evidence", asset_id)
    if not native or not info:
        return failures
    maximum_upscale = qa_option(policy, "maximum_upscale_factor", 1.05)
    scale = max(info["width"] / native["width"], info["height"] / native["height"])
    if scale > maximum_upscale:
        issue(failures, "native_upscale_limit", asset_id, scale)
    history = record.get("postprocess_history", [])
    if not isinstance(history, list):
        issue(failures, "postprocess_history", asset_id)
        return failures
    try:
        with Image.open(resolve(root, record.get("native_path"))) as image:
            replay = image.copy()
        resamples = 0
        cumulative_upscale = 1.0
        for step in history:
            operation = step.get("operation")
            if operation == "crop":
                box = step.get("box")
                xywh = [step.get(key) for key in ("x", "y", "width", "height")]
                if any(key in step for key in ("x", "y", "width", "height")):
                    if any(type(value) is not int for value in xywh):
                        raise ValueError("crop x/y/width/height must all be integers")
                    x, y, width, height = xywh
                    converted = [x, y, x + width, y + height]
                    if box is not None and box != converted:
                        raise ValueError("conflicting crop box and x/y/width/height")
                    box = converted
                if not isinstance(box, (list, tuple)):
                    raise ValueError("crop requires box or x/y/width/height")
                if len(box) != 4 or any(type(value) is not int for value in box) or not (0 <= box[0] < box[2] <= replay.width and 0 <= box[1] < box[3] <= replay.height):
                    raise ValueError("crop must remain within native pixels")
                approval = step.get("safe_crop_review", {})
                if approval.get("status") != "pass" or approval.get("image_sha256") != record.get("native_sha256") or not approval.get("reviewer_id") or not approval.get("observation"):
                    issue(failures, "safe_crop_review", asset_id)
                replay = replay.crop(tuple(box))
            elif operation == "resize":
                width, height = step.get("width"), step.get("height")
                if type(width) is not int or type(height) is not int or min(width, height) <= 0 or step.get("resample") != "LANCZOS":
                    raise ValueError("resize requires positive dimensions and LANCZOS")
                cumulative_upscale *= max(1, width / replay.width, height / replay.height)
                resamples += 1
                if abs(width / height - replay.width / replay.height) > max(1 / replay.height, 1 / height):
                    issue(failures, "postprocess_aspect_distortion", asset_id)
                replay = replay.resize((width, height), Image.Resampling.LANCZOS)
            elif operation == "format_convert":
                target = step.get("format")
                if target not in {"PNG", "JPEG", "WEBP"}:
                    raise ValueError("unsupported format conversion")
                buffer = BytesIO()
                options = {key: step[key] for key in ("quality", "subsampling", "lossless") if key in step}
                converted = replay.convert("RGB") if target == "JPEG" else replay
                converted.save(buffer, format=target, **options)
                buffer.seek(0)
                with Image.open(buffer) as image:
                    replay = image.copy()
            elif operation != "metadata":
                raise ValueError(f"unsupported post-processing operation: {operation}")
        if resamples > qa_option(policy, "maximum_resample_count", 1):
            issue(failures, "postprocess_resample_limit", asset_id, resamples)
        if cumulative_upscale > maximum_upscale:
            issue(failures, "native_upscale_limit", asset_id, cumulative_upscale)
        with Image.open(resolve(root, record.get("output_path"))) as output:
            if replay.size != output.size or replay.convert("RGBA").tobytes() != output.convert("RGBA").tobytes():
                issue(failures, "postprocess_pixels_differ", asset_id)
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        issue(failures, "postprocess_replay_failed", asset_id, str(error))
    return failures


def prompt_compiler():
    import importlib.util
    compiler_path = Path(__file__).resolve().parents[2] / "commerce-visual-strategy/scripts/compile_prompt_package.py"
    spec = importlib.util.spec_from_file_location("twin_stars_v6_prompt_revalidation", compiler_path)
    compiler = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(compiler)
    return compiler


def prompt_control_hashes(controls, asset=None):
    return prompt_compiler().prompt_control_hashes(controls, asset)


def design_controls():
    return prompt_compiler().design_module()


def review_bindings(asset, controls):
    hashes = prompt_control_hashes(controls, asset)
    bindings = {f"{key}_sha256": value for key, value in hashes.items()}
    bindings["product_sha256"] = bindings.pop("product_master_sha256")
    bindings["asset_sha256"] = object_hash(asset)
    return bindings


def validate_prompt_compilation(plan, package, root, controls):
    """Recompile immutable source files so edited prompt text cannot self-certify."""
    failures = []
    paths = []
    for key in ("prompt_source", "prompt_revision_ledger"):
        record = package.get(key, {})
        path = resolve(root, record.get("path"))
        if not path.is_file() or record.get("sha256") != file_hash(root, record.get("path")):
            issue(failures, "prompt_source_file_binding", detail=key)
        paths.append(path)
    if failures:
        return failures
    try:
        source, ledger = [json.loads(path.read_text(encoding="utf-8")) for path in paths]
        compiler = prompt_compiler()
        compiled = compiler.compile_package(plan, source, ledger, package, *paths, controls)
        expected = {row["asset_id"]: row for row in compiled.get("assets", [])}
        for row in package.get("assets", []):
            target = expected.get(row.get("asset_id"), {})
            if row.get("prompt_zh") != target.get("prompt_zh") or row.get("sections") != target.get("sections"):
                issue(failures, "prompt_differs_from_compilation", row.get("asset_id"))
    except (ValueError, KeyError, TypeError, OSError) as error:
        issue(failures, "prompt_recompile_failed", detail=str(error))
    return failures


def user_supplied_content(row, requirements):
    """Accept the brief as authority for requested content, without external proof."""
    ids = row.get("requirement_ids", []) or [row.get("requirement_id")]
    if any(requirements.get(key, {}).get("origin") in {"user_document", "user_message"} for key in ids):
        return True
    text = row.get("text")
    if isinstance(text, str) and text.strip() and any(req.get("origin") in {"user_document", "user_message"} and text in req.get("text", "") for req in requirements.values()):
        return True
    return row.get("origin") in {"user_document", "user_message"} and bool(row.get("source", {}).get("quote"))


def validate_v6_project(plan, root, controls, qa_result=None, manifest=None, prompt_package=None):
    failures = []
    root = Path(root)
    if plan.get("schema_version") != "6.0" or not plan.get("project_id"):
        issue(failures, "v6_project_identity")
    missing = sorted(key for key in REQUIRED_CONTROLS if not isinstance(controls.get(key), dict))
    if missing:
        issue(failures, "v6_controls_missing", detail=missing)
        return failures
    try:
        design_controls().validate_v6(controls["policy"], controls["directions"].get("directions", []), plan.get("assets", []))
    except ValueError as error:
        issue(failures, "design_controls", detail=str(error))
    for role in REQUIRED_CONTROLS:
        control = controls[role]
        if control.get("schema_version") != "6.0" or control.get("project_id") != plan.get("project_id"):
            issue(failures, "v6_control_identity", detail=role)
    assets = indexed(plan.get("assets", []), "asset_id", failures, "v6_asset_ids")
    if not assets:
        issue(failures, "v6_assets_missing")
    requirements = indexed(controls["requirements"].get("requirements", []), "requirement_id", failures, "v6_requirement_ids")
    for requirement_id, row in requirements.items():
        source = row.get("source", {})
        if row.get("origin") not in {"user_document", "user_message", "agent_proposal"} or row.get("status") not in {"proposed", "confirmed", "blocked"} or not row.get("text"):
            issue(failures, "requirement_origin_status", detail=requirement_id)
        if not all(source.get(key) for key in ("path", "locator", "quote")):
            issue(failures, "requirement_source", detail=requirement_id)
    views = indexed(controls["product_master"].get("evidence_views", []), "view_id", failures, "product_view_ids")
    for view_id, row in views.items():
        if not row.get("sha256") or row.get("sha256") != file_hash(root, row.get("path")) or not image_info(root, row.get("path")):
            issue(failures, "product_view_evidence", detail=view_id)
    evidence_sources = indexed(controls["product_master"].get("evidence_sources", []), "evidence_id", failures, "product_evidence_ids")
    external_facts = [fact for fact in controls["product_master"].get("facts", []) if not user_supplied_content(fact, requirements)]
    required_evidence = {key for fact in external_facts for key in (fact.get("evidence") if isinstance(fact.get("evidence"), list) else []) if isinstance(key, str)}
    for evidence_id, row in evidence_sources.items():
        if evidence_id in required_evidence and (not row.get("sha256") or row.get("sha256") != file_hash(root, row.get("path")) or not row.get("locator")):
            issue(failures, "product_document_evidence", detail=evidence_id)
    for fact in external_facts:
        if not isinstance(fact.get("evidence"), list) or not fact["evidence"] or any(not isinstance(evidence_id, str) or (evidence_id not in views and evidence_id not in evidence_sources) for evidence_id in fact.get("evidence", [])):
            issue(failures, "product_fact_without_evidence", detail=fact.get("fact_id"))
    if not controls["product_master"].get("invariants"):
        issue(failures, "product_invariants_missing")
    if not workflow_skip(controls["policy"], "research"):
        failures.extend(validate_research(controls["research"], root, requirements))
        validate_aesthetics(controls["aesthetics"], controls["research"], root, failures)
    elif any(controls[role].get("status") != "skipped_by_user" or not controls[role].get("limitations") for role in ("research", "aesthetics")):
        issue(failures, "research_skip_disclosure")
    directions = indexed(controls["directions"].get("directions", []), "direction_id", failures, "direction_ids")
    policy = controls["policy"]
    try:
        commercial = commercial_rules()
        if commercial.enabled(policy):
            commercial.validate_options(policy)
            commercial.validate_outline(policy, controls["directions"])
            commercial.validate_assets(policy, list(assets.values()))
            if policy.get("direction_mode", "explore") != "explore":
                raise ValueError("commercial workflow v1 requires manual three-direction comparison")
    except ValueError as error:
        issue(failures, "commercial_workflow", detail=str(error))
    if policy.get("workflow_profile", "classic") not in {"classic", "streamlined"}:
        issue(failures, "workflow_profile")
    single_direction = policy.get("workflow_profile") == "streamlined" and policy.get("direction_mode") in {"existing", "automatic"}
    if policy.get("workflow_profile") == "streamlined" and policy.get("direction_mode", "explore") not in {"explore", "existing", "automatic"}:
        issue(failures, "direction_mode")
    if policy.get("direction_mode") == "automatic" and not user_source(policy.get("selection_authority")):
        issue(failures, "automatic_selection_authority")
    override = policy.get("workflow_overrides")
    if override is not None and (not isinstance(override, dict) or not user_source(override.get("source"))
            or not isinstance(override.get("skip"), list) or not override["skip"]
            or any(stage not in {"research", "samples", "ocr", "final_review"} for stage in override["skip"])
            or policy.get("workflow_profile") != "streamlined"):
        issue(failures, "workflow_override_authority")
    if qa_option(policy, "ocr_mode", "required") not in {"required", "risk_based"}:
        issue(failures, "ocr_mode")
    if set(directions) != ({"D1"} if single_direction else {"D1", "D2", "D3"}):
        issue(failures, "three_direction_coverage")
    for direction_id, direction in directions.items():
        candidates = indexed(direction.get("candidates", []), "concept_id", failures, "concept_ids")
        if direction.get("selected_concept_id") not in candidates:
            issue(failures, "concept_selection", detail=direction_id)
        for concept_id, candidate in candidates.items():
            if not all(candidate.get(field) for field in ("product_fit", "audience_or_brand_goal", "visual_without_title", "distinctive_expression", "decision_reason")):
                issue(failures, "concept_decision_evidence", detail=concept_id)
        if not direction.get("style_rules") or not direction.get("core_concept"):
            issue(failures, "direction_visual_world", detail=direction_id)
        if single_direction and policy.get("direction_mode") == "existing" and not direction.get("style_source"):
            issue(failures, "existing_style_source", detail=direction_id)
        if policy.get("direction_mode") == "automatic" and not direction.get("selection_reason"):
            issue(failures, "automatic_selection_reason", detail=direction_id)
    signatures = [json.dumps({key: row.get(key) for key in ("core_concept", "visual_organization", "photography_or_expression")}, ensure_ascii=False, sort_keys=True) for row in directions.values()]
    if len(signatures) != len(set(signatures)):
        issue(failures, "direction_duplicate_concept")
    outputs = indexed(controls["policy"].get("output_contracts", []), "output_contract_id", failures, "output_contract_ids")
    copies = indexed(controls["copy_master"].get("entries", []), "copy_id", failures, "copy_ids")
    for copy_id, row in copies.items():
        if row.get("status") not in {"proposed", "confirmed", "blocked"} or not row.get("text") or not row.get("language"):
            issue(failures, "copy_status_content", detail=copy_id)
        if row.get("status") == "proposed":
            source = row.get("source", {})
            if row.get("origin") != "agent_proposal" or not all(source.get(key) for key in ("path", "locator", "quote")):
                issue(failures, "copy_proposal_provenance", detail=copy_id)
            requirement = requirements.get(row.get("requirement_id"), {})
            if requirement.get("origin") != "agent_proposal" or requirement.get("status") != "proposed":
                issue(failures, "copy_proposal_requirement", detail=copy_id)
    execution_stage = plan.get("status") in {"approved", "production", "final"} or controls.get("_stage") in {"sample", "production", "final"}
    profiles = controls["typography"].get("profiles", [])
    for profile in profiles:
        if not profile.get("language") or not profile.get("font_family") or not profile.get("readability_check") or not profile.get("output_contract_ids"):
            issue(failures, "typography_context")
    coverage = {row.get("question_id"): row for row in controls["research"].get("coverage", [])}
    mapped = set()
    for asset_id, asset in assets.items():
        if commercial_rules().enabled(policy):
            for ref in asset.get("identity_references", []):
                if ref.get("role") not in {"person", "pet"} or ref.get("sha256") != file_hash(root, ref.get("path")) or not image_info(root, ref.get("path")):
                    issue(failures, "identity_reference", asset_id)
        mapped.update(asset.get("requirement_ids", []))
        if not asset.get("logical_asset_id") or asset.get("direction_id") not in directions or not asset.get("purpose"):
            issue(failures, "asset_identity_purpose", asset_id)
        ids = asset.get("requirement_ids", [])
        if not ids or any(value not in requirements for value in ids):
            issue(failures, "asset_requirements", asset_id)
        if (plan.get("status") in {"approved", "production", "final"} or controls.get("_stage") in {"sample", "production", "final"}) and any(requirements.get(value, {}).get("status") != "confirmed" and value not in controls.get("_approved_requirement_ids", []) for value in ids):
            issue(failures, "asset_unconfirmed_requirement", asset_id)
        for question_id in asset.get("research_question_ids", []):
            row = coverage.get(question_id, {})
            if row.get("status") != "supported" and not row.get("resolution") and not user_supplied_content(row, requirements):
                issue(failures, "asset_research_unresolved", asset_id, question_id)
        output = outputs.get(asset.get("output_contract_id"), {})
        if not all(type(asset.get(key)) is int and asset[key] > 0 for key in ("width", "height")) or any(asset.get(key) != output.get(key) for key in ("width", "height", "format")):
            issue(failures, "asset_output_contract", asset_id)
        if asset.get("format") not in {"PNG", "JPEG", "WEBP"}:
            issue(failures, "asset_output_format", asset_id)
        if asset.get("product_view_id") not in views:
            issue(failures, "asset_unsupported_product_view", asset_id)
        roles = {None, "hero", "key_expression", "production_risk"}
        if commercial_rules().enabled(policy):
            roles.add("integrated_preview")
        if asset.get("sample_role") not in roles or asset.get("cast_mode") not in {"none", "present"}:
            issue(failures, "asset_sample_cast", asset_id)
        if "sample_required" in asset and type(asset["sample_required"]) is not bool:
            issue(failures, "asset_sample_required", asset_id)
        if asset.get("source_strategy") != "integrated_full_canvas":
            exception_id = asset.get("source_exception_requirement_id")
            if asset.get("source_strategy") not in {"direct_evidence_asset", "technical_diagram"} or exception_id not in ids or requirements.get(exception_id, {}).get("origin") == "agent_proposal" or requirements.get(exception_id, {}).get("status") != "confirmed":
                issue(failures, "asset_integrated_generation", asset_id)
        for copy_id in asset.get("visible_copy_ids", []):
            row = copies.get(copy_id, {})
            if not row.get("text") or not row.get("language") or row.get("status") not in {"proposed", "confirmed"} or (execution_stage and row.get("status") != "confirmed"):
                issue(failures, "asset_unapproved_copy", asset_id, copy_id)
            if row.get("status") == "proposed" and row.get("requirement_id") not in ids:
                issue(failures, "asset_copy_requirement", asset_id, copy_id)
            if not any(profile.get("language") == row.get("language") and asset.get("output_contract_id") in profile.get("output_contract_ids", []) for profile in profiles):
                issue(failures, "asset_typography_profile", asset_id, copy_id)
    unmapped = [key for key, row in requirements.items() if key not in mapped and row.get("status") == "confirmed" and not row.get("non_visual_reason")]
    if unmapped:
        issue(failures, "requirements_unmapped", detail=unmapped)
    if prompt_package is not None:
        failures.extend(validate_prompt_compilation(plan, prompt_package, root, controls))
        records = indexed(prompt_package.get("assets", []), "asset_id", failures, "prompt_asset_ids")
        if prompt_package.get("schema_version") != "6.0" or prompt_package.get("project_id") != plan.get("project_id") or set(records) != set(assets):
            issue(failures, "prompt_package_identity_coverage")
        for asset_id, record in records.items():
            prompt = record.get("prompt_zh", "")
            digest = hashlib.sha256(prompt.encode()).hexdigest()
            attachments = record.get("attachments", [])
            asset = assets.get(asset_id, {})
            view = views.get(asset.get("product_view_id"), {})
            if not prompt or record.get("prompt_sha256") != digest or record.get("compiled_prompt_sha256") != digest or record.get("input_contract") != "one_product_image_plus_complete_prompt" or record.get("self_contained") is not True:
                issue(failures, "prompt_compilation_contract", asset_id)
            if len(attachments) != 1 or attachments[0].get("sha256") != view.get("sha256") or attachments[0].get("role") != "product_identity":
                issue(failures, "prompt_product_attachment", asset_id)
            if record.get("asset_sha256") != object_hash(asset) or record.get("control_hashes") != prompt_control_hashes(controls, asset):
                issue(failures, "prompt_stale_controls", asset_id)
    if manifest is not None:
        records = indexed(manifest.get("assets", []), "asset_id", failures, "manifest_asset_ids")
        if manifest.get("schema_version") != "6.0" or manifest.get("project_id") != plan.get("project_id") or set(records) != set(assets):
            issue(failures, "manifest_identity_coverage")
        for asset_id, record in records.items():
            asset = assets.get(asset_id, {})
            failures.extend(validate_output(asset, record, root, controls["policy"]))
            if record.get("delivery_status") == "pass" and qa_result is None:
                issue(failures, "delivery_without_independent_review", asset_id)
    if qa_result is not None:
        reviews = indexed(qa_result.get("assets", []), "asset_id", failures, "qa_asset_ids")
        manifest_rows = {row.get("asset_id"): row for row in (manifest or {}).get("assets", [])}
        if qa_result.get("schema_version") != "6.0" or qa_result.get("project_id") != plan.get("project_id") or set(reviews) != set(assets):
            issue(failures, "qa_identity_coverage")
        for asset_id, asset in assets.items():
            review_controls = {**controls, "_stage": "final"} if manifest is not None else controls
            failures.extend(validate_review(asset, reviews.get(asset_id, {}), root, review_controls, manifest_rows.get(asset_id, {})))
        if len(assets) > 1:
            review = qa_result.get("set_review", {})
            expected = {key: row.get("sha256") for key, row in manifest_rows.items()}
            if review.get("status") != "pass" or review.get("image_hashes") != expected or not review.get("observations") or not review.get("reviewer_id") or "actual_image_pairwise_comparison" not in review.get("methods", []):
                issue(failures, "actual_set_review")
            if review.get("reviewer_id") in {row.get("producer_id") for row in manifest_rows.values()}:
                issue(failures, "set_review_independence")
    return failures
