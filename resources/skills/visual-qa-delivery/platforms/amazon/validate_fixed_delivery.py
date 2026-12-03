"""Validate planned and rendered Amazon delivery sizes and formats without Pillow."""

from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import json
import struct

from validate_amazon_content import assets_of, expected_size, load_json


def image_info(path):
    data = Path(path).read_bytes()
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24:
        return "PNG", struct.unpack(">II", data[16:24])
    if data.startswith(b"\xff\xd8"):
        index = 2
        while index + 9 < len(data):
            if data[index] != 0xFF:
                index += 1
                continue
            marker = data[index + 1]
            index += 2
            if marker in {0xD8, 0xD9}:
                continue
            if index + 2 > len(data):
                break
            length = struct.unpack(">H", data[index:index + 2])[0]
            if marker in set(range(0xC0, 0xC4)) | set(range(0xC5, 0xC8)) | set(range(0xC9, 0xCC)) | set(range(0xCD, 0xD0)):
                height, width = struct.unpack(">HH", data[index + 3:index + 7])
                return "JPG", (width, height)
            index += length
    raise ValueError("unsupported or unreadable image")


def concept_results(plan, root):
    concept = plan.get("concept_presentation")
    if not isinstance(concept, dict):
        return []
    results = []
    for name, expected_text in (("selling_point_overview", None), ("a_plus_preview", "1500x6000")):
        item = concept.get(name)
        if not isinstance(item, dict) or item.get("status") != "ready":
            continue
        expected_text = expected_text or item.get("canvas_size")
        errors = []
        output = item.get("output_path")
        digest = None
        if not output:
            errors.append("missing_output_path")
        else:
            path = Path(output)
            path = path if path.is_absolute() else root / path
            if not path.exists():
                errors.append("missing_output")
            else:
                try:
                    actual_format, actual_size = image_info(path)
                    expected = tuple(int(value) for value in expected_text.split("x"))
                    if actual_format != "PNG":
                        errors.append(f"format:{actual_format}")
                    if actual_size != expected:
                        errors.append(f"pixel_size:{actual_size[0]}x{actual_size[1]}")
                    digest = sha256(path.read_bytes()).hexdigest()
                except Exception as exc:
                    errors.append(f"unreadable:{exc}")
        results.append({
            "asset_id": f"concept:{name}", "status": "pass" if not errors else "fail",
            "errors": errors, "sha256": digest, "presentation_only": True
        })
    return results


def main():
    parser = ArgumentParser()
    parser.add_argument("--plan", required=True)
    parser.add_argument("--root", required=True)
    parser.add_argument("--report")
    args = parser.parse_args()

    script_root = Path(__file__).resolve().parent
    policy = load_json(script_root / "listing-content-policy.json")
    plan = load_json(args.plan)
    root = Path(args.root)
    results = []
    for asset in assets_of(plan):
        asset_id = asset.get("asset_id", asset.get("id", "unknown"))
        errors = []
        expected_text = expected_size(asset.get("asset_type"), policy)
        if not expected_text:
            errors.append("unsupported_asset_type")
            expected = None
        else:
            expected = tuple(int(value) for value in expected_text.split("x"))
            if asset.get("final_size") != expected_text:
                errors.append("plan_final_size")
        output = asset.get("output_path")
        path = None
        digest = None
        if not output:
            errors.append("missing_output_path")
        else:
            path = Path(output)
            path = path if path.is_absolute() else root / path
            if not path.exists():
                errors.append("missing_output")
            else:
                try:
                    actual_format, actual_size = image_info(path)
                    expected_format = str(asset.get("final_format", policy["default_format"])).upper()
                    expected_format = "JPG" if expected_format in {"JPG", "JPEG"} else expected_format
                    if actual_format != expected_format:
                        errors.append(f"format:{actual_format}")
                    if expected and actual_size != expected:
                        errors.append(f"pixel_size:{actual_size[0]}x{actual_size[1]}")
                    digest = sha256(path.read_bytes()).hexdigest()
                except Exception as exc:
                    errors.append(f"unreadable:{exc}")
        results.append({"asset_id": asset_id, "status": "pass" if not errors else "fail", "errors": errors, "sha256": digest})

    results.extend(concept_results(plan, root))

    report = {"status": "pass" if all(item["status"] == "pass" for item in results) else "fail", "results": results}
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))
    raise SystemExit(0 if report["status"] == "pass" else 1)


if __name__ == "__main__":
    main()
