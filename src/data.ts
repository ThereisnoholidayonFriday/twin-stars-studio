import type { Project, StudioState, Asset } from "./types";
import { uid, now } from "./utils";
export const sampleRequirements = () => [
  {
    id: uid("req"),
    title: "01 / 品牌主视觉",
    copy: "把舒适，留给自己。",
    description:
      "以柔和自然光呈现奶白色休闲椅，产品居中偏右，左侧保留标题空间。",
    size: "1200 × 1200",
    confirmed: false,
  },
  {
    id: uid("req"),
    title: "02 / 材质与细节",
    copy: "细腻触感，看得见。",
    description:
      "聚焦椅背拉扣与面料纹理，保留产品原有轮廓；不添加未经提供的材质参数。",
    size: "1200 × 1600",
    confirmed: false,
  },
  {
    id: uid("req"),
    title: "03 / 生活场景",
    copy: "给日常，一个柔软的角落。",
    description: "安静的阅读空间，浅色墙面和自然投影，展示产品比例和使用氛围。",
    size: "1200 × 1600",
    confirmed: false,
  },
];
export function makeProject(
  name: string,
  category: Project["category"] = "set",
  demo = false,
): Project {
  const product: Asset = {
    id: uid("asset"),
    name: "LOOM · 奶白休闲椅",
    url: "/images/chair.jpg",
    width: 1400,
    height: 2103,
    version: 1,
    status: "source",
    origin: "demo",
    createdAt: now(),
  };
  const scene: Asset = {
    id: uid("asset"),
    name: "空间氛围参考",
    url: "/images/interior.jpg",
    width: 1600,
    height: 900,
    version: 1,
    status: "source",
    origin: "demo",
    createdAt: now(),
  };
  return {
    id: uid("project"),
    name,
    subtitle:
      category === "set"
        ? "完整商业视觉 · Twin Stars Max"
        : category === "fine"
          ? "精细制作 · 保留每一处细节"
          : "快速出图 · 从一个灵感开始",
    category,
    updatedAt: now(),
    cover: "/images/chair.jpg",
    platform: demo ? "天猫" : "亚马逊",
    brand: demo ? "LOOM" : "",
    language: "简体中文",
    grade: "A",
    sampleMode: "single",
    mobile: false,
    sourceExport: false,
    optionsConfirmed: false,
    outlineConfirmed: false,
    selectedDirection: null,
    stage: demo ? "directions" : "intake",
    assets: demo ? [product, scene] : [],
    messages: demo
      ? [
          {
            id: uid("msg"),
            role: "user",
            text: "为这款奶白休闲椅设计一套春季上新视觉。希望温暖、松弛，有品质感，保留产品原本的结构。",
            time: "10:24",
          },
          {
            id: uid("msg"),
            role: "director",
            text: "收到。我们围绕「把舒适，留给自己」展开，让产品、生活方式和细节形成连贯的视觉叙事。\n\n我已经整理了 3 个不同的视觉方向。你可以在右侧查看方案，确认后进入样图对比。",
            time: "10:24",
          },
          {
            id: uid("msg"),
            role: "visual",
            text: "推荐从「自然留白」开始：柔和日光、温润的中性色与克制的排版，让产品成为画面的主角。",
            time: "10:25",
          },
        ]
      : [
          {
            id: uid("msg"),
            role: "director",
            text: "从你的产品与需求开始。上传产品图片和图需，或直接描述希望完成的设计。你也可以载入示例资料体验完整流程。",
            time: "刚刚",
          },
        ],
    requirements: demo ? sampleRequirements() : [],
    documents: demo
      ? [
          {
            id: uid("doc"),
            name: "LOOM 春季上新 · 示例图需.txt",
            type: "text/plain",
            size: 1250,
            status: "demo",
            content:
              "平台：天猫\n品牌：LOOM\n主视觉：把舒适，留给自己\n材质细节：细腻触感，看得见\n生活场景：给日常，一个柔软的角落",
          },
        ]
      : [],
    tasks: [],
    nodes: demo
      ? [
          {
            id: "product",
            type: "studio",
            position: { x: 90, y: 70 },
            data: {
              label: "产品身份参考",
              kind: "image",
              assetId: product.id,
              url: product.url,
              width: product.width,
              height: product.height,
              locked: true,
            },
          },
          {
            id: "prompt",
            type: "studio",
            position: { x: 90, y: 450 },
            data: {
              label: "主视觉提示词",
              kind: "prompt",
              prompt:
                "奶白色休闲椅，自然日光，柔和投影，温暖的生活方式摄影。保留椅背拉扣与椅脚形态，左侧留白。画布 1200 × 1200。",
            },
          },
          {
            id: "generate",
            type: "studio",
            position: { x: 470, y: 180 },
            data: {
              label: "春季主视觉",
              kind: "generate",
              prompt: "以产品参考为主体，安静、温暖、舒适，细腻织物质感。",
              resolution: "2K",
              language: "简体中文",
              sizeMode: "auto",
              locked: true,
              modelId: "demo-image",
            },
          },
        ]
      : [],
    edges: demo
      ? [
          { id: "e-product", source: "product", target: "generate" },
          { id: "e-prompt", source: "prompt", target: "generate" },
        ]
      : [],
    brandRules: demo
      ? "主色：暖白 #F2EEE6，辅助色：墨绿 #3F5148。\n语气：温暖、克制、自然。\n保护项：椅背拉扣、扶手轮廓、椅腿形态和奶白色面料。\n禁止添加未提供的认证、参数或功能声明。"
      : "",
    defaultWidth: 1024,
    defaultHeight: 1024,
  };
}
export function initialState(): StudioState {
  const main = makeProject("LOOM · 春日的松弛感", "set", true);
  const fine = makeProject("留白之间 · 产品精修", "fine", true);
  fine.stage = "intake";
  const quick = makeProject("一个舒适的角落", "quick", true);
  quick.cover = "/images/interior.jpg";
  quick.stage = "intake";
  return {
    version: 1,
    view: "home",
    activeProjectId: main.id,
    projects: [main, fine, quick],
    sidebarCollapsed: false,
    teamName: "我的设计团队",
    updateChannel: "stable",
    autoUpdate: true,
    models: [
      {
        id: "demo-reasoning",
        name: "Studio Reasoner",
        provider: "演示服务",
        baseUrl: "",
        modelId: "demo-reasoner",
        capabilities: ["text", "vision"],
        status: "demo",
        concurrency: 3,
      },
      {
        id: "demo-image",
        name: "Studio Image",
        provider: "演示服务",
        baseUrl: "",
        modelId: "demo-image",
        capabilities: ["image", "edit", "vision"],
        status: "demo",
        concurrency: 2,
      },
    ],
    personas: [
      {
        id: "director",
        name: "星序",
        role: "主控",
        tone: "清晰、简洁，主动归纳下一步",
        avatar: "星",
        color: "#4767a6",
        modelId: "demo-reasoning",
        enabled: true,
      },
      {
        id: "strategy",
        name: "知予",
        role: "策划",
        tone: "善于分析，注重用户与卖点",
        avatar: "知",
        color: "#ad8564",
        modelId: "demo-reasoning",
        enabled: true,
      },
      {
        id: "visual",
        name: "予白",
        role: "视觉",
        tone: "温暖，有审美判断，用具体画面表达",
        avatar: "予",
        color: "#658674",
        modelId: "demo-reasoning",
        enabled: true,
      },
      {
        id: "review",
        name: "明察",
        role: "审核",
        tone: "客观、准确，对照证据提出可修复问题",
        avatar: "明",
        color: "#8b779f",
        modelId: "demo-reasoning",
        enabled: true,
      },
    ],
    connectors: [
      {
        id: "lovart",
        name: "Lovart",
        type: "MCP",
        endpoint: "",
        enabled: false,
        status: "unconfigured",
      },
      {
        id: "liblib",
        name: "Liblib",
        type: "API",
        endpoint: "",
        enabled: false,
        status: "unconfigured",
      },
      {
        id: "dingtalk",
        name: "钉钉",
        type: "MCP",
        endpoint: "",
        enabled: false,
        status: "unconfigured",
      },
      {
        id: "wechat",
        name: "微信 ClawBot",
        type: "Channel",
        endpoint: "",
        enabled: false,
        status: "unconfigured",
      },
    ],
  };
}
