# 手机排版实验报告（验收第 5 条：375px 布局）

> 实验：5 个并行 agent 会话，各自独立探索一种 375px 手机排版策略，
> 通过共享 `notes.txt`（仓库外，追加式）互相学习；每个会话至少借用他
> 会话一个想法。模型判断用 DeepSeek（原方案 Jev/typesafe.ai 国内无法注册，
> 替换并全程记录；每次模型判断写入 plan-cache.json，同板版本只付一次费）。
> 本报告 + `notes.txt` 原样副本 + `shots/` 截图为该条验收交付物。

## 1. 实验设置

- 视口 375px（iPhone SE/12 mini 逻辑宽度），三块测试板覆盖三种典型内容：
  - **article**：流程图（①→④带"产出"标签的前向链）+ "不达标"回环箭头 + 尾段 + 补充便签
  - **codewalk**：完整代码块 + 解释 + 三步链（"进入循环"/"n 次后"标签）+ 输出段 + 便签
  - **brainstorm**：无编号的三张两行框 + 全相同标签"可组合"的互连箭头 + • 列表 + 便签（并列分组，不是流程）
- 统一接口：`run(items, ctx) → { kind: "canvas", items }`（画布，带坐标）或
  `{ kind: "reading", blocks }`（阅读块序列）。
- 截图：Playwright + msedge headless，`shoot.mjs` 渲染 5 策略 × 3 板 = 15 张
  （`shots/sN-板名.png`）。
- 验证方式（三层）：各会话截图亲看、S1 的几何断言脚本（字段完整性 / 超视口 /
  两两重叠 > 2px / 箭头穿框采样，三块板全 CLEAN）、终审抽查 7/15 张。

## 2. 五个策略

| 会话 | 策略 | 模型参与 | 输出形态 | 一句话 |
|---|---|---|---|---|
| S1 | model-roles | 整板一次问每条目 role+importance，缓存后零调用，坏答案逐条退启发式 | canvas | 模型判角色，角色定排版：step 合成步骤卡、parallel 两列网格、supplement 缩脚注 |
| S2 | model-template | 模型从 3 个排版模板里选 + 补参数 | canvas | 模型当"选模板的人"，规则实现模板 |
| S3 | reading-view | 无（纯代码线性化） | reading | 箭头链→编号步骤、回环→"↩ 回到第 N 步"便签、并列组→【组名】卡 |
| S4 | model-order | 模型给全部条目排阅读顺序 + 层级 0/1/2 | canvas | 模型管顺序与层级，缩进+字号表达层级 |
| S5 | rules-baseline | 无（对照组） | canvas | 纯规则：连续框=链、无数字+同标签+无回环=并列、回环→文字行 |

## 3. 截图网格（策略 × 板）

| 策略 | article | codewalk | brainstorm |
|---|---|---|---|
| S1 model-roles | [s1-article](shots/s1-article.png) | [s1-codewalk](shots/s1-codewalk.png) | [s1-brainstorm](shots/s1-brainstorm.png) |
| S2 model-template | [s2-article](shots/s2-article.png) | [s2-codewalk](shots/s2-codewalk.png) | [s2-brainstorm](shots/s2-brainstorm.png) |
| S3 reading-view | [s3-article](shots/s3-article.png) | [s3-codewalk](shots/s3-codewalk.png) | [s3-brainstorm](shots/s3-brainstorm.png) |
| S4 model-order | [s4-article](shots/s4-article.png) | [s4-codewalk](shots/s4-codewalk.png) | [s4-brainstorm](shots/s4-brainstorm.png) |
| S5 rules-baseline | [s5-article](shots/s5-article.png) | [s5-codewalk](shots/s5-codewalk.png) | [s5-brainstorm](shots/s5-brainstorm.png) |

## 4. 质量结论

**五个策略在三块板上全部达标：零截断、零重叠、零箭头穿框。**
四个画布策略（S1/S2/S4/S5）在这个硬指标上打平——难点不在排版执行，
在语义判别（这串框是流程还是并列？这段是正文还是脚注？）。
S3 阅读页形态读感最佳（纯线性、蓝色圆序号、回环变黄便签），
但输出不是画布、不可在白板上交互编辑，属于"阅读/导出"模式而非"画布"模式。

## 5. 借用网络（notes.txt 里的 `borrowed S#N:` 标记）

| 会话 | 借用数 | 借了什么 |
|---|---|---|
| S1 | 3 | S3#1 list 前缀↔框子行判分组（进启发式兜底）；S3#2 步骤链上提到代码前当流程预览；S2#2 横向箭头 label 落线中点上方不压线 |
| S2 | 2 | S4#1 props.label 画在线中点压字的坑（促成其横向箭头方案）；S5#2（间接）两列 brainstorm 同路 |
| S3 | 1 | S5#2 无 list 时的并列兜底判据（补借用轮，见 notes.txt S3#4） |
| S4 | 5 | S2#1 纵排略平观察；S5#2 同标签=并列判据；S1#1 ⇄合并行+奇数跨全宽；S5#1 label 11→13px；S2#3 冒烟断言思路 |
| S5 | 3 | S4#1 块高余量+--only 小写坑；S2#1 纵排略平观察；S1#1 奇数末框跨全宽 |

被借最多的想法：S2#1（"三卡纵排略平"观察，2 次被借）、S1#1（⇄ 合并行+跨全宽，2 次）、
S4#1（标签压线坑，2 次）、S5#2（同标签=并列判据，2 次直接借用）。
没有纯输出会话：阅读页的 S3 贡献了被 S1 采纳的 S3#1/S3#2，纯规则的 S5 贡献了判据 S5#2。

## 6. 五会话共同发现（渲染器硬约束下的收敛解法）

1. **渲染器只画箭头首末两点连线**：折线/绕行箭头会被拉直穿框 →
   全部五个会话独立收敛到"回环/跨步箭头 → `↩ label：回到第 N 步` 文字行"。
2. **箭头标签画在线中点、11px 且压线**：要么接受短标签（S1，接口要求 label
   留在 props.label），要么清空 props.label 自生成 13–15px 文本放线右侧/上方
   （S4/S5），并列两列想留真箭头就得把列缝加宽到 44–49px。
3. **语义判别是分工点**：模型（S1/S4）做角色/顺序判断泛化更好；
   纯规则（S5 的"无数字+同标签+无回环"、S3 的"list 前缀↔框子行"）在测试板上
   同样够用，但判据各自只覆盖一种板型。
4. 工程坑共享：`shoot.mjs --only` 大小写敏感（S4 先记，S3 并行踩到）。

## 7. 推荐与理由

**推荐产品落地：S1（model-roles）为主 + S5（rules-baseline）为无 Key 兜底；
纯"看"场景可加 S3 阅读页作为导出/分享模式（其两个核心想法已被 S1 吸收）。**

理由：

1. **硬指标打平时，比泛化**。三块测试板上四个画布策略质量相同，但 S5 的并列
   判据需要"无数字+同标签+无回环"三条件同时成立，S3 的判据绑定"有 list 且前缀
   能对上"——各只覆盖一种板型；S1 让模型判断 role（step/parallel/code/output/
   supplement + importance 1–5），对没见过的板（混合重要性、该沉底的便签、
   代码 vs 输出）泛化最好。
2. **成本可控**：S1 整板一次 modelAsk、答案按板版本缓存（`S1:roles:<board>:v1`），
   后续零调用；无 Key/坏 JSON 时逐条退启发式——兜底路径恰好就是 S5 式规则。
   "S1 主 + S5 兜底"其实是同一个策略的两级实现。
3. **S3 的价值在"读"不在"画"**：阅读页线性读感最佳，但白板是交互画布，
   canvas kind 才是产品本体；S3 的两个可迁移想法（步骤预览上提到代码前、
   list 并入组卡）已经通过借用进入 S1，不需要整体保留一个 reading 分支——
   除非产品要加"手机分享只读链接"功能，那时 S3 直接可用。
4. **不推荐 S2/S4 为首选的原因**：S2 模板三选一的表达上限低于 S1 的逐条角色；
   S4 的层级靠缩进+字号，渲染器不吃颜色属性，层次感弱于 S1 的
   步骤卡/深色输出块/脚注分区；两者质量达标但语义分辨率都不如 S1。

## 8. 交付物清单

- `phone-lab/REPORT.md` — 本报告
- `phone-lab/notes.txt` — 五会话共享笔记原样副本（一字未改；原件在仓库外
  `C:\Users\alexbi\ai-builder\phone-lab\notes.txt`，会话直接追加）
- `phone-lab/shots/` — 15 张截图（5 策略 × 3 板）
- `phone-lab/strategies/s1–s5` — 五个策略实现（.mjs，统一接口）
- `phone-lab/{shared,model,boards,shoot}.mjs` — 实验基建（排版引擎/模型缓存/测试板/截图）
