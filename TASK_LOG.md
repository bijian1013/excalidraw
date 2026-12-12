# AI Builder L1 作业任务日志

**项目**： 在 Excalidraw 白板中嵌入可运行的 VS Code
**学员**： bijian1013
**代码 Agent**： Claude Code
**仓库**： https://github.com/bijian1013/excalidraw
**线上地址**： https://bijian-whiteboard.bijian0306.workers.dev

> 部署平台说明： 作业原文要求 Vercel,因国内网络无法访问 xxx.vercel.app,改用 Cloudflare。
> 部署方式为 GitHub 仓库直连 Cloudflare Workers Builds:push 后自动拉取、构建、部署。

## 一、总体进度

- [x] 环境准备： git / fork excalidraw / Cloudflare 账号 / OpenLabs token
- [x] Agent 工具链： GitHub MCP(用 PAT 连接)、Wrangler CLI(浏览器授权)
- [x] Agent 读代码(出题前功课，见第二节)
- [x] 本地跑通原版白板(pnpm start,http://localhost:3001,本人亲自画图验收)
- [x] 部署原版到 Cloudflare(部署通路打通)
- [~] 云端 VS Code: 服务器侧全部验证通过;浏览器验收因国内网络受限暂缓(见改卷记录)
- [ ] 后端 API(Cloudflare Worker 函数，token 只存后端)
- [ ] 工具栏「VS Code」按钮 + iframe 嵌入
- [ ] 按作业第 1 节 5 条验收标准逐条验收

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
   "单一事实来源"，每个按钮支持 `onSelect` 自定义行为;`Toolbar.tsx` 负责组装。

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

## 四、沉淀的规则(下次 agent 不得再犯)

1. 部署一律走 Git push → Cloudflare 自动构建，**禁止本地 build + wrangler deploy**。
2. OPENLABS_TOKEN 只存服务器端(Cloudflare 环境变量/secret),不进前端、不进 Git、不进聊天。
3. 提交前过仓库钩子(lint-staged / prettier);改动遵循仓库 CLAUDE.md 的规范。
4. 沙箱用完即停: 不要让机器空转烧每日 3 小时额度;验证间隙一律 stop。
5. 长脚本写成 .py 文件再执行,不要内联传给 python -c(Windows PowerShell 会吃引号)。
