"""Verify real Photoshop source jobs; file checks are separate from visual inspection."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

from commercial_rules import require
from source_binding import current_binding

VISUAL_CHECKS = ("composite_matches_approved", "edges", "occlusion", "font_layout", "no_double_text", "background_complete")


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def verify_job(project, asset_id, job_path, inspection):
    from PIL import Image
    from source_binding import require_settled_source_calls
    require_settled_source_calls(project, asset_id)
    current = current_binding(project, asset_id)
    root = Path(job_path).resolve()
    job = json.loads((root / "job.json").read_text(encoding="utf-8"))
    require(job.get("binding") == current and job.get("asset_id") == asset_id, "source job belongs to a stale image, authorization or scope")
    require(digest(root / "assemble.jsx") == job.get("script_sha256"), "source job script changed")
    for layer in job["layers"]:
        if layer["type"] == "image":
            require(digest(layer["path"]) == layer["sha256"], "prepared layer changed after compilation")
    proof = json.loads((root / "verification.json").read_text(encoding="utf-8"))
    require(proof.get("status") == "pass" and proof.get("job_id") == job["job_id"]
            and proof.get("binding") == current, "missing matching real Photoshop verification")
    require(not (root / "verification-failed.txt").exists(), "Photoshop job contains a failure report")
    require(job["formats"] == current["formats"], "source formats differ from user choice")
    roles = {layer["role"] for layer in job["layers"]}
    require(set(current["required_layer_roles"]) <= roles, "missing required layer groups")
    text = any(layer["type"] == "text" for layer in job["layers"])
    files = []
    for fmt in job["formats"]:
        result = proof.get("formats", {}).get(fmt, {})
        require(result.get("reopened") is True and result.get("original_intact") is True
                and result.get("product_move") is True, "native file lacks real reopen/move verification")
        require(result.get("text_edit") == (True if text else "not_applicable"), "editable copy not verified")
        require(result.get("person_hide") == (True if "person" in roles else "not_applicable"), "model hiding not verified")
        path = root / f"{asset_id}.{fmt}"
        header = path.read_bytes()[:6]
        require(header == b"8BPS" + (b"\x00\x01" if fmt == "psd" else b"\x00\x02"), "native file header/format incorrect")
        files.append({"format": fmt, "path": str(path), "sha256": digest(path)})
        preview = root / f"{asset_id}-{fmt}-edit-test.png"
        with Image.open(preview) as image:
            require([image.width, image.height] == current["size"], "edit-test preview size mismatch")
    composite = root / f"{asset_id}-composite.png"
    with Image.open(composite) as image:
        require([image.width, image.height] == current["size"], "source composite size mismatch")
    require(inspection.get("job_id") == job["job_id"] and inspection.get("image_sha256") == current["image"]["sha256"]
            and inspection.get("composite_sha256") == digest(composite), "visual inspection must bind original and rebuilt composite")
    require(inspection.get("reviewer_id") and inspection.get("reviewed_at") and inspection.get("observations"), "record actual source visual inspection")
    for check in VISUAL_CHECKS:
        require(inspection.get("checks", {}).get(check) == "pass", f"source visual inspection fails or omits {check}")
    return {"status": "pass", "asset_id": asset_id, "binding": current, "job_id": job["job_id"],
            "job_path": str(root), "files": files, "inspection": inspection,
            "verification_sha256": digest(root / "verification.json"), "composite_sha256": digest(composite)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True)
    parser.add_argument("--asset", required=True)
    parser.add_argument("--job", required=True)
    parser.add_argument("--inspection", required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        result = verify_job(args.project, args.asset, args.job, json.loads(args.inspection.read_text(encoding="utf-8")))
    except (ValueError, OSError, KeyError, TypeError, ImportError) as error:
        print(json.dumps({"status": "fail", "error": str(error)}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
