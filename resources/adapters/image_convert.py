"""Studio adapter v1: deterministic format conversion replayable by the V6 checker."""
import sys
from pathlib import Path
from PIL import Image

root, source, target, fmt, *size = sys.argv[1:]
root = Path(root).resolve()
source, target = (root / source).resolve(), (root / target).resolve()
if not source.is_relative_to(root) or not target.is_relative_to(root) or fmt not in {'PNG', 'JPEG', 'WEBP'}:
    raise ValueError('Invalid bounded conversion')
with Image.open(source) as original:
    image = original.copy()
    if size:
        width, height = map(int, size)
        if min(width, height) <= 0 or max(width / image.width, height / image.height) > 1.05 or abs(width / height - image.width / image.height) > max(1 / image.height, 1 / height):
            raise ValueError('Unsafe resize')
        image = image.resize((width, height), Image.Resampling.LANCZOS)
    if fmt == 'JPEG':
        image = image.convert('RGB')
    image.save(target, format=fmt)
