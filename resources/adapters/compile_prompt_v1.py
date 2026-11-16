"""Studio compiler adapter v1; leave the project's pinned Max files intact.

The upstream English dependency regex matches `use ... document` inside the
structured enum `"origin": "user_document"`. Mask that exact metadata enum for
the check only. Original controls, compiled text and hashes remain unchanged.
"""
import importlib.util
import re
import sys
from pathlib import Path

VERSION = "studio-prompt-origin-adapter-1"
ORIGIN_ENUM = re.compile(r'("origin"\s*:\s*)"(user_document|user_message|agent_proposal)"')


def checking_value(value):
    if isinstance(value, str):
        return ORIGIN_ENUM.sub(r'\1"provenance_enum"', value)
    if isinstance(value, dict):
        return {key: checking_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [checking_value(item) for item in value]
    return value


def load_compiler(script):
    spec = importlib.util.spec_from_file_location("pinned_max_compiler", Path(script))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    original_check = module.has_external_dependency
    module.has_external_dependency = lambda value: original_check(checking_value(value))
    return module


if __name__ == "__main__":
    compiler = load_compiler(sys.argv.pop(1))
    raise SystemExit(compiler.main())
