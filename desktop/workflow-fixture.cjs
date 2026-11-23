const sharp = require("sharp");
const { PLAN_SCHEMA } = require("./workflow-plan.cjs");
async function fixture() {
  const bytes = await sharp({
      create: { width: 128, height: 128, channels: 3, background: "#698060" },
    })
      .png()
      .toBuffer(),
    source = "data:image/png;base64," + bytes.toString("base64");
  const calls = [],
    records = new Map();
  let imageCount = 0,
    readCount = 0;
  const models = {
    async invoke(request) {
      calls.push(request);
      if (request.action === "image") {
        imageCount++;
        const result = {
          ok: true,
          images: [source],
          taskId: "fixture-" + imageCount,
        };
        records.set(request.callId, { status: "completed", result });
        return result;
      }
      const prompt = request.payload.prompt;
      let result;
      if (prompt.startsWith("按原文")) {
        readCount++;
        result = {
          content:
            "产品有四根支柱，绿色。资料要求六张图片，128 × 128，中文，无图内文字。已有方案应沿用。",
        };
      } else if (prompt.startsWith("任务：")) {
        const catalog = JSON.parse(
          prompt.split("可用图片目录：")[1].split("\n资料：")[0],
        );
        const product = catalog.find((f) => f.role === "product");
        const context = JSON.parse(
          prompt.split("\n资料：")[1].split("\n返回 ")[0],
        );
        const req = context.evidence.find((e) => e.role === "requirements");
        const slots = Array.from(
          { length: /单图/.test(prompt) ? 1 : 6 },
          (_, i) => ({
            ...PLAN_SCHEMA.slots[0],
            id: "image-" + (i + 1),
            title: [
              "产品主图",
              "使用场景",
              "结构细节",
              "材质展示",
              "尺寸说明",
              "生活氛围",
            ][i],
            width: 128,
            height: 128,
            color: "绿色",
            language: "zh-CN",
            copy: "",
            referenceIds: [product.id],
            sourceIds: [req?.fileId || product.id],
            prompt: "展示绿色四柱产品。图位 " + (i + 1),
            checks: ["保持四柱结构", "无文字"],
          }),
        );
        result = {
          product: "# 产品档案\n\n绿色四柱产品。来源：" + product.id,
          rules: "# 项目规则\n\n保留真实结构。",
          gaps: [],
          plan: {
            style: "自然光、简洁背景",
            styleReason:
              "依据绿色产品与无文字图需，用自然光和简洁背景验证产品结构及颜色。",
            sampleSlotId: "image-1",
            sampleReason: "验证结构与主要风格",
            slots,
          },
        };
      } else if (prompt.startsWith("第一张"))
        result = {
          status: "pass",
          issues: [],
          summary: "未发现问题（离线测试模型）",
        };
      else if (prompt.startsWith("用户明确修改：")) {
        const plan = JSON.parse(
          prompt.split("原方案：")[1].split("\n产品：")[0],
        );
        if (prompt.includes("范围：global")) plan.style = "暖色风格";
        else {
          const id = prompt.match(/允许修改图位：([^。]+)/)?.[1].split(",")[0];
          const slot = plan.slots.find((s) => s.id === id);
          if (slot) {
            slot.scene = "庭院";
            slot.prompt += " 背景换成庭院，其他不动。";
          }
        }
        result = { plan, summary: "已按指定范围修改" };
      } else if (prompt.startsWith("根据要求修改"))
        result = {
          content: "# 修改后的文档\n\n依据保留，添加用户要求。",
          summary: "文档已修改",
        };
      else return { ok: true, text: "这是当前项目的讨论回复。" };
      return { ok: true, text: JSON.stringify(result) };
    },
    async record(id) {
      return records.get(id);
    },
    async reconcile(id) {
      return records.get(id)?.result || { status: "failed", ok: false };
    },
  };
  return {
    models,
    parse: async (data, name) => ({
      content: /\.(txt|md|json)$/.test(name) ? data.toString("utf8") : "",
      images: [],
      locations: [],
      warnings: [],
    }),
    bytes,
    source,
    calls,
    records,
    counts: () => ({ imageCount, readCount }),
  };
}
const settings = {
  models: [
    {
      id: "fixture-text",
      name: "测试分析模型",
      baseUrl: "https://example.invalid/v1",
      modelId: "fixture",
      protocol: "openai",
      capabilities: ["text", "vision"],
      concurrency: 1,
    },
    {
      id: "fixture-image",
      name: "测试生图模型",
      baseUrl: "https://example.invalid/v1",
      modelId: "fixture",
      protocol: "openai",
      capabilities: ["image", "edit"],
      concurrency: 1,
    },
  ],
  defaults: {
    analysis: "fixture-text",
    vision: "fixture-text",
    image: "fixture-image",
  },
};
module.exports = { fixture, settings };
