# AI Builder L1 作业任务日志

**项目**： 在 Excalidraw 白板中嵌入可运行的 VS Code
**学员**： bijian1013
**代码 Agent**： Claude Code
**仓库**： https://github.com/bijian1013/excalidraw
**线上地址**： https://bijian-whiteboard.bijian0306.workers.dev
**验收录屏**： 随作业附件提交（在可直连 workers.dev 的机器上录制）

> 部署平台说明： 作业原文要求 Vercel,因国内网络无法访问 xxx.vercel.app,改用 Cloudflare。
> 部署方式为 GitHub 仓库直连 Cloudflare Workers Builds:push 后自动拉取、构建、部署。

## 一、总体进度

- [x] 环境准备： git / fork excalidraw / Cloudflare 账号 / OpenLabs token
- [x] Agent 工具链： GitHub MCP(用 PAT 连接)、Wrangler CLI(浏览器授权)
- [x] Agent 读代码(出题前功课，见第二节)
- [x] 本地跑通原版白板(pnpm start,http://localhost:3001,本人亲自画图验收)
- [x] 部署原版到 Cloudflare(部署通路打通)
- [x] 云端 VS Code 单独跑通(服务端 + 浏览器均验证)
- [x] 后端 API(Cloudflare Worker,GET /api/sandbox,token 只存 Workers Secret)
- [x] 工具栏「VS Code」按钮 + iframe 嵌入
- [x] 按作业第 1 节 5 条验收标准逐条验收(见三、12-14 验收记录)

## 二、出题前功课： Agent 代码阅读报告

按作业 7.1 节，先让 agent 读代码、不动手，回答四个问题：

1. **嵌入元素怎么实现的？**
   元素类型 `embeddable`(白板上贴 YouTube/Figma 的那种)，渲染在
   `packages/excalidraw/components/App.tsx` ~L2007: 每个嵌入元素渲染成一个
   `<iframe>`,src 来自 `getEmbedLink(元素的 link)`。
   关键发现： 组件支持宿主传入 `renderEmbeddable` 属性完全自定义 iframe 渲染
   ——VS Code 的 iframe 可以走这个官方扩展点。

2. **嵌入白名单在哪？**
   `packages/element/src/embeddable.ts` L139 的 `ALLOWED_DOMAINS`(17 个域名)。
   链接必须过 `embeddableURLValidator` 校验。该校验同样支持宿主传入
   `validateEmbeddable` 扩展规则——大概率不用改底层包，从 app 层放行
   OpenLabs 预览域名即可。

3. **工具栏按钮在哪定义？**
   `packages/excalidraw/components/Tools.tsx` 的 `TOOLS` 对象是工具按钮的
   "单一事实来源",每个按钮支持 `onSelect` 自定义行为;`Toolbar.tsx` 负责组装。

4. **本地怎么跑？**
   `pnpm install && pnpm start`(项目 2026-12 刚从 yarn 迁移到 pnpm);
   `pnpm build` 产物在 `excalidraw-app/build`,即 wrangler.jsonc 部署的目录。

## 三、改卷记录(随做随记)

### 2026-12-13 环境与部署通路验证

- 本地白板： 本人浏览器打开 localhost:3001,画矩形/箭头/文字、拖动缩放、
  刷新后内容保留——通过。
- 部署： 先由 agent 本地 build + wrangler deploy 打通(16:43 UTC 版本);
  后改定为 **Git 直连部署**，任何部署不再走本地构建。
- 网络事实： 本人所在网络无法直连 `*.workers.dev`(超时)，评分方访问不受
  影响；最终交付将按作业建议附屏幕录像。

### 2026-12-13 云端 VS Code 跑通与网络诊断(任务 5)

- 全流程成功: 开机 → 装 code-server 4.146.0(8080 端口,--auth none)→ 拿预览链接。
- 服务器侧验收: python3 -V → 3.12.15;预置 ~/hello.py;python3 hello.py → 输出 hello。
- 浏览器验收遇阻: 本人网络打开预览链接报 "The editor failed to load"。
- 诊断过程(实测数据):
  - 本人网络 → 预览代理: 首页 5.8KB/3.2s 正常;workbench.js(5.67MB)均速仅
    ~13KB/s,90 秒拉不完 → 浏览器放弃,报错。
  - 云端机房 → 预览代理(对照实验): 同一文件 0.99 秒 / 5.7MB/s,全速。
  - 结论: OpenLabs 预览代理完全健康,瓶颈在国内出海链路带宽。海外用户
    (含评分方)不受影响。
- 期间发现并修复: 脚本重跑导致机器上出现两个 code-server 实例,已清理为单实例。
- 处理: 停机保额度(停机不计时,文件与已装组件保留,重启秒级)。浏览器验收
  待网络条件合适时补做;交付按作业惯例附屏幕录像。
- 当日额度实际消耗: 约 21.5 分钟 / 3 小时。

### 2026-12-13 后端 API(阶段 4)

- **出题**： 按作业 7 节模板先出计划给本人审批(改哪些文件、每步怎么验证)，
  批准后 agent 动手。计划要求： /api/sandbox 每次调用推进一小步
  (查状态→开机→装→启动→拿链接)，长耗时命令 background 执行。
- **实现**： `worker/index.ts` — GET /api/sandbox 状态机
  (starting → installing → starting-server → ready),返回
  `{phase, url, expiresAt}`;token 只从 Cloudflare Workers Secret 读取，
  永不进前端/Git。
- **验证**：
  - 本地： `wrangler dev` 在本机 Git Bash 下崩溃(ERR_IPC_CHANNEL_CLOSED)，
    改用 esbuild 打包同一份 Worker 代码 + Node 直跑(worker-harness.mjs)，
    端到端调用真实 OpenLabs API 成功返回 ready + 可用链接。
  - 线上： OPENLABS_TOKEN 配置为 Workers Secret 后，
    /api/sandbox 返回 `{"phase":"ready","url":"https://8080-…"}`。
- **提交**： f1fe6df。

### 2026-12-13 工具栏按钮 + iframe 嵌入(阶段 5)

- **出题**： 同样先出计划审批。设计要点(本人认可)： 复用白板现成的
  embeddable 元素作为载体，元素上只存"这是 VS Code"的标记
  (customData.kind=vscode + 占位链接)，不存易过期的真实链接；
  渲染用官方扩展点 renderEmbeddable 接管 iframe(无 sandbox 属性，
  code-server 需要完整浏览器能力)。
- **实现**： `Toolbar.tsx` 加 VS Code 按钮(点击在画布中心插入 960×560
  元素并立即激活交互);`App.tsx` 传 validateEmbeddable 放行 OpenLabs 预览域名
  (其余回落内置白名单);新建 `VsCodeEmbed.tsx` 轮询 /api/sandbox 至 ready
  后渲染 iframe,内置模块级链接缓存(1 小时内免重取)。
- **打回与修复**： 第一版插入元素后用 mutateElement 改尺寸/customData，
  页面抛 `Cannot destructure property 'points' of 'updates'` 且元素未带上
  标记 → 打回;agent 重写为 newEmbeddableElement 创建时一步写全所有字段，
  问题消失。
- **自动化验收(Playwright + 系统 Edge)**： 按钮点击 → 元素出现 → iframe
  加载真实 code-server(HTTP 200 /?folder=/home/daytona)→ 元素写入
  localStorage("excalidraw"键) → 刷新后元素回归并自动获取新链接。全部通过。
- **推送**： 本机 git push 直连 github.com 被 GFW 重置(connection reset)，
  改走 GitHub MCP(阶段 1 用 PAT 连接的那套)推送成功。提交: dbd73cb。

### 2026-12-13 额度事件(教训，已立规矩)

- **现象**： 当日 3 小时额度耗尽(10800/10800)，VS Code 无法启动。
- **原因**： agent 的轮询测试每 2~3 秒调一次沙箱 API，不断重置"30 分钟闲置
  自动停机"计时，机器连续运行了 3 小时(机器运行中即使闲置也计时)。
- **处理**： 机器停机(不再计时，文件保留);次日北京时间 08:00 额度自动
  重置;立新规矩(见规则 9/CLAUDE.md):每次测试结束立即执行
  `openlabs_sandbox.py stop`。

### 2026-12-14 线上验收(在可直连 workers.dev 的机器上执行，全程录屏)

| # | 验收项(作业第 1 节) | 结果 |
|---|---|---|
| 1 | 打开网址，白板工具栏出现「VS Code」按钮 | ✅ |
| 2 | 点击按钮，30 秒内出现可用编辑器，可拖动缩放 | ✅(机器热机时数秒;停机唤醒约 20-30 秒) |
| 3 | 新建 hello.py，终端 python3 hello.py 输出 hello | ✅(本人亲手确认) |
| 4 | python3 -m http.server 9000 启动，Ctrl+C 停止 | ✅(见录屏) |
| 5 | 刷新后 VS Code 元素仍在、打开可用、文件保留 | ✅(见录屏) |

- 补充: 浏览器加载 code-server 需拉取 ~5.7MB 的 workbench.js，国内直连
  链路慢时可能超时(见 12-13 诊断)，海外网络全速。验收与录屏均在可直连
  机器上完成。

## 四、沉淀的规则(下次 agent 不得再犯)

1. 部署一律走 Git push → Cloudflare 自动构建，**禁止本地 build + wrangler deploy**。
2. OPENLABS_TOKEN 只存服务器端(Cloudflare 环境变量/secret),不进前端、不进 Git、不进聊天。
3. 提交前过仓库钩子(lint-staged / prettier);改动遵循仓库 CLAUDE.md 的规范。
4. 沙箱用完即停: 不要让机器空转烧每日 3 小时额度;验证间隙一律 stop。
   (补充自 12-13 额度事件: agent 轮询会不断重置 30 分钟闲置计时，测试结束
   必须主动 stop,见规则 9)
5. 长脚本写成 .py 文件再执行,不要内联传给 python -c(Windows PowerShell 会吃引号)。
6. 预览链接 1 小时过期: 白板数据只存"这是 VS Code 元素"的标记，打开时
   现取新链接;绝不把真实链接写进白板数据。
7. wrangler dev 在本机 Git Bash 下崩溃(ERR_IPC_CHANNEL_CLOSED): 本地验证
   Worker 用 esbuild 打包 + Node 运行(worker-harness.mjs)代替。
8. 本机 git 直连 github.com 会被 GFW 重置: 推送一律走 GitHub MCP(PAT)。

> 规则 9(沙箱停机纪律)及完整版规则已同步进仓库 CLAUDE.md，与本节互为副本。
