"""Use the same Studio compiler adapter for Max's independent recompilation.

The original command dispatcher, locking, gates and reviewer remain in control.
Only its compiler factory receives the exact same provenance-enum correction.
"""
import runpy
import json
import sys
from pathlib import Path
from compile_prompt_v1 import load_compiler

script = Path(sys.argv.pop(1)).resolve()
sys.path.insert(0, str(script.parent))
import v6_runtime

original_validator = v6_runtime.visual_validator
compiler_path = script.parents[2] / "commerce-visual-strategy/scripts/compile_prompt_package.py"


def studio_validator():
    validator = original_validator()
    validator.prompt_compiler = lambda: load_compiler(compiler_path)
    return validator


v6_runtime.visual_validator = studio_validator
if sys.argv[1:2] == ["studio-plan-proposals"]:
    # Read-only software adapter endpoint. Do not relax export-controls' approval
    # requirement or independently duplicate the pinned program's status rules.
    if len(sys.argv) != 4 or sys.argv[2] != "--project-root":
        raise ValueError("invalid proposal query arguments")
    root = Path(sys.argv[3]).resolve()
    state = v6_runtime.load_state(root)
    controls = v6_runtime.controls(root, state)
    print(json.dumps({"version": "studio-control-query-1", "scope_hash": v6_runtime.scope_hash(state), "state_revision": state["state_revision"], "requirement_ids": [row["requirement_id"] for row in controls.get("requirements", {}).get("requirements", []) if row.get("status") == "proposed"]}))
    raise SystemExit(0)
runpy.run_path(str(script), run_name="__main__")
