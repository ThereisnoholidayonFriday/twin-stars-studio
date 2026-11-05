# 可选 PSD/PSB 交付

仅用户先选择导出时启用，格式为PSD、PSB或两者，范围为指定资产。图片通过独立终检后，每张当前版本须有用户确认；可集中展示逐图确认，但选风格不等于认可所有图片。图片替换或相关需求变化后旧确认失效。未选择导出时不调用拆层/源文件操作。

生成仍以完整画面为单位。源文件重建是通过图的后续交付，不把平面文件改扩展名冒充可编辑源文件。图层分组：background、product、person（如有）、pet（如有）、headline、subtitle、icon、decoration、effect、logo（按需）。主副文案为原生可改字文字层；所有实际出现且需要编辑的角色写入资产 required_layer_roles，避免遗漏或创建虚假空层。

Lovart separate_layers只提供素材、单独计费，不能假定含PSD/PSB或原生文字。额外图层素材与后处理先确认具体 max_calls，必要时同时明确费用上限，unknown费用不能当零。调用前 reserve-source-operation，返回后 record-source-operation；首次及失败/not_started都保留后处理账，不改生成预算。整图编辑/重生成仍计原生成预算，不借拆层名义规避。离线本地组装不消耗生图次数。

## 授权与绑定

Max在已有生产授权下用 `approve-source-export --file <JSON>`，沿用CLI的 project-root/expect-revision。逐图输入为：

```json
{"asset_id":"D1-A","source":{"type":"user_message","reference":"真实消息","quote":"确认这张当前图，导出PSD"},
 "scope_hash":"当前production_scope_hash","attempt_id":"当前ATT-ID","image_sha256":"当前图SHA256",
 "postprocess_budget":{"max_calls":1,"source":{"type":"user_message","reference":"真实预算消息","quote":"允许该图一次拆层"}}}
```

max_calls为0允许已准备素材的本地组装，但不能发起计费拆层。reserve-source-operation传 --asset；record-source-operation输入 call_id/status/observations/tool_result_reference，费用只写有证据的 actual_cost/cost_unit。超额、pending调用先处理，不盲重放。

## 图层清单与实际运行

清单使用 `schema:twin-stars-layers-v1`，包含asset_id、size:[W,H]、formats、required_roles、expected_copy、raster_text_removed:true、preparation_evidence及layers。文字输入来自批准文案，不取OCR猜测；清除原像素字后再建文字层，背景与遮挡缺损须实际修复。相同role连续排列，自底到顶。

```json
{"schema":"twin-stars-layers-v1","asset_id":"D1-A","size":[1200,1200],"formats":["psd"],
 "required_roles":["background","product","headline"],"expected_copy":["已批准主文案"],
 "raster_text_removed":true,"preparation_evidence":"实际检查了去字背景与主体边缘",
 "layers":[
  {"id":"bg","role":"background","type":"image","path":"background.png","x":0,"y":0},
  {"id":"product","role":"product","type":"image","path":"product.png","x":100,"y":300},
  {"id":"title","role":"headline","type":"text","text":"已批准主文案","font":"实际存在的PostScript字体名","font_size":48,"color":"202020","x":60,"y":100}
 ]}
```

image的x/y为可见像素左上角，不含透明边距；文字为基线坐标。清单是实际准备素材与坐标，不是自动识别算法。不能把完整平面图放product层并叠加假文字；查看去字、透明边缘、遮挡和完整背景。

```text
python scripts/photoshop.py layers.json --project <V6项目目录> --output <全新任务目录>
powershell -NoProfile -File scripts/run_photoshop.ps1 -JobDirectory <任务目录> -TimeoutSeconds 120
```

编译不启动Photoshop；执行器核对脚本哈希，再在本机Photoshop中新建自己的文档，保存、真实重开、改字、移动产品、隐藏人物，关闭验证副本而不覆盖原文件，恢复用户活动文档与设置。不得修改注册表或安装插件。COM不可用保留JSX与未完成说明；超时先核实结果，不重复执行。离线synthetic_test仅供测试，不算生产交付。

## 验收与交付

查看批准原图、重建composite与各格式edit-test预览；检查边缘、遮挡、字体版式、背景、无重影及合成一致性。inspection写实际reviewer_id/reviewed_at/observations、job_id、image_sha256、composite_sha256，以及 checks 中 composite_matches_approved/edges/occlusion/font_layout/no_double_text/background_complete 全部真实结论。

Max通过 `record-source-delivery --file <JSON>` 提交asset_id/job_path/inspection。校验同时要求当前用户确认、原图/需求/素材/脚本绑定、原生文件头及真实Photoshop验证；finalize只有指定源文件也通过才完成，否则可交付图片子集并列源文件未完成。图片通过与源文件通过分开，不能仅凭文件存在宣布完成。

脚本不证明分层视觉正确，不承诺恢复不存在的智能对象、矢量或被遮挡真实信息。保持原图、候选与源素材，不覆盖；输出任务目录必须全新。
