# 分级商业视觉流程 v1

新 streamlined 项目由 init 创建 `policy.commercial_workflow.version:1`，并设置 `integrated_preview_layout:"brief_vertical_stack"`，让集成代表图按实际图需计算画布比例；classic、legacy 和已有未声明项目保留旧合同。已有 commercial v1 项目缺少该布局标记时，仍沿用原十模块预览合同，不自动改尺寸或重做已通过资产。旧项目采用本版或新布局必须显式更新 policy 并记录用户来源，不能清空历史、迁移 Pro 或自动补造通过记录。`--previous-contract` 仅用于明确要求保留早期 streamlined 合同的新建项目。方案/Prompt请求不启动生产。

## 必经选择与视觉大纲

先读图需中项目/逐图等级并记录原文及位置；缺失、混合或不可读时明确说明。再向用户询问采用文档等级还是改为 S/L1、A/L2、B/L3、C/L4 中一个项目统一等级。不能自行升降或以普通自动授权代替等级选择。同期分批询问 Lovart/内置路径、单图/集成代表图、是否生成移动端（默认否）、是否导出源文件（默认否、选择格式和图片范围）。已确认且未变不重复询问；路径/等级等改变须更新当前确认，历史调用不清零。

| 等级 | 目标 | 最低成品分 | 每逻辑资产调用上限 |
|---|---|---:|---:|
| S/L1 | 高质量、多创意、大师级方案 | 98 | 4 |
| A/L2 | 中上质量、大师级方案 | 85 | 3 |
| B/L3、C/L4 | 一般质量，效率与快速优先 | 75 | 2 |

维护一份资产任务表，不新增重复报告。艺术方向使用三案 D1/D2/D3；每对在核心表达、构图组织、摄影/表现方式至少两方面明显不同。大纲列出构图、色调、灯光材质、文字层级、套图节奏及产品/人物保护项。先展示并取得当前大纲确认，再生成代表图；实际样图由用户选择方向。固定品牌色或代言人可以共享，不以换色冒充三案。代码仅核对记录差异，实际差异仍须看图。

政策字段与确认示例（真实项目替换示例用户来源，不能直接复制为授权）：

```json
{"commercial_workflow": {
  "version": 1,
  "integrated_preview_layout":"brief_vertical_stack",
  "document_grades": [{"grade":"S","path":"inputs/brief.pdf","locator":"第2页","quote":"S级（L1）"}],
  "grade":"A", "generation_route":"lovart", "sample_mode":"integrated_set",
  "mobile_enabled":false,
  "source_export":{"enabled":false,"formats":[],"asset_ids":[]},
  "confirmation":{
    "source":{"type":"user_message","reference":"真实消息标识","quote":"真实用户选择原文"},
    "choices":{"grade":"A","generation_route":"lovart","sample_mode":"integrated_set","mobile_enabled":false,"source_export":{"enabled":false,"formats":[],"asset_ids":[]}}
  }
}}
```

没有文档等级时 document_grades 为空并写 `document_grade_gap:missing/no_document/unreadable`。每条文档等级是材料信息，确认 source 只能是真实用户消息。确认绑定当前 choices；不能改选择而沿用旧确认。source_export 启用时填写 psd/psb（或两者）和资产 ID；最终仅处理选定成品与该范围的交集。

方向沿用现有 schema，并补 `set_rhythm`、`protected_items`。在 directions 控制顶层写 `outline_confirmation:{source:真实用户来源,directions_sha256:...}`；摘要由本地 `commercial_rules.direction_fingerprint(directions列表)` 计算，不手填假哈希。该确认仅用于锁定大纲，不代替用户选择实际样图。用户修改方案后只处理真实依赖。

## 两种代表图

- `single`：每方向恰好一个 `sample_role:hero`，同一核心任务、目标规格和真实文案；通过且满足成品要求可复用。
- `integrated_set`：每方向恰好一个 `sample_role:integrated_preview`，共3张总览；`deliverable:false`。每张总览按同一图需范围表现整套图片，数量、次序和内容来自图需，不限定功能、材质、海报、认证等分类。风格板不能计作其中各张图片的独立成品。正式资产独立 ID/预算，选方向后分别制作和审核。

### 按图需纵向集成（新项目默认）

`policy.commercial_workflow.integrated_preview_layout:"brief_vertical_stack"` 时，从当前确认的图需读取实际图片张数及顺序，逐张建立 `preview_modules`。同规格要求多张时按张展开，不用一个模块代替多张。每项填写唯一 `module_id`（名称不限定）、正整数 `width/height`、具体画面 `expression`，以及 `source:{"status":"supplied","reference":"具体图需位置"}`；可选 `aspect_ratio` 必须与该项宽高一致。没有尺寸时先查现有材料补齐，仍缺失则列出具体缺口并取得尺寸后再生成，不猜尺寸或以固定模板替代。

设图需按顺序为 A1…An，画布计算为：

`W = A1.width`，`H = A1.height + A2.height + … + An.height`，生成比例为 `W:H`。

采用第一张图的宽度，不取最大宽度或平均宽度；高度直接按各图原始高度相加。即使各图宽度不同，也不先按统一宽度缩放各图高度。纵向顺序及各段高度关系按图需展开；不追加模板模块或额外画布高度。总览的 `width/height` 可以共同等比缩放，以适应实际生图尺寸，但必须精确保留计算比例；原始 `preview_modules` 尺寸和顺序不随之改写。正式图片仍各自遵循图需原始规格。

例如图需依次为 1600×1600、1464×600、1464×900，画布为 1600×3100，比例 16:31；总览记录可以使用等比例的 800×1550。以下仅展示尺寸映射结构，实际项目须填自己的图需位置和画面内容：

```json
{"width":800,"height":1550,"aspect_ratio":"16:31",
 "preview_modules":[
   {"module_id":"A1","width":1600,"height":1600,"expression":"图需第一张的画面表达","source":{"status":"supplied","reference":"图需第1项：1600×1600，共1张"}},
   {"module_id":"A2","width":1464,"height":600,"expression":"图需第二张的画面表达","source":{"status":"supplied","reference":"图需第2项：1464×600，共1张"}},
   {"module_id":"A3","width":1464,"height":900,"expression":"图需第三张的画面表达","source":{"status":"supplied","reference":"图需第3项：1464×900，共1张"}}
 ]}
```

完整 Prompt 写明实际张数、逐段内容/顺序/尺寸、总宽高及计算比例；按当前生图接口传入其真实支持的对应规格。工具不支持该比例时说明实际限制和可选处理，只在需要改变当前要求时请用户决定；不伪造支持、不默默回退 4:5、不通过强裁切核心内容掩盖冲突。小模块不可据总览声称逐字、细节或最终尺寸已验收。

### 既有十模块合同（仅限无新布局标记的旧项目）

已有 commercial v1 policy 缺少 `integrated_preview_layout` 时，保留原 4:5 总览画布，`preview_modules` 仍按以下次序填写 `module_id/aspect_ratio/expression/source`。仅明确采用新布局后才切换为上述图需计算；保留历史与有效确认，只更新受改变影响的范围。

| module_id | 内容 | 比例 |
|---|---|---|
| function | 产品功能 | 1:1 |
| material_detail | 材质特写 | 1:1 |
| material_exploded | 材质爆炸 | 1:1 |
| main_adjustment | 调节说明 | 1:1 |
| main_comparison | 产品对比 | 1:1 |
| poster | A+大海报 | 5:4 |
| dimensions | 尺寸 | 21:9 |
| certification | 认证 | 21:9 |
| aplus_adjustment | 调节说明 | 21:9 |
| aplus_comparison | 产品对比 | 21:9 |

该旧合同的 source 写对象 status:supplied/missing/inapplicable 和 reference:具体文档位置或缺口。缺资料或不适用时 source 标明具体缺口，先提出替代，写 `replacement` 和真实用户 `replacement_confirmation`；未经确认不生成该板，不编造事实。旧预览模板比例固定，正式资产遵循确认图需与平台规格；提前在大纲说明差异，不能通过强裁切核心内容掩盖冲突。该固定模块表与替代机制不用于新布局。

普通自动执行授权不代替上述选择/大纲/实际样图方向选择。用户明确跳过样图仍走现有 workflow_overrides 路径，不制造样图通过；不改变默认等级确认或预算。不强制 XMind；有用户提供文件时读取其正文、关系、备注和嵌图并映射真实要求。

## Lovart 与内置路径

先核对实际 MCP 可用性。用户选择 Lovart 后通过 list_models/describe_model 核实 `vertex/nano-banana-2-1`、`params:{resolution:"2K"}` 及按图需计算的实际目标比例；每次 `n:1`。不调整用户未要求的其他模型/推理参数。以当前接口返回为准核对目标比例能否使用，不将任意长图比例视为已支持，也不凭2K档位猜测每种比例的像素尺寸。内置路径同样核对其实际可用规格。

读取 get_credits 的当前额度与 concurrency_limit；提交不能超过并发上限。外部/本地参考先按 upload_asset 实际接口托管，复用实际 project_id；产品/人物参考记录角色和身份，不能依赖未暴露的产品组/模特组 API。固定人物身份使用批准参考及其当前工具接口。内置工具沿用自己的参考规范，不猜底层模型。失败不自动改工具，未知状态不重复提交。

实际看图使用 get_task(include_images:true)，多任务按工具规则聚合；等待并发槽用 get_task_status，遵循当前工具对展示/轮询的要求。jev仅辅助，不能代替独立评分。修图前先看当前图，edit_image 使用当前真实 schema（目前首张 `images` 为被编辑图），Prompt写完整改动与保护项。路径失败保留 Prompt、实际错误和可完成范围。

V6 preflight 用 `execution_engine:lovart` 或 `codex_builtin`。Lovart加 `model:"vertex/nano-banana-2-1",resolution:"2K"`，其他预检证据与尺寸约束沿用生产合同。reserve-attempt 绑定所选 engine；record-attempt 仍要求真实 tool_run_id（可为实际调用结果引用），不得伪造缺失 task ID。Lovart结果额外登记：

```json
{"engine":"lovart","status":"candidate","tool_run_id":"真实工具结果引用",
 "image_path":"production/asset.png","native_path":"production/native.png",
 "lovart_result":{"project_id":"实际项目ID","task_id":"仅在返回时填写","artifact_id":"实际制品ID",
 "model":"vertex/nano-banana-2-1","resolution":"2K","status":"completed","url":"实际原图URL"}}
```

task_id、artifact_id、tool_result_reference 至少一个真实引用；pending/unknown保持 reserved。失败/审核拒绝如实登记。原生及最终文件尺寸/哈希由文件核验；尺寸适配仍保护产品、文字、焦点，未经许可不放大。每图完整中文Prompt，保留指定图内语言；共同风格、产品/人物、图标、比例及禁止项逐图展开，不依赖旧对话。

## 独立评分与修复

选定范围批量完成后组织一次独立审核 Agent，会话不参与制作。输入实际图片、原始需求、产品资料、已确认视觉标准及等级；不提供制作方评分、解释或推荐。逐图检查产品、人物、宠物、场景的崩坏/变形/比例/接触/遮挡，文字、排版、构图、视觉与尺寸；同轮观察整套的一致性、重复、节奏、顺序及缺项。独立能力不可用保持待审，不以主Agent或Lovart分数冒充通过。

`quality_score` 固定五维：product_requirements 25、physical_logic 20、typography 20、composition_expression 25、image_quality 10。每维 `score/observations`，有扣分写 deduction_reason；`total` 等于相加、`grade` 为当前项目等级。每张成品达标且所有硬门槛通过；高总分不能抵消产品/文字/物理/尺寸错误。记录真实审核人/运行/时间和当前文件哈希。评分是有依据的模型判断，不是客观商业效果保证。方向控制的1–10强度数值不是评分。

代表图creator_self只验证可见范围和风格选择，不能替代最终独立审核；集成板不据小模块建立正式图的评分或审核。返修沿用所选路径，记录具体缺陷、改动、保护项，只重查变化和真实依赖。旧记录不贴到新图；预算耗尽先说明缺陷并申请明确额外次数，不自行降级或扩增。V6预占/失败/not_started均计次；Pro仅实际发起计次，未知调用占位待核实。跨阶段/路径/别名共享原逻辑资产计数。

源文件交付另读 [source-delivery.md](source-delivery.md)。移动端只有用户选择后才增加真实用途、尺寸、预算；手机可读性预览不等于生成移动端资产。
