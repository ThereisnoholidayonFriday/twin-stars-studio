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
          ? "ChatStars · 自由对话与生图"
          : "Infinite Canvas · 自由创作",
    category,
    ...(!demo && category === 'set' ? { skillBinding: { id: 'twin-stars-agent-max', version: '6.0-commercial-v1-studio.3' } } : {}),
    updatedAt: now(),
    cover: demo ? "/images/chair.jpg" : "",
    platform: demo ? "天猫" : "",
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
            text: "从你的产品与需求开始。上传产品图片和图需，或直接描述希望完成的设计。",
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
  return {
    version: 1,
    view: "home",
    activeProjectId: "",
    projects: [],
    sidebarCollapsed: false,
    teamName: "我的工作空间",
    updateChannel: "stable",
    autoUpdate: true,
    models: [],
    personas: [],
    connectors: [],
  };
}
