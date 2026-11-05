"""Static design intent, not an aesthetic score. Pro vendors this file unchanged."""
from copy import deepcopy
import re

AXES = {
    "composition_variance": "构图变化度",
    "visual_energy": "视觉张力度",
    "information_density": "信息密度",
}
PATTERNS = {
    "subject_focus": "主体聚焦",
    "product_information_split": "产品与信息分区",
    "scene_immersion": "场景沉浸",
    "detail_magnification": "细节放大",
    "process_sequence": "过程序列",
    "comparison": "对照表达",
    "specification_groups": "规格分组",
    "editorial": "编辑式图文",
    "custom": "自定义",
}
PROMPT_START = "〈静态设计控制 v1〉"
PROMPT_END = "〈静态设计控制结束〉"


def require(condition, path, message):
    if not condition:
        raise ValueError(f"{path}: {message}")


def text(value, path):
    require(isinstance(value, str) and bool(value.strip()), path, "expected nonempty text")


def identifier(value, path):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}", value), path, "invalid ID")


def version(value, path):
    require(type(value) is int and value == 1, path, "expected version 1")


def validate_dials(dials, path, partial=False):
    require(isinstance(dials, dict), path, "expected object")
    require(set(dials) <= AXES.keys() if partial else set(dials) == AXES.keys(), path, "unknown or missing design axis")
    for axis, dial in dials.items():
        loc = f"{path}.{axis}"
        require(isinstance(dial, dict) and set(dial) == {"value", "observable_target"}, loc, "expected value and observable_target")
        require(type(dial["value"]) is int and 1 <= dial["value"] <= 10, loc + ".value", "expected integer 1..10 (not bool)")
        text(dial["observable_target"], loc + ".observable_target")


def validate_direction(control, path="design_controls"):
    require(isinstance(control, dict) and set(control) == {"version", "design_read", "dials"}, path, "expected version, design_read and dials")
    version(control["version"], path + ".version")
    text(control["design_read"], path + ".design_read")
    validate_dials(control["dials"], path + ".dials")


def validate_asset(design, path="creative_controls.design"):
    require(isinstance(design, dict), path, "expected object")
    require(set(design) <= {"pattern_id", "layout_targets", "dial_overrides", "override_reason"}, path, "unknown design field")
    require(isinstance(design.get("pattern_id"), str) and design["pattern_id"] in PATTERNS, path + ".pattern_id", "unknown static pattern")
    text(design.get("layout_targets"), path + ".layout_targets")
    overrides = design.get("dial_overrides", {})
    validate_dials(overrides, path + ".dial_overrides", partial=True)
    if overrides or "override_reason" in design:
        text(design.get("override_reason"), path + ".override_reason")


def asset_design(asset):
    creative = asset.get("creative_controls", {})
    require(isinstance(creative, dict), f"assets.{asset.get('asset_id')}.creative_controls", "expected object")
    return creative.get("design")


def validate_v6(policy, directions=None, assets=None):
    """Allow staged binding; absent policy flag preserves old projects exactly."""
    if "design_controls_version" not in policy:
        return False
    version(policy["design_controls_version"], "policy.design_controls_version")
    indexed = {}
    if directions is not None:
        require(isinstance(directions, list) and bool(directions), "directions", "expected nonempty list")
        for row in directions:
            require(isinstance(row, dict), "directions", "expected object")
            did = row.get("direction_id")
            identifier(did, "directions.direction_id")
            require(did not in indexed, f"directions.{did}", "duplicate ID")
            validate_direction(row.get("design_controls"), f"directions.{did}.design_controls")
            indexed[did] = row
    if assets is not None:
        require(isinstance(assets, list) and bool(assets), "assets", "expected nonempty list")
        seen = set()
        for row in assets:
            require(isinstance(row, dict), "assets", "expected object")
            aid = row.get("asset_id")
            identifier(aid, "assets.asset_id")
            require(aid not in seen, f"assets.{aid}", "duplicate ID")
            seen.add(aid)
            require(isinstance(row.get("direction_id"), str) and row["direction_id"] in indexed, f"assets.{aid}.direction_id", "unknown direction")
            validate_asset(asset_design(row), f"assets.{aid}.creative_controls.design")
    return True


def resolve(direction, design):
    """Whitelisted effective targets: no design read, override reason or recommendation."""
    validate_direction(direction)
    validate_asset(design)
    dials = deepcopy(direction["dials"])
    dials.update(deepcopy(design.get("dial_overrides", {})))
    return {"version": 1, "dials": dials, "pattern_id": design["pattern_id"], "layout_targets": design["layout_targets"]}


def render(effective):
    lines = [PROMPT_START, "以下数字仅记录设计意图，不是质量分数；按可见目标执行。"]
    for axis, label in AXES.items():
        dial = effective["dials"][axis]
        lines.append(f"{label} {dial['value']}/10：{dial['observable_target']}")
    lines += [f"版式：{PATTERNS[effective['pattern_id']]}。{effective['layout_targets']}",
              "产品事实、逐字文案、尺寸及品牌硬要求优先；不为参数删改内容、改变产品结构或夸大效果。", PROMPT_END]
    return "\n".join(lines)


def inject(sections, effective):
    """Replace a previous managed block, including authored-complete revisions."""
    result = deepcopy(sections)
    for key, value in result.items():
        require(isinstance(value, str), f"prompt.{key}", "expected text")
        stripped = re.sub(re.escape(PROMPT_START) + r".*?" + re.escape(PROMPT_END), "", value, flags=re.S)
        require(PROMPT_START not in stripped and PROMPT_END not in stripped, f"prompt.{key}", "unbalanced managed design block")
        result[key] = stripped.strip()
    section = "创意与品牌记忆"
    require(section in result, "prompt", f"missing {section}")
    result[section] = "\n".join(filter(None, [result[section], render(effective)]))
    return result
