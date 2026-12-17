# board-mcp — AI Builder 第二课白板 MCP 服务器

远程 MCP 服务器（部署在 Cloudflare Workers 上），提供白板读写工具：
`board_read` / `board_write` 等、`runs_recent` 调用日志、代码工具与字体工具。
安装时填 **URL** 和 **key**（找 bijian1013 要 key，微信私发，不要发群里）。

## Claude Code 安装（两条命令）

在 Claude Code 里依次执行（或等价的 `claude` CLI 命令）：

```
/plugin marketplace add bijian1013/excalidraw
/plugin install board-mcp@bijian-marketplace
```

- 第二条命令会提示填写 `MCP_URL` 和 `MCP_KEY`：
  - `MCP_URL`: `https://bijian.builder.openlabs.live/api/mcp`
  - `MCP_KEY`: bijian1013 私发给你的密钥
- CLI 等价写法（非交互）：

```
claude plugin marketplace add bijian1013/excalidraw
claude plugin install board-mcp@bijian-marketplace --config MCP_URL=https://bijian.builder.openlabs.live/api/mcp --config MCP_KEY=<你的key>
```

装好后直接对 Claude 说：“call board_read on board main” —— 返回白板内容即成功。

### 国内网络提示

`/plugin marketplace add` 会先尝试 raw.githubusercontent.com（国内常被墙），
失败会自动退回 git clone github.com（一般能通）。如果两条路都不通，
让 bijian1013 把仓库打个 zip 发你，解压后用本地路径添加：

```
/plugin marketplace add C:\path\to\excalidraw
```

## Codex 连接（同一台或另一台机器）

Codex 的鉴权走环境变量（key 不落盘）：

```
codex mcp add bijian-board --url https://bijian.builder.openlabs.live/api/mcp --bearer-token-env-var MCP_KEY
```

运行时带上环境变量（Windows PowerShell 用 `$env:MCP_KEY="..."`）：

```
MCP_KEY=<你的key> codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox \
  "Use the bijian-board MCP board_read tool to read board main"
```

注：Codex 对远程 MCP 有启动竞态，`~/.codex/config.toml` 里给该 server 配
`startup_timeout_sec = 90` 和 `startup_readiness = "connection"` 更稳。

## Kimi Code 连接

把下面这段写进 `~/.kimi-code/mcp.json`（没有就新建）：

```json
{
  "mcpServers": {
    "bijian-board": {
      "url": "https://bijian.builder.openlabs.live/api/mcp",
      "headers": {
        "Authorization": "Bearer <你的key>",
        "x-mcp-client": "kimi"
      }
    }
  }
}
```

`x-mcp-client: kimi` 让服务端调用日志把这次调用记成 kimi（否则 UA 只是 node）。
然后在 Kimi Code 里说：“用 bijian-board 的 board_read 读一下 main 板”。

## 安全说明

key 只在安装时填一次，存在你本地的 Claude Code/Codex/Kimi 配置里；
本插件和市场文件里**不含任何密钥**。泄露或换 key 找 bijian1013。
