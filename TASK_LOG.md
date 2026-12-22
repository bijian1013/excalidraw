# TASK_LOG — AI Builder Lesson 2

**项目**：给白板做自己的 MCP（写板书、写代码、跑代码、发布）
**学员**：bijian1013 · **代码 Agent**：Claude Code
**时间**：2026-12-13 起 · **状态**：进行中

线上地址：https://bijian.builder.openlabs.live/（同域名下 `/api/mcp`、`/api/board`）
Lesson 1 的记录见 GitHub 上的旧 TASK_LOG.md（本地副本将在同步时合并）。

---

## 阶段 1（Day 1–2，12-13）：白板数据模型 + 带密钥的 MCP 服务器 + 部署 ✅

### 出题（先审后做，学员批准）

> 目标：白板旁加 MCP 服务器 /api/mcp；工具 board_read/board_write/board_layout，操作有类型条目。
> 背景：L1 的 Excalidraw fork，部署在 Cloudflare Workers；白板数据放 Durable Object（Upstash 替代）；浏览器轮询 /api/board，用 convertToExcalidrawElements 画，只替换 mcp_ 前缀元素。
> 约束：Bearer 密钥（否则 401）；密钥只放环境变量；模型不给坐标，排版由代码算。
> 验收：AI 客户端加条目并排版 → 2 秒内出现在线上白板，互不重叠，手画的东西不动。

### Agent 做了什么

- **新文件**：`worker/layout.ts`（排版引擎：文字宽度启发式测量 + document/grid/flow 三模式 + 箭头边缘锚定，纯函数）、`worker/board-store.ts`（BoardStore Durable Object，SQLite 存条目+版本+模式）、`worker/mcp.ts`（鉴权 + 5 个工具 + /api/board 公开读）、`worker/env.ts`、`worker/cloudflare.d.ts`、`excalidraw-app/components/McpBoardSync.tsx`（1 秒轮询 + 骨架转换 + mcp_ 元素所有权替换 + 孤儿标签清理 + setViewport 滚动）
- **改动**：`worker/index.ts`（路由分发，/api/sandbox 未动）、`wrangler.jsonc`（durable_objects + migrations + observability + compat_date 2026-10-01）、`App.tsx`（挂载 McpBoardSync）、`package.json`（+@modelcontextprotocol/sdk 1.32.2、+zod 4.6.7）、`CLAUDE.md`（规则 10–16）

### 学员怎么验证的

1. 本地 wrangler dev（PowerShell）curl 冒烟：/api/board ✓、无/错钥匙 401 ✓、initialize ✓、tools/list 5 个 ✓、board_write 7 条目自动排版 ✓、grid 切换 ✓、board_read ✓、board_clear ✓
2. 部署（`wrangler secret put MCP_KEY` + `npx wrangler deploy`）后线上重复全部测试 ✓
3. **真 agent 端到端**：MCP 加进 Claude Code（user scope），headless 会话 board_read 读懂白板结构 ✓，board_write 添加 note1 便签 ✓（原 7 条目未动、排版未变）
4. 学员浏览器目视：内容渲染 ✓、手画内容保留 ✓
5. 排版切换演示：document → grid → flow 在浏览器实时变化 ✓

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 1 | 本地 wrangler dev 报 compat date 不支持 | 本地 workerd 只到 2026-10-19；compat_date 降到 2026-10-01（无需更新特性） |
| 2 | MCP 报 headersSent undefined | 用错传输层：streamableHttp.js 是 Express 版；换成 **webStandardStreamableHttp.js**（作业 §13 的 web-standard transport），enableJsonResponse: true |
| 3 | curl 测 401 后报 Not Acceptable | MCP 客户端必须带 `accept: application/json, text/event-stream`（协议要求，真实客户端自动带） |
| 4 | 中文写入变乱码 | Windows curl.exe 命令行参数 GBK 编码问题（测试工具问题）；`--data-binary @file.json` 绕过；服务端 UTF-8 无问题（Claude Code 写入的中文完美） |
| 5 | build 报 scrollToContent 不存在 | 该 fork 无此 API；改用 `setViewport({target, fit, animation, offsets})` |

### 密钥管理

- `MCP_KEY`：Workers secret（生产）+ `.dev.vars`（本地，git-ignored）+ `~/ai-builder/mcp-key.txt`（本机备忘）+ Claude Code user config（本机）
- 全程未进 Git、未进前端 bundle、未进聊天

---

## 阶段 2（Day 3–4，12-13）：白板上的 agent 对话框 ✅（验收第 1 条通过）

### 出题（先审后做，学员批准）

> 目标：白板加 agent 对话框：/api/chat 作为 MCP 客户端 + DeepSeek 循环；前端聊天面板。
> 约束：CHAT_PASSWORD 默认关门；模型 key 只在服务端；浏览器只发 user/assistant 文本；循环上限 12 步；返回调用了哪些工具。
> 验收（作业第 1 条）：输入「把 agent 的三个部件写到白板上并排好版」→ 20 秒左右出现标题、文字、方框箭头，互不重叠，对话框显示调用的工具。

### Agent 做了什么

- **新文件**：`worker/auth.ts`（定长时间比较，mcp.ts 与 chat.ts 共用）、`worker/mcp-client.ts`（迷你 MCP 客户端，可注入 dispatcher）、`worker/chat.ts`（/api/chat：口令验证 + DeepSeek 工具循环，系统提示词服务端拼装）、`excalidraw-app/components/ChatBox.tsx`（右下角聊天面板：口令存 localStorage、工具标签、401 自动重询口令）
- **改动**：`worker/index.ts`（/api/chat 路由）、`worker/env.ts`（CHAT_PASSWORD、DEEPSEEK_API_KEY）、`worker/mcp.ts`（复用 auth.ts）
- **密钥**：DEEPSEEK_API_KEY、CHAT_PASSWORD 由学员亲手 `wrangler secret put`（全程不进聊天/Git/前端）

### 学员怎么验证的

1. curl 安全测试：无口令 401、错口令 401、GET 405、伪装 system 角色被剥掉 ✓
2. 浏览器实测：输入「画一个方框，内容是 AI学习」→ 立即上板 ✓
3. **验收原文测试**：「把 agent 的三个部件写到白板上并排好版」→ 12 个条目（3 标题+1 正文+4 方框+1 列表+3 箭头）✓，程序化重叠检查零重叠 ✓，模型先 board_read 保留了已有内容、含 m3→m1「更新上下文」回环箭头 ✓，对话框显示工具调用 ✓

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 6 | /api/chat 自访 /api/mcp 报 404 non-JSON | **Worker 无法 fetch 自己被转发后的公网地址**（workers.dev 自访被拦）。改为进程内直呼：McpClient 注入 dispatcher = `(req) => handleMcp(req, env)`，同一扇门（鉴权/工具/未来 hooks 全生效）且更快 |

---

## 阶段 3（Day 5–7 提前开工，12-13）：代码工具（Items 3–4）

### 出题（先审后做，学员批准）

> 目标：editor_setup（复用 L1 状态机 + tmux + 终端设置）/ code_write（base64 + 路径校验）/ code_open（VSCODE_IPC_HOOK_CLI + --reuse-window）/ code_run（脚本 + tmux send-keys + tee 日志 + 退出码文件 + 轮询）。
> 验收（作业 3、4 条）：「写一个 fib.py」文件出现且打开；「运行它」终端实时显示，agent 报退出码和输出。

### 已验证（服务器侧，全部通过）

- editor_setup → phase ready，previewUrl 签发，终端 profile=tmux main ✓
- code_write fib.py（130 字节）✓；**路径穿越攻击 `../../etc/evil` 被拒绝** ✓
- code_run "python3 fib.py" → **exitCode 0 + 完整输出**（0 0 … 9 34）✓
- code_run 失败命令 → exitCode 1 + traceback ✓（退出码传播正确）
- code_open 无浏览器窗口时返回友好指引 ✓

### 视觉验收（第 3、4 条的"看得见"部分）——待可直连环境

第 1 课同款问题：国内 → 预览代理（daytonaproxy01.net）拉 workbench.js 仅约 13KB/s，浏览器报 "The editor failed to load"。机器/代理健康（服务器侧已证明）。方案：与 L1 相同——可直连机器验收 + 录屏。机器已停（额度纪律），文件保留，editor_setup 可快速热身。

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 7 | editor_setup 误报 "tmux installation failed" | `command -v tmux && echo yes` 会同时输出路径和 yes，比较永不相等；改成 `command -v tmux >/dev/null 2>&1 && echo yes` |
| 8 | code_run 找不到文件 | tmux 会话默认 cwd 是 $HOME；run 脚本开头 `cd $HOME/project` |

---

### 待办（不阻塞）

- GitHub 同步（通道问题，任务 #11）
- 第 3、4 条视觉验收：可直连机器 + 录屏（与 L1 同方案）

---

## 阶段 4（Day 8–9，12-15）：hooks + 夜间 routine ✅（验收第 6 条通过）

### 出题（先审后做，学员批准）

> 目标：A. 服务端 hooks——code_run 前查容器 CPU（cgroup v2，非宿主机）忙则拒绝并说明原因；每次调用记账；machine_status / runs_recent 工具。B. GitHub Actions 每晚 23:00（北京）+ 手动触发 → 作为 MCP 客户端调 runs_recent → 数字代码算、DeepSeek 只写文字 → 提交 reports/YYYY-MM-DD.md。
> 验收：CPU 忙拒绝、每调用有记录、一次成功 Actions 运行 + 一份提交的日报。

### Agent 做了什么

- **新文件**：`worker/hooks.ts`（makeHooked 包装全部 11 个工具：before-hook CPU 门禁、after-hook 日志）、`worker/run-store.ts`（RunStore Durable Object，migration v2）、`scripts/daily-report.mjs`（数字代码算、DeepSeek 只写 prose、北京日窗口）、`.github/workflows/daily-report.yml`（cron 0 15 * * * UTC + workflow_dispatch + contents:write）
- **改动**：mcp.ts / code-tools.ts（handlers 全部套 hooks、客户端识别：x-mcp-client 头 / user-agent 嗅探，chat 标记 "chat"、夜间 routine 标记 "nightly"）、chat.ts、env.ts、index.ts、wrangler.jsonc（RUN_STORE + migration v2）
- 学员亲手做的部分：网页创建 workflow 文件、设置 3 个仓库 Secrets（MCP_URL / MCP_KEY / DEEPSEEK_API_KEY）、手动触发

### 学员怎么验证的（全链路）

1. 调用日志：runs_recent 正确记录 board_read / machine_status（工具、客户端、耗时）✓
2. **CPU 门禁（作业原文测法）**：空闲 0.5% → code_run 正常 → 两个 `yes` 死循环 → CPU 100.8% → code_run **被拒**（原因：容器 CPU 忙碌）→ 杀掉 yes → 0.5% → code_run 恢复正常（exit 0）✓
3. 长命令不死等：yes 循环返回 finished:false + runId ✓
4. **Actions 端到端**：run 49538118799 = success，`reports/2026-12-15.md` 自动提交（13 次调用、1 次门禁拒绝；DeepSeek 正确解读为"保护性拒绝"并分析了时间线）✓

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 9 | API 推 workflow 文件 403 | GitHub 要求 PAT 有 Workflows 权限才能推 .github/workflows/*；其余 25 个代码文件走 API 推送（62d4b0f0c2），workflow 文件由学员用网页账号创建 |
| 10 | tmux 会话里 yes 循环让 run 脚本挂起 | 后台进程继承了 stderr 管道，tee 不结束→.exit 不出现→按设计返回 finished:false + runId（符合作业"超时不死等"要求） |

### 待办

- 第 3、4 条视觉验收：可直连机器 + 录屏（与 L1 同方案，指南在 `D:\AI Study\第二次课\第3-4条视觉验收指南.md`）
- Day 12：字体双 agent；Day 13：插件市场 + 同学安装

---

## 阶段 5（Day 10–11，12-15）：手机排版五会话并行 ✅（验收第 5 条通过）

### 出题（先审后做，学员批准）

> 目标：375px 手机布局——5 个并行 agent 会话各探一种策略，共享仓库外 notes.txt 追加式协作，每会话至少借用他会话一个想法；Jev（typesafe.ai）国内注册不了 → **DeepSeek 替换**（全程记录）。交付物：策略 + 截图网格（策略×板）+ 推荐与理由 + notes.txt 原样。

### 实验基建（先搭）

`phone-lab/`：`shared.mjs`（layout.ts esbuild 打包，换行测量/CJK 宽度）、`model.mjs`（modelAsk + plan-cache.json，同板版本只付一次模型费）、`boards.mjs`（article/codewalk/brainstorm 三块测试板，覆盖流程+回环 / 代码讲解 / 并列分组）、`shoot.mjs`（Playwright + msedge headless 375px 截图 + 自带渲染器）。统一策略接口 `run(items, ctx) → {kind:"canvas", items} | {kind:"reading", blocks}`。

### 五个会话（并行，各自独立写完三轮迭代）

| 会话 | 策略 | 借用 | 最终质量 |
|---|---|---|---|
| S1 | 模型判角色（role+importance，缓存后零调用） | 3 条（S3#1/S3#2/S2#2） | 三板 CLEAN + 几何断言脚本 |
| S2 | 模型选排版模板 | 2 条（S4#1/S5#2） | 三板 CLEAN |
| S3 | 阅读页（纯代码线性化，reading 块） | 1 条（S5#2，补借用轮） | 三板 CLEAN |
| S4 | 模型排序+层级 | 5 条（S2#1/S5#2/S1#1/S5#1/S2#3） | 三板 CLEAN + 冒烟断言 |
| S5 | 纯规则基线（对照组） | 3 条（S4#1/S2#1/S1#1） | 三板 CLEAN |

S3 首轮 result 自认"无实质借用"（不满足作业要求）→ 追加一轮让它借 S5#2 判据做无 list 兜底，S3#4 + result 更正，三板零回归。**五会话均满足：findings + result + ≥1 次真实借用。**

### 质量结论与推荐

- 五策略三板全部：零截断、零重叠、零箭头穿框（会话自验 + S1 几何断言 + 终审亲看 7/15 张）。
- 五会话独立收敛到同一批解法：渲染器只画首末点连线 → 回环箭头一律转 "↩ 文字行"；箭头标签 11px 压线 → 自生成 13–15px 文本放线侧。
- **推荐 S1（模型判角色）为主 + S5（纯规则）为无 Key 兜底**（S1 的启发式兜底恰是 S5 式规则，两级实现一体）；S3 阅读页留作"只读分享"模式，其两个核心想法已借入 S1。理由详见 `phone-lab/REPORT.md` 第 7 节。

### 交付物

`phone-lab/REPORT.md`（对比+推荐）、`phone-lab/notes.txt`（五会话原样副本，一字未改）、`phone-lab/shots/` 15 张截图、`phone-lab/strategies/s1–s5.mjs`。

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 11 | S3 首轮 result 无实质借用，不满足作业要求 | 追加一轮定向借用 S5#2 判据（分组检测加无 list 兜底路），三板零回归，笔记只追加 |
| 12 | `shoot.mjs --only` 大小写敏感 | 只接受小写策略名（S4 先记坑，S3 并行踩到，进了 notes.txt 共享） |

### 待办

- 第 3、4 条视觉验收：可直连机器 + 录屏
- Day 12：字体双 agent；Day 13：插件市场 + 同学安装

## 阶段 6（Day 12，12-16）：两个 agent 合作一款字体 ✅（验收第 7 条通过）

### 出题（先审后做，学员批准）

> 目标：代码 agent 用本地 fontTools 原创一款字（≥A-Z a-z 0-9），每步记录在本地 progress.jsonl；第二个 agent（Claude Code 发布 agent）读该文件、把每个完成的版本经 MCP font_publish 上线、追加一行、并在 inbox.md 给字体 agent 留言，字体 agent 下一轮先 ack；重跑发布 agent 不重复发布/公告；新版本沿用字体编号（id 不变、版本号递增），板上已有文字自动切换。Done-when：两个版本在线、留言均被 ack。不用沙箱（作业要求"在你自己的电脑上"做字，顺带省每日 3h 配额）。

### 基建（先搭，全部服务端验证）

- **FontStore Durable Object**（worker/font-store.ts，SQLite fonts 表，v3 migration）：POST /publish（sha256 幂等：同 sha 返回 already:true 不重发；同 id 版本号自动递增——"字体编号不变"的落点）、GET /list、/info、/v#.ttf、/current.ttf（版本化 URL immutable 缓存）。
- **MCP 工具**（worker/font-tools.ts）：font_publish（dataB64/note/metrics 四字段校验）、font_list，都走 makeHooked 进 runs_recent 调用日志。
- **公开端点**：/api/font/list、/api/font/:id/info、/api/font/:id/v#.ttf。
- **前端换装**（McpBoardSync.tsx）：4s 轮询 /api/font/mcpfont/info；首个版本 Fonts.registerCustomFont("live.openlabs:mcpfont", metrics, uri)；新版本删旧 FontFace → 同 cssFamily 装新 → forceRef 触发 1s 板轮询重渲染——**板上文字零改动自动变形**（板版本全程 17 未动）。
- 冒烟 10/10：发布/幂等/版本递增/list/info/二进制逐字节/缓存头/hooks 记录/401。

### 两个 agent 的四轮协作（progress.jsonl 追加式契约，现 17 行）

| 轮 | 执行者 | 动作 | 记录 |
|---|---|---|---|
| 1 | 字体 agent | v1：62 字形参数化基元（胶囊+多边形碗），自检+ASCII 预览 | 行 2–9（step=version） |
| 2 | 发布 agent | font_publish 上线 v1（版本 1）+ 板书 6 条演示文字 + inbox 留言"请 ack 后做 v2" + 幂等复跑 no-op | 行 10 + inbox 第 1 条 |
| 3 | 字体 agent | **ack 留言**（行 11）→ v2：新增 ring/arc_stroke 真圆弧基元，碗/环/曲笔全部弧化（O/o/0/8 真环、S/s 对称双弧、b/d/p/q 平头半环碗、J/j 钩弧化），并修掉 v1 端帽内凹 bug；check+preview 自检 | 行 12–16（metrics 四字段齐全） |
| 4 | 发布 agent | 发布 v2（**同 id=mcpfont，版本号 2，family 不变**）+ inbox 第 2 条留言 + 幂等复跑 ×2 no-op；不改板（演示文字已在，正好验证自动切换） | 行 17 + inbox 第 2 条 |

验收点核销：v1 sha a25e8a4e… 7,004B / v2 sha b0a4b9bd… 12,660B 都在线（/api/font/list 两版本并存，current=2）；v1 留言已被 ack（行 11）；发布脚本连跑 3 遍全部 ALREADY_PUBLISHED_AND_RECORDED 退出 0、不发布不留言不追加；换版零板书——6 条演示文字自动切到 v2 圆弧字形（Playwright 双截图对比 v1/v2，cssFamily xf-mcpfont-dce24180 两版相同）。

### 交付物

fontlab/（progress.jsonl 17 行原样、inbox.md 2 条留言、lib.py/glyphs_upper/lower/digits/build/check/preview、fonts/mcpfont-v1.ttf、v2.ttf、publisher.mjs 发布脚本）；worker/font-store.ts + font-tools.ts；前端字体注册/换装；ExcalidrawFontFace.ts format 补丁。部署：731a228d → dddd366c（绝对 URL）→ f386b12f（format 补丁）。

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 13 | 字体 agent 首轮想一个巨型文件写完所有字形，超出单轮 32k 输出 token 上限直接失败 | 约束改"单文件 ≤150 行 + 参数化基元"，分 lib/glyphs_*/build/check 六个小文件，顺利两版 |
| 14 | 自定义字体注册成功但 face status=error，浏览器拒收 | 两层：getFormat() 生成 format('ttf')（非法 CSS 关键词，必须 truetype/opentype/woff/woff2）；非 http uri 被当包资产解析去 esm.sh CDN——注册时必须传**绝对 URL** |
| 15 | 发布 agent 首次 font_publish 被拒 | 服务器 metrics 校验要求四字段，v1 版本条目只写了 3 个 → 从契约条目补 lineHeight=1.25；v2 条目已写全 |
| 16 | curl + python 管道在 Git Bash 下中文 JSON 打成乱码，疑似服务器数据损坏 | 只是管道 GBK 解码问题：落盘后按 utf-8 读即正常（/list 里的中文 note 完好） |

### 待办

- 第 3、4 条视觉验收：可直连机器 + 录屏
- Day 13：插件市场 + 同学安装 + Codex/Kimi 连接

## 阶段 7（Day 13，12-17）：插件市场 + 三客户端连接 ✅（验收第 2 条，本机部分全通过）

### 出题（先审后做，学员批准）

> 作业要求：同学用**两条命令**从仓库的插件市场把 MCP 装进 Claude Code，填 URL 和 key，调 board_read；同一 MCP 还要从 Codex 和 Kimi 连。达成口径：Three clients connected。

### 插件市场（仓库即市场，无新部署）

- `.claude-plugin/marketplace.json`（bijian-marketplace → plugins/board-mcp v1.0.1）
- `plugins/board-mcp/plugin.json`：userConfig 声明 MCP_URL + MCP_KEY（**必须声明在 marketplace 的 plugin 条目里**，只在 plugin.json 声明则 --config 不生效）
- `plugins/board-mcp/.mcp.json`：远程 http MCP，**`${user_config.VAR}`** 替换语法（url 和 headers 值都支持；`${VAR}` 是环境变量语义，`{{config.VAR}}` 是文档 agent 的幻觉——最终靠 grep claude.exe 二进制找到 yUt() 的正则 `\$\{user_config\.([^}]+)\}` 才定位）
- README：两条命令 + Codex/Kimi 接法 + GFW 备选

同学两条命令（已从 GitHub 全流程自测通过：marketplace add 走 git clone，不依赖被墙的 raw.githubusercontent）：

```
/plugin marketplace add bijian1013/excalidraw
/plugin install board-mcp@bijian-marketplace   # 安装时提示填 MCP_URL/MCP_KEY
```

### 三客户端验证（服务端调用日志为证，runs_recent）

| 客户端 | 接法 | 结果 |
|---|---|---|
| Claude Code | 插件（同学同款流程，本机从 GitHub 装） | `claude-code \| board_read \| ok` — 18 条、首标题「Agent 的三个核心部件」 |
| Codex 0.177.4 | `codex mcp add --url --bearer-token-env-var MCP_KEY`；模型走 DeepSeek（`wire_api="responses"`，api.deepseek.com/v1 有 /responses 端点） | `codex \| board_read \| ok`（startup_readiness="connection" 消除启动竞态） |
| Kimi Code 0.34.0 | `~/.kimi-code/mcp.json`（headers 带 Authorization + x-mcp-client: kimi）；模型走 DeepSeek（`kimi provider catalog add deepseek`，models.dev 目录导入，不用 Moonshot 账号） | `kimi \| board_read \| ok` |

三个客户端的 board_read 都在 runs_recent 里带各自标签（claude-code / codex / kimi）——"Three clients connected" 的服务端硬证据。密钥都在本机（settings.json / ~/.codex 环境变量 / ~/.kimi-code），仓库零密钥。

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 17 | 插件装上了但 `${MCP_URL}` 报 Missing environment variables，会话不加载 server | 替换语法是 `${user_config.MCP_URL}`；且 userConfig 必须写进 marketplace.json 的 plugin 条目，--config 才落 settings.json |
| 18 | 文档检索 agent 给的 owner 字符串 / password 字段 / {{config.VAR}} 语法全错 | CLI 自带 schema 校验（plugin validate / install 报错很准）；语法存疑时直接 grep claude.exe 二进制找正则 |
| 19 | Codex 0.177 删除 `wire_api="chat"`，DeepSeek 上不了 | 实测 api.deepseek.com 支持 /v1/responses（OpenAI Responses 协议），`wire_api="responses"` 直连 |
| 20 | Codex 远程 MCP 启动竞态（首回合 "startup still pending"，模型绕开桥接自己发 JSON-RPC） | `startup_timeout_sec=90` + `startup_readiness="connection"`（枚举值 connection/catalog，试 block 报错才知道）；exec 模式还要 `--dangerously-bypass-approvals-and-sandbox`，否则 MCP 工具调用被审批拦 |
| 21 | Kimi 的 MCP user-agent 是裸 "node"，调用日志只能记 external | mcp.json 的 headers 加 `x-mcp-client: kimi`（服务端本来就优先读这个头） |

### 待办

- **同学侧**（用户执行）：微信发 MCP_KEY → 同学跑两条命令 → 调 board_read → 录屏；本机要录安装视频的话先 `claude plugin uninstall board-mcp@bijian-marketplace && claude plugin marketplace remove bijian-marketplace` 再重装
- 第 3、4 条视觉验收：可直连机器 + 录屏
- Day 14：全部复查 + 提交

## 阶段 8（Day 14，12-18）：七条全量复查 + 收尾 ✅（机器侧全部通过）

### 出题（先审后做，学员批准）

> Day 14：把 7 条验收每条重新测一遍（机器能测的部分），出验收对照表；写 TASK_LOG 阶段 8；规则沉淀进 CLAUDE.md；最后 commit + 密钥扫描 + api-push。

### 验收对照表（机器侧复查于 2026-12-17/18）

| 条 | 要求 | 状态 | 证据 |
|---|---|---|---|
| 1 | /api/mcp 无 key 拒收；白板对话框一句话 → ~20s 排版 + 显示调用工具 | 机器侧✓；正向对话=用户浏览器 | curl 无 key → 401、错 key → 401（两次实测）；CHAT_PASSWORD 只在 Worker secret（本地 .dev.vars 没有），正向流程留给浏览器（浏览器已记住密码，录屏同录） |
| 2 | 同学两条命令装插件 + Codex + Kimi 调 board_read | 机器侧✓；等同学确认 | marketplace 在 GitHub（bijian-marketplace → board-mcp v1.0.1）；本机从 GitHub 走同学同款两条命令装通；runs_recent 里 claude-code / codex / kimi 三个标签的 board_read 全 ok=true |
| 3 | editor_setup / code_write / code_open / code_run，返回退出码和输出 | 机器侧✓；视觉=用户录屏 | 全链实测（.wrangler/sandbox-chain.mjs，x-mcp-client: verify）：editor_setup phase=ready（1 次）→ code_write fib.py 147 bytes → code_run exitCode=0 输出 [0, 1, 1, 2, 3, 5, 8, 13, 21, 34]；五步全部 runs_recent 留痕 |
| 4 | 同 3 + machine_status（容器指标） | 机器侧✓；视觉=用户录屏 | machine_status：available，2 核，cpuBusyPct 0.6%，mem 295/4096，cgroup v2（容器口径非宿主机）；code_open 返回 opened:false+原因属预期（浏览器没开 VS Code 元素）——用户开元素后此项即录屏内容 |
| 5 | 手机排版 5 策略 5 会话并行 | 远程✓ | api.github.com 树里 phone-lab/ 28 个文件 |
| 6 | hooks（CPU 检查 + 调用日志）+ 夜间 routine 日报 | 远程✓ | runs_recent 共 66 条（本次复查又 +5）；reports/2026-12-15→12-18 四份在仓库 |
| 7 | 两个 agent 合作一款字体 | 远程✓ | /api/font/list：mcpfont currentVersion=2，versions [1,2]（v2 sha b0a4b9…，12,660 bytes）；白板字体已自动切 v2，cssFamily 未变 |

### 踩坑与解决（当日新增）

| # | 问题 | 解决 |
|---|---|---|
| 22 | 想本机复测对话框正向流程，curl /api/chat 永远 unauthorized | CHAT_PASSWORD 只存在 Worker secret（wrangler secret put），本地 .dev.vars 没有——正向流程只能在浏览器测（浏览器已记住）；这是设计如此，不是 bug |
| 23 | Node 22 下 import { sleep } from "node:timers/promises" 报 does not provide an export named 'sleep' | 用 setTimeout 包一层 Promise 一行替代 |
| 24 | 日报连续多天显示 0 调用，但服务器日志明明有调用（12-21 用户录屏 40+ 次 + 同学晚间调用全被漏掉） | 两个因素叠加：GitHub 定时任务每次延迟 4–11 小时（23:00 的任务凌晨 3–6 点才跑）+ 脚本按"运行当天的北京日期"取名和开窗——凌晨跑的时候"当天"刚开始，全天调用都还没发生。修复：目标日改为 now−23h 所在的北京日，延迟跑自动覆盖前一整天，且能自愈重写之前写空的报告（12-19/12-20 显示 0 属实：那两天确实无用户调用） |

### 收尾动作

- CLAUDE.md 规则沉淀（阶段 8 条目）
- git add/commit + 推前密钥扫描 + api-push
- 机器 30 分钟自动停（code-tools 有 auto-stop timer，无需手动关机）

### 待办（全部是用户动作）

1. 第 3、4 条视觉验收 + 录屏（指南：D:\AI Study\第二次课\第3-4条视觉验收指南.md，需直连）
2. 第 1 条浏览器对话框正向流程（一句话 → 排版 → 工具调用记录），可同录屏
3. 第 2 条同学确认 + 录屏；微信单发 MCP_KEY
4. 飞书安装指引开共享（用户点分享或明确批准）
5. 平台最终提交
