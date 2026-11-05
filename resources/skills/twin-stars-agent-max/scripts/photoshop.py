"""Compile a validated layer manifest to a Photoshop JSX job; does not generate images."""
import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import re
import sys
import uuid

ROLES = {"background", "product", "person", "pet", "headline", "subtitle", "icon", "decoration", "effect", "logo"}


def compile_job(manifest_path, output, project=None):
    from PIL import Image
    source = Path(manifest_path).resolve()
    job = json.loads(source.read_text(encoding="utf-8-sig"))
    if job.get("schema") != "twin-stars-layers-v1":
        raise ValueError("Expected twin-stars-layers-v1")
    if project is not None:
        from source_binding import current_binding
        binding = current_binding(project, job["asset_id"])
        if job.get("execution_mode", "production") != "production":
            raise ValueError("Cannot mix synthetic and production layer jobs")
        if job["size"] != binding["size"] or sorted(job["expected_copy"]) != sorted(binding["copy"]) or job["formats"] != binding["formats"]:
            raise ValueError("Layer manifest must match current approved dimensions and exact copy")
        job.update({"binding": binding, "execution_mode": "production"})
        job["required_roles"] = sorted(set(job.get("required_roles", [])) | set(binding["required_layer_roles"]))
    elif job.get("execution_mode") != "synthetic_test":
        raise ValueError("Production Photoshop jobs require --project and a current approved image")
    else:
        job.pop("binding", None)  # Unbound fixture jobs cannot impersonate a production binding.
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", job.get("asset_id", "")):
        raise ValueError("Invalid asset_id")
    if len(job.get("size", [])) != 2 or not all(type(n) is int and n > 0 for n in job["size"]):
        raise ValueError("size must be positive integer width/height")
    if job.get("formats") not in (["psd"], ["psb"], ["psd", "psb"], ["psb", "psd"]):
        raise ValueError("formats must be [psd], [psb] or [psd, psb]")
    if not job.get("layers") or job.get("raster_text_removed") is not True or not job.get("preparation_evidence"):
        raise ValueError("Prepared layers and evidence of pixel-text removal/absence required")
    ids, roles, actual_copy, previous_role = set(), set(), [], None
    for layer in job["layers"]:
        key = layer.get("id", "")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", key) or key in ids:
            raise ValueError("Unique stable layer IDs required")
        ids.add(key)
        if layer.get("role") not in ROLES:
            raise ValueError("Unknown semantic layer role")
        if layer["role"] in roles and layer["role"] != previous_role:
            raise ValueError("Keep layers with the same role contiguous to preserve group stacking")
        roles.add(layer["role"])
        previous_role = layer["role"]
        for k in ("x", "y"):
            if type(layer.get(k)) not in (int, float) or not math.isfinite(layer[k]):
                raise ValueError("Layer x/y coordinates required")
        if layer.get("type") == "image":
            p = Path(layer["path"])
            p = p.resolve() if p.is_absolute() else (source.parent / p).resolve()
            with Image.open(p) as im:
                im.verify()
            layer["path"] = p.as_posix()
            layer["sha256"] = hashlib.sha256(p.read_bytes()).hexdigest()
            if layer["role"] in ("headline", "subtitle"):
                raise ValueError("Copy must be native text, not a raster layer")
        elif layer.get("type") == "text":
            if layer["role"] in ("background", "product", "person", "pet"):
                raise ValueError("Physical subject/background roles require actual image layers")
            if not isinstance(layer.get("text"), str) or not layer["text"] or not layer.get("font"):
                raise ValueError("Exact text and PostScript font name required")
            if type(layer.get("font_size")) not in (int, float) or not math.isfinite(layer["font_size"]) or layer["font_size"] <= 0:
                raise ValueError("Positive text size required")
            if not re.fullmatch(r"[0-9A-Fa-f]{6}", layer.get("color", "")):
                raise ValueError("Text color must be six hex digits")
            actual_copy.append(layer["text"])
        else:
            raise ValueError("Layer type must be image or text")
    if sorted(actual_copy) != sorted(job.get("expected_copy", [])):
        raise ValueError("Text layers must exactly cover expected_copy, including duplicates")
    if not {"background", "product"}.issubset(roles):
        raise ValueError("Independent background and product layers required")
    if not set(job.get("required_roles", [])).issubset(roles):
        raise ValueError("Missing a required layer role")
    output = Path(output).resolve()
    if output.exists():
        raise ValueError("Use a fresh output directory to preserve prior files")
    output.mkdir(parents=True)
    job["output"] = output.as_posix()
    job["job_id"] = uuid.uuid4().hex
    # Serialize as JSON data, never concatenate document-provided strings into executable syntax.
    payload = json.dumps(job, ensure_ascii=True)
    body = Path(__file__).with_name("photoshop_bridge.jsx").read_text(encoding="utf-8")
    script = output / "assemble.jsx"
    script.write_text("#target photoshop\nvar TWIN_STARS_JOB = " + payload + ";\n" + body, encoding="utf-8")
    job["script_sha256"] = hashlib.sha256(script.read_bytes()).hexdigest()
    (output / "job.json").write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8")
    return script


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifest")
    p.add_argument("--output", required=True)
    p.add_argument("--project", help="V6 project directory or Pro project.md with current independent QA and user acceptance")
    a = p.parse_args()
    try:
        print(compile_job(a.manifest, a.output, a.project))
    except (ValueError, OSError, KeyError, ImportError) as e:
        p.exit(2, f"photoshop compile failed: {e}\n")
