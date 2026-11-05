/** The shared operation catalogue. Labels describe real actions, never a generic AI button. */
export type OperationId =
  | "render"
  | "generate"
  | "prompt-reverse"
  | "angle-reference"
  | "prompt-edit"
  | "repair"
  | "retouch"
  | "compose"
  | "migrate"
  | "replicate"
  | "angle"
  | "layout"
  | "detail"
  | "upscale"
  | "resize"
  | "cutout"
  | "outpaint"
  | "crop"
  | "rotate"
  | "color-adjust"
  | "image-collect"
  | "image-select"
  | "text-join"
  | "relight"
  | "split"
  | "grid"
  | "layer-separate";
export type OperationCategory =
  "create" | "prompt" | "edit" | "transform" | "layout" | "workflow";
export type OperationCapability = "text" | "vision" | "image" | "edit";
export type OperationParams = Record<string, string | number | boolean>;
export type OperationInput = {
  key: string;
  label: string;
  kind: "image" | "text" | "mask" | "document" | "brand";
  required: boolean;
  multiple?: boolean;
  maxItems?: number;
};
type ParamBase = {
  key: string;
  label: string;
  help?: string;
  unit?: string;
  options?: { value: string; label: string }[];
};
export type OperationParam =
  | (ParamBase & {
      type: "select";
      default: string;
      options: { value: string; label: string }[];
    })
  | (ParamBase & {
      type: "range" | "number";
      default: number;
      min: number;
      max: number;
      step: number;
      unit?: string;
    })
  | (ParamBase & { type: "toggle"; default: boolean });
export type OperationDefinition = {
  id: OperationId;
  label: string;
  description: string;
  category: OperationCategory;
  inputs: OperationInput[];
  output: "image" | "text" | "images" | "layers" | "plan";
  params: OperationParam[];
  buttonLabel: string;
  capabilities: OperationCapability[];
  execution: "ai" | "local" | "hybrid";
  showSize: boolean;
  showResolution: boolean;
};
export const CATEGORY_LABELS: Record<OperationCategory, string> = {
  create: "生成与创意",
  prompt: "提示词",
  edit: "修复与编辑",
  transform: "图片工具",
  layout: "排版与拆分",
  workflow: "成套工作流",
};

const input = (
  key: string,
  label: string,
  kind: OperationInput["kind"],
  required = true,
  multiple = false,
): OperationInput => ({
  key,
  label,
  kind,
  required,
  ...(multiple ? { multiple } : {}),
});
const source = input("source", "原始图片", "image");
const product = input("product", "产品身份参考", "image");
const select = (
  key: string,
  label: string,
  values: [string, string][],
  value = values[0][0],
  help?: string,
): OperationParam => ({
  key,
  label,
  type: "select",
  default: value,
  options: values.map(([value, label]) => ({ value, label })),
  ...(help ? { help } : {}),
});
const range = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step = 1,
  unit?: string,
): OperationParam => ({
  key,
  label,
  type: "range",
  default: value,
  min,
  max,
  step,
  ...(unit ? { unit } : {}),
});
const number = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step = 1,
  unit?: string,
): OperationParam => ({
  key,
  label,
  type: "number",
  default: value,
  min,
  max,
  step,
  ...(unit ? { unit } : {}),
});
const toggle = (
  key: string,
  label: string,
  value: boolean,
  help?: string,
): OperationParam => ({
  key,
  label,
  type: "toggle",
  default: value,
  ...(help ? { help } : {}),
});
const protect = toggle("protectProduct", "保护产品结构与标识", true);
const ratioOptions: [string, string][] = [
  ["original", "原图比例"],
  ["1:1", "1:1"],
  ["4:3", "4:3"],
  ["3:4", "3:4"],
  ["4:5", "4:5"],
  ["5:4", "5:4"],
  ["16:9", "16:9"],
  ["9:16", "9:16"],
];
const backgroundOptions: [string, string][] = [
  ["white", "白色"],
  ["black", "黑色"],
  ["gray", "浅灰"],
];
const define = (definition: OperationDefinition) => definition;

export const OPERATIONS: OperationDefinition[] = [
  define({
    id: "render", label: "AI渲染", description: "以白模锁定机位和结构，参考场景氛围与产品材质生成成图。",
    category: "create", inputs: [input("clay", "白模图", "image"), input("reference", "氛围参考", "image", false), { ...input("product", "产品材质参考", "image", false, true), maxItems: 4 }],
    output: "image", params: [protect, toggle("preserveCamera", "保持白模机位与构图", true), range("materialStrength", "材质参考强度", 70, 0, 100, 1, "%")],
    buttonLabel: "开始渲染", capabilities: ["edit"], execution: "ai", showSize: true, showResolution: true,
  }),
  define({
    id: "image-collect",
    label: "图片收集",
    description: "汇总多个上游的最新图片，统一输出。",
    category: "workflow",
    inputs: [input("images", "输入图片", "image", true, true)],
    output: "images",
    params: [],
    buttonLabel: "收集图片",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "image-select",
    label: "图片筛选",
    description: "从一批图片中选择一张传递给下游。",
    category: "workflow",
    inputs: [input("images", "候选图片", "image", true, true)],
    output: "image",
    params: [],
    buttonLabel: "输出所选图片",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "text-join",
    label: "文本拼接",
    description: "按连接顺序合并文本，可追加自己的内容。",
    category: "prompt",
    inputs: [input("texts", "输入文本", "text", false, true)],
    output: "text",
    params: [
      select("separator", "分隔方式", [
        ["line", "换行"],
        ["paragraph", "空行"],
        ["comma", "逗号"],
      ]),
      toggle("deduplicate", "移除重复段落", true),
    ],
    buttonLabel: "拼接文本",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "generate",
    label: "图片生成",
    description: "从提示词或参考图创建新的图片。",
    category: "create",
    inputs: [
      input("prompt", "图片提示词", "text"),
      input("reference", "参考图片", "image", false, true),
    ],
    output: "image",
    params: [
      select("generationMode", "生成方式", [
        ["text", "文字生成"],
        ["reference", "参考图生成"],
      ]),
      number("count", "图片数量", 1, 1, 4),
      protect,
    ],
    buttonLabel: "生成图片",
    capabilities: ["image"],
    execution: "ai",
    showSize: true,
    showResolution: true,
  }),
  define({
    id: "prompt-reverse",
    label: "图片反推",
    description: "读取图片的构图、光影、材质和文字，形成可编辑提示词。",
    category: "prompt",
    inputs: [source],
    output: "text",
    params: [
      select("focus", "分析重点", [
        ["complete", "完整画面"],
        ["composition", "构图与排版"],
        ["lighting", "光影与材质"],
        ["style", "视觉风格"],
      ]),
      select("detailLevel", "描述深度", [
        ["standard", "标准"],
        ["detailed", "详细"],
      ]),
      toggle("includeCopy", "读取可见文字", true),
    ],
    buttonLabel: "反推提示词",
    capabilities: ["vision", "text"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "angle-reference",
    label: "角度引用",
    description:
      "读取参考图的机位、视角与透视，转译为适用于其他主体的通用提示词。",
    category: "prompt",
    inputs: [source],
    output: "text",
    params: [
      select("detailLevel", "描述深度", [
        ["standard", "标准"],
        ["detailed", "详细"],
      ]),
    ],
    buttonLabel: "读取角度",
    capabilities: ["vision", "text"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "prompt-edit",
    label: "提示词修改",
    description: "改写现有提示词，保留指定内容与产品要求。",
    category: "prompt",
    inputs: [input("prompt", "原提示词", "text")],
    output: "text",
    params: [
      select("editMode", "修改方式", [
        ["refine", "补充细节"],
        ["simplify", "精简表达"],
        ["translate", "翻译"],
        ["style", "调整风格"],
      ]),
      toggle("preserveCopy", "保持图内文案原文", true),
      toggle("preserveSize", "保持已有尺寸信息", true),
    ],
    buttonLabel: "应用提示词修改",
    capabilities: ["text"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "repair",
    label: "细节修复",
    description: "根据具体缺陷修复选区，保护其他已认可内容。",
    category: "edit",
    inputs: [source, input("product", "产品参考", "image", false), input("mask", "修复选区", "mask", false)],
    output: "image",
    params: [
      select("repairScope", "修复范围", [
        ["selection", "仅指定选区"],
        ["image", "整图检查修复"],
      ]),
      range("strength", "修改幅度", 35, 0, 100, 1, "%"),
      protect,
      toggle("preserveText", "保护现有文字", true),
    ],
    buttonLabel: "修复图片",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "retouch",
    label: "产品精修",
    description: "优化材质、边缘与接触光影，保留产品身份。",
    category: "edit",
    inputs: [source, input("product", "原始产品参考", "image", false)],
    output: "image",
    params: [
      select("retouchFocus", "精修重点", [
        ["material", "材质质感"],
        ["edge", "边缘与轮廓"],
        ["light", "高光与阴影"],
        ["complete", "综合精修"],
      ]),
      select('category', '产品类目', [['general', '通用'], ['jewelry', '饰品'], ['metal', '五金'], ['clothing', '服饰箱包'], ['glass', '玻璃透明'], ['package', '包装'], ['plush', '毛绒玩具']]),
      select('background', '背景', [['original', '原图背景'], ['white', '白色背景']]),
      range("strength", "精修幅度", 30, 0, 100, 1, "%"),
      protect,
    ],
    buttonLabel: "精修产品",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "compose",
    label: "产品合成",
    description: "把产品融合到指定底图，调整位置与接触关系。",
    category: "edit",
    inputs: [{ ...product, multiple: true, maxItems: 8 }, input("background", "目标背景", "image")],
    output: "image",
    params: [
      range("positionX", "水平位置", 50, 0, 100, 1, "%"),
      range("positionY", "垂直位置", 50, 0, 100, 1, "%"),
      range("productScale", "主体比例", 60, 10, 150, 1, "%"),
      toggle("matchLight", "匹配环境光与阴影", true),
      protect,
    ],
    buttonLabel: "合成产品",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "migrate",
    label: "产品迁移",
    description: "将自己的产品迁入目标画面，继承场景布局。",
    category: "edit",
    inputs: [{ ...product, multiple: true, maxItems: 8 }, { ...input("target", "迁移目标画面", "image", true, true), maxItems: 12 }, input("mask", "迁移选区", "mask", false)],
    output: "image",
    params: [
      select("placement", "放置方式", [
        ["replace", "替换原主体"],
        ["preserve", "保留产品原始姿态"],
        ["adapt", "适配目标姿态"],
      ]),
      toggle("matchLight", "匹配目标光影", true),
      protect,
    ],
    buttonLabel: "迁移产品",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "replicate",
    label: "一键复刻",
    description: "复用参考的视觉表达，替换为自己的产品和内容。",
    category: "create",
    inputs: [
      { ...input("reference", "版式模板", "image", true, true), maxItems: 12 },
      { ...product, multiple: true, maxItems: 7 },
      input("copy", "替换文案", "text", false),
    ],
    output: "image",
    params: [
      toggle("copyLayout", "参考构图与版式", true),
      toggle("copyPalette", "参考配色", true),
      toggle("copyLighting", "参考光影", true),
      toggle("copyTypography", "参考文字层级", true),
      select('copyMode', '文案处理', [['preserve', '保持参考文案'], ['replace', '使用输入文案']]),
      protect,
    ],
    buttonLabel: "执行视觉复刻",
    capabilities: ["vision", "edit"],
    execution: "ai",
    showSize: true,
    showResolution: true,
  }),
  define({
    id: "angle",
    label: "多角度",
    description: "依据原始产品参考与视角参数请求新视角。",
    category: "create",
    inputs: [source],
    output: "image",
    params: [
      select("mode", "控制对象", [
        ["subject", "主体"],
        ["camera", "摄像头"],
      ]),
      range("rotation", "旋转", 45, -180, 180, 1, "°"),
      range("tilt", "倾斜", -30, -60, 60, 1, "°"),
      range("zoom", "缩放", 100, 50, 200, 1, "%"),
      protect,
    ],
    buttonLabel: "生成该视角",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: true,
  }),
  define({
    id: "layout",
    label: "排版设计",
    description: "安排图片、文案与品牌元素，形成有层级的画面。",
    category: "layout",
    inputs: [
      input("source", "图片素材", "image", false, true),
      input("copy", "排版文案", "text"),
      input("brand", "品牌规范", "brand", false),
    ],
    output: "image",
    params: [
      select("layoutStyle", "布局方式", [
        ["auto", "根据内容安排"],
        ["split", "图文分区"],
        ["overlay", "文字叠加"],
        ["editorial", "杂志版式"],
      ]),
      range("margin", "边缘留白", 8, 0, 30, 1, "%"),
      select("textHierarchy", "文字层级", [
        ["simple", "主标题与正文"],
        ["rich", "主标题／副标题／正文"],
      ]),
      protect,
    ],
    buttonLabel: "创建排版方案",
    capabilities: ["text", "image"],
    execution: "ai",
    showSize: true,
    showResolution: true,
  }),
  define({
    id: "detail",
    label: "一键详情",
    description: "读取图需，确认逐图策划后批量制作独立图片。",
    category: "workflow",
    inputs: [
      input("document", "产品资料与图需", "document"),
      { ...product, multiple: true, maxItems: 20 },
      { ...input("reference", "风格参考", "image", false, true), maxItems: 20 },
      input("brand", "品牌规范", "brand", false),
    ],
    output: "plan",
    params: [
      select("workflow", "详情流程", [
        ["quick", "逐图确认快速流程"],
        ["max", "完整图需分析与策划"],
      ]),
      number("count", "计划图片数量", 6, 1, 30),
      select("platform", "销售平台", [
        ["tmall", "淘宝／天猫"],
        ["jd", "京东"],
        ["amazon", "亚马逊"],
        ["douyin", "抖音电商"],
        ["custom", "自定义"],
      ]),
      protect,
    ],
    buttonLabel: "解析并规划详情",
    capabilities: ["vision", "text", "image"],
    execution: "ai",
    showSize: true,
    showResolution: true,
  }),
  define({
    id: "color-adjust",
    label: "色彩调整",
    description: "在本地调整亮度、对比度与饱和度，保留原图。",
    category: "transform",
    inputs: [source],
    output: "image",
    params: [
      range("brightness", "亮度", 100, 0, 200, 1, "%"),
      range("contrast", "对比度", 100, 0, 200, 1, "%"),
      range("saturation", "饱和度", 100, 0, 200, 1, "%"),
    ],
    buttonLabel: "应用色彩调整",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "upscale",
    label: "图片放大",
    description: "本地插值放大像素；AI增强需另行调用模型。",
    category: "transform",
    inputs: [source],
    output: "image",
    params: [
      select("method", "放大方式", [
        ["local", "本地插值（非AI增强）"],
        ["ai", "AI细节增强后放大"],
      ]),
      select("factor", "放大倍数", [
        ["2", "2倍"],
        ["3", "3倍"],
        ["4", "4倍"],
      ]),
      select("smoothing", "插值平滑", [
        ["high", "高质量平滑"],
        ["none", "最近邻／像素风"],
      ]),
    ],
    buttonLabel: "放大图片",
    capabilities: ["edit"],
    execution: "hybrid",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "resize",
    label: "调整尺寸",
    description: "将图片真实重采样到指定像素，非AI增强。",
    category: "transform",
    inputs: [source],
    output: "image",
    params: [
      select("fit", "适配方式", [
        ["contain", "完整保留，透明留边"],
        ["cover", "填满并居中裁切"],
        ["stretch", "直接拉伸"],
      ]),
      select("smoothing", "插值平滑", [
        ["high", "高质量平滑"],
        ["none", "最近邻／像素风"],
      ]),
    ],
    buttonLabel: "调整图片尺寸",
    capabilities: [],
    execution: "local",
    showSize: true,
    showResolution: true,
  }),
  define({
    id: "cutout",
    label: "智能抠图",
    description: "识别主体边缘并输出透明背景图片。",
    category: "edit",
    inputs: [source],
    output: "image",
    params: [
      select("subject", "抠图对象", [
        ["auto", "自动识别主体"],
        ["product", "产品"],
        ["person", "人物"],
      ]),
      toggle("preserveShadow", "保留自然投影", false),
      range("edgeSoftness", "边缘柔化", 1, 0, 10, 1, "px"),
    ],
    buttonLabel: "抠出主体",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "outpaint",
    label: "扩图",
    description: "本地增加透明／纯色画布；AI补画单独执行。",
    category: "transform",
    inputs: [source],
    output: "image",
    params: [
      select("method", "扩图方式", [
        ["transparent", "透明扩画布（本地）"],
        ["solid", "纯色扩画布（本地）"],
        ["ai", "AI内容扩展"],
      ]),
      range("expandPercent", "画布增幅", 50, 0, 200, 10, "%"),
      select("fill", "纯色背景", backgroundOptions),
      protect,
    ],
    buttonLabel: "扩展画布",
    capabilities: ["edit"],
    execution: "hybrid",
    showSize: true,
    showResolution: false,
  }),
  define({
    id: "crop",
    label: "裁剪",
    description: "按指定比例进行真实的居中裁剪。",
    category: "transform",
    inputs: [source],
    output: "image",
    params: [
      select("ratio", "裁剪比例", ratioOptions),
      range("centerX", "裁剪中心X", 50, 0, 100, 1, "%"),
      range("centerY", "裁剪中心Y", 50, 0, 100, 1, "%"),
    ],
    buttonLabel: "裁剪图片",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "rotate",
    label: "旋转图片",
    description: "真实旋转像素并保持完整画面。",
    category: "transform",
    inputs: [source],
    output: "image",
    params: [
      select("degrees", "旋转角度", [
        ["90", "顺时针90°"],
        ["180", "180°"],
        ["270", "逆时针90°"],
      ]),
    ],
    buttonLabel: "旋转图片",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "relight",
    label: "重新打光",
    description: "改变光源方向、软硬与氛围，保留主体结构。",
    category: "edit",
    inputs: [source],
    output: "image",
    params: [
      select("direction", "主光方向", [
        ["left", "左侧光"],
        ["right", "右侧光"],
        ["top", "顶光"],
        ["back", "逆光"],
      ]),
      range("intensity", "光线强度", 50, 0, 100, 1, "%"),
      range("softness", "柔光程度", 70, 0, 100, 1, "%"),
      protect,
    ],
    buttonLabel: "重新打光",
    capabilities: ["edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "split",
    label: "图片拆分",
    description: "把同一张图片按网格切分为独立PNG，保留所有像素。",
    category: "layout",
    inputs: [source],
    output: "images",
    params: [
      select("grid", "拆分网格", [
        ["2x2", "2 × 2"],
        ["3x3", "3 × 3"],
        ["2x3", "2 × 3"],
        ["3x2", "3 × 2"],
        ["1x2", "1 × 2"],
        ["2x1", "2 × 1"],
      ]),
    ],
    buttonLabel: "拆分为独立图片",
    capabilities: [],
    execution: "local",
    showSize: false,
    showResolution: false,
  }),
  define({
    id: "grid",
    label: "宫格排版",
    description: "将多张图片排列到一个统一画布；与单图拆分不同。",
    category: "layout",
    inputs: [input("source", "图片素材", "image", true, true)],
    output: "image",
    params: [
      select("grid", "排列网格", [
        ["2x2", "2 × 2"],
        ["3x3", "3 × 3"],
        ["2x3", "2 × 3"],
        ["3x2", "3 × 2"],
      ]),
      number("gap", "图片间距", 16, 0, 200, 1, "px"),
      select("fit", "图片适配", [
        ["cover", "铺满裁切"],
        ["contain", "完整保留"],
      ]),
      select("fill", "背景颜色", backgroundOptions),
    ],
    buttonLabel: "创建宫格排版",
    capabilities: [],
    execution: "local",
    showSize: true,
    showResolution: false,
  }),
  define({
    id: "layer-separate",
    label: "分层拆解",
    description: "按语义识别主体、背景与文字层；结果不自动等于可编辑PSD。",
    category: "layout",
    inputs: [source],
    output: "layers",
    params: [
      select("layerMode", "拆解范围", [
        ["subject", "主体与背景"],
        ["semantic", "全部语义层"],
      ]),
      toggle("extractText", "提取可见文字", true),
      toggle("repairOcclusion", "补全遮挡区域", false),
    ],
    buttonLabel: "拆解语义图层",
    capabilities: ["vision", "edit"],
    execution: "ai",
    showSize: false,
    showResolution: false,
  }),
];

// Keep retired definitions for saved projects; only this catalogue creates new tasks.
const RETIRED_OPERATIONS = new Set<OperationId>([
  "image-collect",
  "image-select",
  "color-adjust",
  "upscale",
  "crop",
  "rotate",
  "split",
  "layer-separate",
  "grid",
]);
export const AVAILABLE_OPERATIONS = OPERATIONS.filter(
  (operation) => !RETIRED_OPERATIONS.has(operation.id),
);
export function isAvailableOperation(id: string): id is OperationId {
  return AVAILABLE_OPERATIONS.some((operation) => operation.id === id);
}

export const OPERATION_MAP = Object.fromEntries(
  OPERATIONS.map((operation) => [operation.id, operation]),
) as Record<OperationId, OperationDefinition>;
export function isOperationId(id: unknown): id is OperationId {
  return (
    typeof id === "string" &&
    Object.prototype.hasOwnProperty.call(OPERATION_MAP, id)
  );
}
export function getOperation(id: string | undefined): OperationDefinition {
  return OPERATION_MAP[isOperationId(id) ? id : "generate"];
}
/** New nodes are identified by operation ID. Labels are consulted only for legacy nodes. */
export function inferOperation(data: {
  operation?: string;
  label?: string;
  kind?: string;
}): OperationId {
  if (isOperationId(data.operation)) return data.operation;
  if (data.kind === "detail") return "detail";
  if (data.kind === "angle") return "angle";
  const legacy: [RegExp, OperationId][] = [
    [/角度引用/, "angle-reference"],
    [/提示词反推|图片反推/, "prompt-reverse"],
    [/提示词修改|提示词改写/, "prompt-edit"],
    [/细节修复/, "repair"],
    [/产品精修/, "retouch"],
    [/一键复刻/, "replicate"],
    [/产品合成/, "compose"],
    [/产品迁移/, "migrate"],
    [/一键详情/, "detail"],
    [/多角度/, "angle"],
  ];
  return (
    legacy.find(([pattern]) => pattern.test(data.label ?? ""))?.[1] ??
    "generate"
  );
}
/** Capability lists describe participating tools; this predicate checks the selected action's model. */
export function operationNeedsModel(
  id: string | undefined,
  params: Record<string, unknown> = {},
): boolean {
  const operation = getOperation(id);
  return (
    operation.execution === "ai" ||
    (operation.execution === "hybrid" && params.method === "ai")
  );
}
export function supportsOperationModel(
  id: string | undefined,
  capabilities: readonly string[],
  params: Record<string, unknown> = {},
): boolean {
  const operation = getOperation(id);
  if (!operationNeedsModel(operation.id, params)) return true;
  if (["prompt-reverse", "angle-reference"].includes(operation.id))
    return capabilities.includes("vision");
  if (operation.id === "detail") return capabilities.includes("text") && capabilities.includes("vision");
  if (operation.id === "prompt-edit") return capabilities.includes("text");
  if (operation.id === "generate") return capabilities.includes("image");
  if (operation.id === "layout" || operation.id === "grid")
    return capabilities.includes("image") || capabilities.includes("edit");
  return capabilities.includes("edit");
}
export function createOperationParams(id: OperationId): OperationParams {
  return Object.fromEntries(
    getOperation(id).params.map((param) => [param.key, param.default]),
  );
}

/** Validate known fields; retain only explicit input-role AssetId/AssetIds bindings. */
export function normalizeOperationParams(
  id: OperationId,
  values: Record<string, unknown> = {},
): OperationParams {
  const definition = getOperation(id);
  const result = createOperationParams(id);
  for (const parameter of definition.params) {
    const value = values[parameter.key];
    if (parameter.type === "toggle") {
      if (typeof value === "boolean") result[parameter.key] = value;
    } else if (parameter.type === "select") {
      if (
        typeof value === "string" &&
        parameter.options.some((option) => option.value === value)
      )
        result[parameter.key] = value;
    } else if (typeof value === "number" && Number.isFinite(value))
      result[parameter.key] = Math.max(
        parameter.min,
        Math.min(
          parameter.max,
          Math.round((value - parameter.min) / parameter.step) *
            parameter.step +
            parameter.min,
        ),
      );
  }
  for (const role of definition.inputs) {
    const key = `${role.key}AssetId`;
    if (typeof values[key] === "string") result[key] = values[key] as string;
  }
  return result;
}

export type PixelSize = { width: number; height: number };
export type SizeMode = "auto" | "original" | "ratio" | "custom";
export type Resolution = "original" | "1K" | "2K" | "4K";
export type OperationSizeRequest = {
  sizeMode: SizeMode;
  ratio?: string;
  resolution?: Resolution;
  width?: number;
  height?: number;
  prompt?: string;
  reference?: PixelSize;
  defaults?: PixelSize;
};
export type OperationSize = PixelSize & {
  source:
    | "custom"
    | "original"
    | "prompt-pixels"
    | "prompt-ratio"
    | "reference"
    | "ratio"
    | "defaults";
  sourceLabel: string;
  conflict: boolean;
  warnings: string[];
};
const validSize = (size: PixelSize) =>
  [size.width, size.height].every(
    (value) => Number.isInteger(value) && value >= 1 && value <= 16384,
  );
export function parseAspectRatio(value: string): number | null {
  const match = value
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*[:：/]\s*(\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const ratio = Number(match[1]) / Number(match[2]);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}
const resolutionEdge: Record<Exclude<Resolution, "original">, number> = {
  "1K": 1024,
  "2K": 2048,
  "4K": 4096,
};
/** Resolution presets use the long edge; an explicit/custom pixel request is never silently rescaled. */
export function resolveOperationSize(
  request: OperationSizeRequest,
): OperationSize {
  const warnings: string[] = [];
  const base = request.reference ??
    request.defaults ?? { width: 1024, height: 1024 };
  const resolution = request.resolution ?? "original";
  const finish = (
    size: PixelSize,
    source: OperationSize["source"],
    sourceLabel: string,
    conflict = false,
  ): OperationSize => ({
    ...size,
    source,
    sourceLabel,
    conflict: conflict || !validSize(size),
    warnings,
  });
  const fromRatio = (
    ratio: number,
    source: OperationSize["source"],
    sourceLabel: string,
    conflict = false,
  ): OperationSize => {
    const longEdge =
      resolution === "original"
        ? Math.max(base.width, base.height)
        : resolutionEdge[resolution];
    const size =
      ratio >= 1
        ? { width: longEdge, height: Math.round(longEdge / ratio) }
        : { width: Math.round(longEdge * ratio), height: longEdge };
    return finish(size, source, sourceLabel, conflict);
  };
  if (request.sizeMode === "custom") {
    if (resolution !== "original")
      warnings.push("自定义像素优先，分辨率档位不改变尺寸。");
    return finish(
      { width: request.width ?? 0, height: request.height ?? 0 },
      "custom",
      "自定义像素",
    );
  }
  if (request.sizeMode === "original") {
    if (!request.reference) warnings.push("缺少原图，使用项目默认尺寸。");
    return finish(
      base,
      request.reference ? "original" : "defaults",
      request.reference ? "原图实际尺寸" : "项目默认",
      !request.reference,
    );
  }
  if (request.sizeMode === "ratio") {
    const ratio =
      request.ratio === "original"
        ? base.width / base.height
        : parseAspectRatio(request.ratio ?? "1:1");
    if (ratio === null) {
      warnings.push("画幅比例无效，请使用例如 1:1 或 4:5。");
      return finish(base, "ratio", "比例无效", true);
    }
    return fromRatio(
      ratio,
      "ratio",
      `画幅 ${request.ratio ?? "1:1"}${resolution === "original" ? "" : ` · ${resolution}`}`,
    );
  }
  const prompt = request.prompt ?? "";
  const pixels = [
    ...prompt.matchAll(/(\d{2,5})\s*(?:px)?\s*[xX×*＊]\s*(\d{2,5})\s*(?:px)?/g),
  ].map((match) => ({ width: Number(match[1]), height: Number(match[2]) }));
  const uniquePixels = [
    ...new Map(
      pixels.map((size) => [`${size.width}x${size.height}`, size]),
    ).values(),
  ];
  if (uniquePixels.length) {
    if (uniquePixels.length > 1)
      warnings.push("提示词包含多个不同像素尺寸，请明确输出尺寸。");
    if (resolution !== "original")
      warnings.push("提示词明确像素尺寸优先，分辨率档位不改变尺寸。");
    return finish(
      uniquePixels[0],
      "prompt-pixels",
      "提示词明确像素",
      uniquePixels.length > 1,
    );
  }
  const labeledRatios = [
    ...prompt.matchAll(
      /(?:比例|画幅|aspect\s*ratio)\s*[:：]?\s*(\d{1,3}(?:\.\d+)?)\s*[:：/]\s*(\d{1,3}(?:\.\d+)?)/gi,
    ),
  ].map((match) => Number(match[1]) / Number(match[2]));
  const bareRatios = [
    ...prompt.matchAll(
      /(?:^|[\s，,；;])((?:1:1|2:3|3:2|3:4|4:3|4:5|5:4|9:16|16:9|21:9))(?=$|[\s，,；;。])/g,
    ),
  ].map((match) => parseAspectRatio(match[1]) as number);
  const ratios = [...new Set([...labeledRatios, ...bareRatios])];
  if (ratios.length) {
    const invalid = !Number.isFinite(ratios[0]) || ratios[0] <= 0;
    if (ratios.length > 1 || invalid)
      warnings.push("提示词的画幅比例冲突或无效。");
    return invalid
      ? finish(base, "prompt-ratio", "提示词比例无效", true)
      : fromRatio(ratios[0], "prompt-ratio", "提示词画幅", ratios.length > 1);
  }
  const origin = request.reference ? "reference" : "defaults";
  const label = request.reference ? "主参考图" : "项目默认";
  if (resolution === "original") return finish(base, origin, label);
  return fromRatio(
    base.width / base.height,
    origin,
    `${label}比例 · ${resolution}`,
  );
}

export type DemoOperationResult = {
  kind: "demo";
  operation: OperationId;
  label: string;
  output: OperationDefinition["output"];
  params: OperationParams;
  modelCalled: false;
  status: "awaiting-provider";
  message: string;
};
/** AI paths return metadata only. It deliberately contains no pretend generated image URL. */
export function createDemoOperationResult(
  id: OperationId,
  params: Record<string, unknown> = {},
): DemoOperationResult {
  const operation = getOperation(id);
  return {
    kind: "demo",
    operation: id,
    label: operation.label,
    output: operation.output,
    params: normalizeOperationParams(id, params),
    modelCalled: false,
    status: "awaiting-provider",
    message: `${operation.label}参数已保存；尚未调用模型，未创建${operation.output === "text" ? "提示词" : "图片或图层"}结果。`,
  };
}
