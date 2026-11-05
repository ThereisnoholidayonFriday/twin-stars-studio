# V6 运行时与检查

优先使用 Codex 工作区依赖解析器提供的运行时。读取当前 `twin_stars.py v6 --help` 与商业校验器 `--help`，按实际 schema 调用；旧入口保留用于相应旧项目。不要另写等价门禁或手改状态。

生图前确认内置工具的实际能力、引用权限、目标比例/尺寸、图像读取和输出路径；OCR 依赖在实际独立终检需要时确认。streamlined 样图使用实际目视自检，不为未使用的 OCR 提前阻塞样张。Word/PDF只在交付需要时加载相应运行时，不为普通生图建立无关依赖。

将能力检查记录绑定为 `preflight`，由 `reserve-attempt` 在耗用额度前核验真实证据文件与 SHA、引用输入、批准目标、原生尺寸和适配风险。原生尺寸未知只允许明确列出的批准样张探测，实样后更新预检；正式批量不可沿用未知尺寸。裁切保护计划和预估放大通过不代表最终图已通过，最终文件仍须检查。

## OCR执行

使用 [OCR区域模板](ocr-regions-v6.template.json) 记录 `asset_id`、`visible_copy_ids` 和当前策略中的置信度阈值。每个批准文案的出现次数对应不同的真实区域：`copy_id`、原图整数像素 `bbox:[x1,y1,x2,y2]`、与批准文案一致的 `language`、实际本机模型 `ocr_language`（例如 `chi_sim` 或 `eng`）。`word_separator` 默认空格，中文按实际排版可设空串；区域 `psm` 默认6，全图默认11。全图语言可取区域语言并集；无文案项目也须显式指定全图语言来检查意外文字。

原生本机 Tesseract：

```text
python skills/visual-qa-delivery/scripts/run_ocr.py --image <CANDIDATE> --regions <REGIONS_JSON> --copy-master <AUTHORIZED_COPY_JSON> --output <OCR_JSON> --engine-path <LOCAL_TESSERACT>
```

省略 `--engine-path` 时查找本机 PATH。可显式选择已经安装的离线 tesseract.js 与字库：

```text
python skills/visual-qa-delivery/scripts/run_ocr.py --image <CANDIDATE> --regions <REGIONS_JSON> --copy-master <AUTHORIZED_COPY_JSON> --output <OCR_JSON> --node <LOCAL_NODE> --js-module <LOCAL_TESSERACT_JS_DIR> --tessdata <LOCAL_TRAINEDDATA_DIR>
```

JS参数不能与 `--engine-path` 同用；适配器禁止自动下载，不安装依赖或修改全局设置。缺少引擎或所需语言模型时如实报告 `unavailable`。

`pass` 退出0，`needs_review` 退出1，`unavailable` 退出2。报告保留图片SHA、实际引擎/调用、原始TSV和文本、识别文字、置信度、词框、分区与全图结果，可作为单图评审的 `ocr` 记录。自动通过只证明这次检测符合条件，不替代整张图片的独立评审。

低置信度、区域与全图不一致、可疑额外文字进入真实逐字复核。按 QA 契约添加 `manual_review`，绑定当前图SHA、reviewer、时间、`observed_copy`、`extra_text`及图像观察；裁决成立后明确最终 `status:pass`，原始检测数据原样保留。不可用状态不能这样冒充OCR完成。字体/Logo严格复现提前样张实测。

## 图像评审与恢复

读取可用的真实图片，再调用独立评审。评审包不含创作者评分/推荐；保持图片、证据和观察记录的版本绑定。不存在独立评审能力时不能自动写通过。

运行 `v6 validate` 检查绑定、阶段和授权，`v6 status` 查看恢复点。每次写入传最新 revision，由状态写入锁与原子提交保护。并发冲突读取新状态后重新判断，不能覆盖旧状态。
