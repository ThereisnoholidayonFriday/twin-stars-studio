#!/usr/bin/env python3
"""Validate and normalize a Twin Stars exact-pixel layout manifest."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def fail(message: str) -> None:
    raise ValueError(message)


def rect(obj: dict, label: str) -> tuple[int, int, int, int]:
    values = []
    for key in ("x", "y", "width", "height"):
        value = obj.get(key)
        if not isinstance(value, int):
            fail(f"{label}.{key} must be an integer")
        values.append(value)
    x, y, width, height = values
    if x < 0 or y < 0 or width <= 0 or height <= 0:
        fail(f"{label} must have non-negative origin and positive size")
    return x, y, width, height


def validate(data: dict) -> dict:
    canvas = data.get("canvas") or {}
    width = canvas.get("width")
    height = canvas.get("height")
    if not isinstance(width, int) or not isinstance(height, int) or width <= 0 or height <= 0:
        fail("canvas width and height must be positive integers")
    if str(canvas.get("format", "PNG")).upper() not in {"PNG", "JPEG", "JPG", "WEBP"}:
        fail("unsupported canvas format")

    safe = data.get("safe_area") or {"x": 0, "y": 0, "width": width, "height": height}
    sx, sy, sw, sh = rect(safe, "safe_area")
    if sx + sw > width or sy + sh > height:
        fail("safe_area exceeds canvas")
    data["safe_area"] = safe

    layers = data.get("layers")
    if not isinstance(layers, list) or not layers:
        fail("layers must be a non-empty array")
    seen: set[str] = set()
    for index, layer in enumerate(layers):
        label = f"layers[{index}]"
        layer_id = layer.get("id")
        if not isinstance(layer_id, str) or not layer_id or layer_id in seen:
            fail(f"{label}.id must be unique and non-empty")
        seen.add(layer_id)
        if layer.get("type") not in {"image", "text", "shape"}:
            fail(f"{label}.type is unsupported")
        x, y, lw, lh = rect(layer, label)
        if x + lw > width or y + lh > height:
            fail(f"{label} exceeds canvas")
        if not isinstance(layer.get("z", index), int):
            fail(f"{label}.z must be an integer")
        layer.setdefault("z", index)
        if layer["type"] == "image" and not layer.get("src"):
            fail(f"{label}.src is required")
        if layer["type"] == "text":
            if not isinstance(layer.get("text"), str) or not layer["text"]:
                fail(f"{label}.text is required")
            if not layer.get("font_file"):
                fail(f"{label}.font_file is required")
    data["layers"] = sorted(layers, key=lambda item: item["z"])
    return data


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    parser.add_argument("-o", "--output", type=Path)
    args = parser.parse_args()
    data = validate(json.loads(args.manifest.read_text(encoding="utf-8")))
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(payload, encoding="utf-8")
    else:
        print(payload, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
