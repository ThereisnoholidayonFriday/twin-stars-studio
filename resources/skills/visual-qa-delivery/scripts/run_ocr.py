#!/usr/bin/env python3
"""Run installed Tesseract over explicit text regions and the full image.

CLI/TSV syntax: https://tesseract-ocr.github.io/tessdoc/Command-Line-Usage.html
No downloads, source edits, or substitutions using the expected copy are made.
"""
from __future__ import annotations

import argparse
from collections import Counter
import csv
from datetime import datetime, timezone
import hashlib
from io import StringIO
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

from PIL import Image


def tsv_words(raw):
    reader = csv.DictReader(StringIO(raw), delimiter="\t", quoting=csv.QUOTE_NONE)
    required = {"level", "page_num", "block_num", "par_num", "line_num", "left", "top", "width", "height", "conf", "text"}
    if not required.issubset(set(reader.fieldnames or [])):
        raise ValueError("Tesseract returned no valid TSV header")
    words = []
    for row in reader:
        if row["level"] != "5" or not row["text"].strip():
            continue
        left, top, width, height = [int(row[key]) for key in ("left", "top", "width", "height")]
        words.append({"text": row["text"], "confidence": max(0, min(1, float(row["conf"]) / 100)), "bbox": [left, top, left + width, top + height], "line": [row[key] for key in ("page_num", "block_num", "par_num", "line_num")]})
    return words


def text_from_words(words, separator=" "):
    lines = {}
    for word in words:
        lines.setdefault(tuple(word["line"]), []).append(word["text"])
    return "\n".join(separator.join(line) for line in lines.values())


def language_parts(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_/]+(?:\+[A-Za-z0-9_/]+)*", value):
        raise ValueError("ocr_language must explicitly name installed Tesseract languages")
    return value.split("+")


def run_ocr(image_path, manifest, copy_master, engine_path=None, runner=None, *, node=None, js_module=None, tessdata=None):
    """runner is injectable for CLI-contract tests; production uses subprocess.run."""
    image_path = Path(image_path).resolve()
    digest = hashlib.sha256(image_path.read_bytes()).hexdigest()
    report = {"status": "needs_review", "image_sha256": digest, "engine": "tesseract_cli", "engine_path": None, "languages": [], "regions": [], "full_image_scan": {"status": "needs_review", "extra_text": []}, "commands": [], "checked_at": datetime.now(timezone.utc).isoformat()}
    copies = {row["copy_id"]: row for row in copy_master.get("entries", [])}
    visible = manifest.get("visible_copy_ids")
    regions = manifest.get("regions")
    threshold = manifest.get("confidence_threshold", 0.9)
    if not isinstance(visible, list) or len(visible) != len(set(visible)) or not isinstance(regions, list) or not isinstance(threshold, (int, float)) or not 0 <= threshold <= 1:
        raise ValueError("regions manifest requires visible_copy_ids, regions, and a confidence threshold from 0 to 1")
    if any(copy_id not in copies or copies[copy_id].get("status") != "confirmed" for copy_id in visible):
        raise ValueError("OCR requires confirmed copy entries for every visible_copy_id")
    expected_counts = {copy_id: copies[copy_id].get("occurrences", 1) for copy_id in visible}
    if any(type(value) is not int or value < 1 for value in expected_counts.values()) or Counter(row.get("copy_id") for row in regions) != expected_counts:
        raise ValueError("region count must match every approved copy occurrence")
    requested_languages = []
    with Image.open(image_path) as source:
        for row in regions:
            box = row.get("bbox", [])
            if len(box) != 4 or any(type(value) is not int for value in box) or not (0 <= box[0] < box[2] <= source.width and 0 <= box[1] < box[3] <= source.height):
                raise ValueError("region bbox must be integer pixel coordinates within the source image")
            if row.get("language") != copies[row["copy_id"]].get("language") or not row.get("language"):
                raise ValueError("each region language must match its approved copy language")
            requested_languages.extend(language_parts(row.get("ocr_language")))
    if len({tuple(row["bbox"]) for row in regions}) != len(regions):
        raise ValueError("duplicate crop regions cannot prove multiple copy occurrences")
    full = manifest.get("full_image", {})
    full_language = full.get("ocr_language") or "+".join(dict.fromkeys(requested_languages))
    requested_languages.extend(language_parts(full_language))
    report["languages"] = sorted({row["language"] for row in regions})
    if js_module:
        if engine_path or not tessdata:
            raise ValueError("the offline JS adapter requires --tessdata and cannot be combined with --engine-path")
        engine = str(node) if node else shutil.which("node")
        command_prefix = [engine, str(Path(__file__).with_name("tesseract_js_adapter.cjs")), "--js-module", str(Path(js_module).resolve()), "--tessdata", str(Path(tessdata).resolve()), "--no-download"]
        report["engine"] = "tesseract_js_offline"
        report.update(js_module=str(js_module), tessdata=str(tessdata), no_download=True)
    else:
        if node or tessdata:
            raise ValueError("--node and --tessdata require --js-module")
        engine = str(engine_path) if engine_path else shutil.which("tesseract")
        command_prefix = [engine]
    report["engine_path"] = engine
    if not engine:
        report.update(status="unavailable", error="Requested local OCR executable is not installed or discoverable; no dependency was downloaded")
        return report
    runner = runner or subprocess.run

    def execute(arguments):
        command = [*command_prefix, *arguments]
        result = runner(command, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60, check=False)
        report["commands"].append({"argv": command, "returncode": result.returncode, "stderr": result.stderr})
        if result.returncode:
            raise RuntimeError(result.stderr.strip() or "Tesseract command failed")
        return result.stdout

    def recognize(path, options):
        psm = options.get("psm", 6)
        if type(psm) is not int or psm not in {3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13}:
            raise ValueError("psm must be an OCR-enabled Tesseract segmentation mode")
        raw = execute([str(path), "stdout", "-l", options["ocr_language"], "--psm", str(psm), "tsv"])
        words = tsv_words(raw)
        return {"raw_tsv": raw, "raw_text": text_from_words(words), "observed_text": text_from_words(words, options.get("word_separator", " ")), "confidence": min((word["confidence"] for word in words), default=0), "words": words}

    try:
        available = {line.strip() for line in execute(["--list-langs"]).splitlines()}
        missing = sorted(set(requested_languages) - available)
        if missing:
            raise RuntimeError("Missing installed Tesseract language data: " + ", ".join(missing))
        with TemporaryDirectory(prefix="twin-stars-ocr-") as directory, Image.open(image_path) as source:
            for index, region in enumerate(regions):
                crop_path = Path(directory) / f"region-{index}.png"
                source.crop(tuple(region["bbox"])).save(crop_path)
                report["regions"].append({**region, **recognize(crop_path, region)})
            full_result = recognize(image_path, {**full, "ocr_language": full_language, "psm": full.get("psm", 11)})
        extras, disagreements = [], []
        assigned = [[] for _ in regions]
        for word in full_result["words"]:
            box = word["bbox"]
            center_x, center_y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
            owners = [index for index, region in enumerate(regions) if region["bbox"][0] <= center_x < region["bbox"][2] and region["bbox"][1] <= center_y < region["bbox"][3]]
            if len(owners) == 1:
                assigned[owners[0]].append(word)
            else:
                extras.append({**word, "reason": "outside approved regions" if not owners else "ambiguous overlapping regions"})
        for index, region in enumerate(regions):
            observed = text_from_words(assigned[index], region.get("word_separator", " "))
            if observed != copies[region["copy_id"]]["text"]:
                disagreements.append({"copy_id": region["copy_id"], "bbox": region["bbox"], "observed_text": observed})
        full_uncertain = bool(extras or disagreements or any(word["confidence"] < threshold for word in full_result["words"]))
        report["full_image_scan"] = {**full_result, "status": "needs_review" if full_uncertain else "pass", "ocr_language": full_language, "extra_text": extras, "region_disagreements": disagreements}
        exact_regions = all(row["observed_text"] == copies[row["copy_id"]]["text"] and row["confidence"] >= threshold for row in report["regions"])
        report["status"] = "pass" if exact_regions and not full_uncertain else "needs_review"
    except (OSError, subprocess.TimeoutExpired, RuntimeError, ValueError) as error:
        report.update(status="unavailable", error=str(error))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("image", "regions", "copy-master", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--engine-path", type=Path)
    parser.add_argument("--node", type=Path)
    parser.add_argument("--js-module", type=Path)
    parser.add_argument("--tessdata", type=Path)
    args = parser.parse_args()
    if args.output.resolve() in {args.image.resolve(), args.regions.resolve(), args.copy_master.resolve()}:
        parser.error("output must not overwrite an input")
    try:
        report = run_ocr(args.image, json.loads(args.regions.read_text(encoding="utf-8")), json.loads(args.copy_master.read_text(encoding="utf-8")), args.engine_path, node=args.node, js_module=args.js_module, tessdata=args.tessdata)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": report["status"], "output": str(args.output), "error": report.get("error")}, ensure_ascii=False))
    return 0 if report["status"] == "pass" else 2 if report["status"] == "unavailable" else 1


if __name__ == "__main__":
    raise SystemExit(main())
