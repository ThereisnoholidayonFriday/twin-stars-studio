const { digest } = require("./workflow-store.cjs");
const REQUIRED = [
  "title",
  "purpose",
  "sellingPoint",
  "scene",
  "subject",
  "camera",
  "composition",
  "lighting",
  "style",
  "protection",
  "prompt",
];
function parseResponse(text) {
  const cleaned = String(text || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    const result = JSON.parse(cleaned);
    if (!result || Array.isArray(result) || typeof result !== "object")
      throw Error();
    return result;
  } catch {
    throw new Error(
      "模型未返回完整的结构化文档；当前文件未被覆盖，请修改要求或重试",
    );
  }
}
function requestedDirectionCount(text) {
  const digits = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
    十一: 11,
    十二: 12,
  };
  const matches = [
    ...String(text).matchAll(
      /(\d+|十二|十一|十|[一二两三四五六七八九])\s*(?:个|套|种)\s*(?:不同的?)?\s*(?:视觉|风格|设计)?(?:方案|方向)/g,
    ),
  ].filter(
    (m) =>
      !/(不要|不需要|不用|无需).{0,3}$/.test(
        String(text).slice(Math.max(0, m.index - 8), m.index),
      ),
  );
  const value = matches.at(-1)?.[1];
  return value ? Number(value) || digits[value] : undefined;
}
function validatePlan(plan, project) {
  if (
    !plan ||
    !Array.isArray(plan.slots) ||
    !plan.slots.length ||
    plan.slots.length > 200
  )
    throw new Error("图需必须包含 1–200 个图位");
  const ids = new Set(),
    refs = new Map(project.files.map((f) => [f.id, f]));
  const issues = [];
  if (plan.directions?.length) {
    if (!Array.isArray(plan.directions) || plan.directions.length > 12)
      throw new Error("方案方向最多 12 个");
    const directionIds = new Set();
    for (const direction of plan.directions) {
      if (!direction.id || directionIds.has(direction.id))
        issues.push("方案方向 ID 不能为空或重复");
      directionIds.add(direction.id);
      if (!direction.title?.trim() || !direction.reason?.trim())
        issues.push("每个方向需要名称与选择依据");
      issues.push(
        ...validatePlan({ ...direction, directions: undefined }, project).map(
          (issue) => `${direction.title || direction.id}：${issue}`,
        ),
      );
    }
    if (!directionIds.has(plan.activeDirectionId))
      issues.push("请选择本次制作的方案方向");
  }
  for (const s of plan.slots) {
    if (
      typeof s.id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(s.id) ||
      ids.has(s.id)
    )
      throw new Error("图位编号缺失、重复或无效");
    ids.add(s.id);
    for (const k of REQUIRED)
      if (typeof s[k] !== "string" || !s[k].trim())
        issues.push(
          `${s.title || s.id}：缺少${{ title: "标题", purpose: "图片目的", sellingPoint: "卖点", scene: "场景", subject: "主体位置", camera: "镜头", composition: "构图", lighting: "光线", style: "风格", protection: "产品保护项", prompt: "完整提示词" }[k]}`,
        );
    if (
      !Number.isInteger(s.width) ||
      !Number.isInteger(s.height) ||
      s.width < 64 ||
      s.height < 64 ||
      s.width > 16384 ||
      s.height > 16384
    )
      issues.push(`${s.id}：尺寸需要为 64–16384 的整数`);
    if (
      typeof s.copy !== "string" ||
      typeof s.language !== "string" ||
      !s.language ||
      typeof s.color !== "string" ||
      !s.color
    )
      issues.push(`${s.id}：准确文案、语言或颜色未明确`);
    if (
      !Array.isArray(s.checks) ||
      !s.checks.length ||
      s.checks.some((v) => typeof v !== "string")
    )
      issues.push(`${s.id}：缺少检查要点`);
    if (!Array.isArray(s.referenceIds) || !s.referenceIds.length)
      issues.push(`${s.id}：缺少产品依据`);
    else {
      if (s.referenceIds.length > 39)
        issues.push(
          `${s.id}：最多绑定 39 张参考图，为样图或返修底图保留一个位置`,
        );
      for (const id of s.referenceIds)
        if (!refs.has(id) || !refs.get(id).mime.startsWith("image/"))
          issues.push(`${s.id}：图片引用不存在 ${id}`);
      if (!s.referenceIds.some((id) => refs.get(id)?.role === "product"))
        issues.push(`${s.id}：必须绑定产品原图`);
    }
    if (
      !Array.isArray(s.sourceIds) ||
      !s.sourceIds.length ||
      s.sourceIds.some((id) => !refs.has(id))
    )
      issues.push(`${s.id}：缺少有效的图需来源`);
  }
  if (!ids.has(plan.sampleSlotId)) issues.push("请选择一个有效的代表样图");
  if (typeof plan.sampleReason !== "string" || !plan.sampleReason.trim())
    issues.push("缺少代表样图选择说明");
  return [...new Set(issues)];
}
function dependencies(project, slot) {
  return [
    ...new Set([
      ...(slot.referenceIds || []),
      ...(slot.sourceIds || []),
      ...project.files
        .filter(
          (f) =>
            f.kind === "working" &&
            ["产品档案.md", "项目规则.md"].includes(f.name),
        )
        .map((f) => f.id),
      ...project.files
        .filter((f) => f.binding && !f.superseded)
        .map((f) => f.id),
    ]),
  ]
    .sort()
    .map((id) => {
      const file = project.files.find((f) => f.id === id);
      return {
        id,
        version: file?.versions.at(-1)?.id || "missing",
        role: file?.role,
      };
    });
}
function slotModels(project, slot) {
  const models = project.run.modelConfigs || project.run.modelIds;
  const override = project.run.slotImageModels?.[slot.id];
  return override ? { ...models, image: override } : models;
}
const slotSignature = (project, slot, withoutSample = false) =>
  digest({
    slot,
    style: project.run.style || "",
    files: dependencies(project, slot),
    models: slotModels(project, slot),
    sample:
      withoutSample || slot.id === project.run.sampleSlotId
        ? undefined
        : project.run.styleAnchor,
  });
const planSignature = (project, plan) =>
  digest({
    fileVersion: project.files
      .find((f) => f.kind === "working" && f.name === "图需.json")
      ?.versions.at(-1)?.id,
    slots: plan.slots.map((s) => slotSignature(project, s, true)),
    sampleSlotId: plan.sampleSlotId,
    sampleReason: plan.sampleReason,
    style: plan.style || "",
  });
function approvedCandidate(project, slot) {
  const signature = slotSignature(project, slot);
  const decision = [...project.run.decisions]
    .reverse()
    .find((d) => d.slotId === slot.id);
  return decision?.action === "adopt" && decision.signature === signature
    ? project.run.jobs.find(
        (j) =>
          j.id === decision.jobId &&
          j.status === "completed" &&
          j.signature === signature &&
          j.basic?.ok,
      )
    : undefined;
}
function snapshot(project, slot, plan) {
  return {
    slot: structuredClone(slot),
    files: dependencies(project, slot),
    models: structuredClone(slotModels(project, slot) || {}),
    signature: slotSignature(project, slot),
    planSignature: planSignature(project, plan),
  };
}
function planMarkdown(plan) {
  return (
    `# 制作方案\n\n${plan.style || ""}\n\n选择依据：${plan.styleReason || "已有方案未单独填写"}\n\n${(plan.directions || []).map((d) => `## 方向：${d.title}${d.id === plan.activeDirectionId ? "（当前）" : ""}\n${d.style}\n\n选择依据：${d.reason}`).join("\n\n")}\n\n代表样图：${plan.sampleSlotId}\n\n${plan.sampleReason}\n\n` +
    plan.slots
      .map(
        (s) =>
          `## ${s.title}\n\n目的：${s.purpose}\n\n卖点：${s.sellingPoint}\n\n场景：${s.scene}\n\n主体：${s.subject}\n\n镜头：${s.camera}\n\n构图：${s.composition}\n\n光线：${s.lighting}\n\n风格：${s.style}\n\n尺寸：${s.width} × ${s.height} · ${s.color} · ${s.language}\n\n文案：${s.copy || "无图内文字"}\n\n保护项：${s.protection}\n\n检查：${s.checks.join("；")}\n\n参考：${s.referenceIds.join("、")}\n\n### 提示词\n\n${s.prompt}`,
      )
      .join("\n\n---\n\n")
  );
}
const PLAN_SCHEMA = {
  style: "整套视觉方向",
  styleReason:
    "为什么这个方向适合本次产品、图需和用户参考；区分事实依据与设计判断",
  sampleSlotId: "image-1",
  sampleReason: "选择原因",
  slots: [
    {
      id: "image-1",
      title: "图位标题",
      purpose: "目的",
      sellingPoint: "有资料依据的卖点",
      scene: "场景",
      subject: "主体位置",
      camera: "镜头",
      composition: "构图",
      lighting: "光线",
      style: "风格",
      width: 1024,
      height: 1024,
      color: "颜色",
      language: "zh-CN",
      copy: "准确文案，无字则空字符串",
      protection: "不可改变的产品结构",
      referenceIds: ["产品图片文件ID"],
      sourceIds: ["图需来源文件ID"],
      prompt: "完整可执行提示词",
      checks: ["检查项"],
    },
  ],
};
module.exports = {
  requestedDirectionCount,
  parseResponse,
  validatePlan,
  dependencies,
  slotSignature,
  planSignature,
  approvedCandidate,
  snapshot,
  planMarkdown,
  PLAN_SCHEMA,
};
