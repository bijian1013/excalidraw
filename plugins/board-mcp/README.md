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

## Codex 连接（同学的完整配置，照抄即可）

Codex 不装插件（那是 Claude Code 的机制），它连同一个 MCP 的方式是写配置文件。
Windows 上三步：

**第 1 步：建文件 `C:\Users\<你的用户名>\.codex\config.toml`**（.codex 文件夹没有就新建），
内容原样照抄（注意：`model` 和 `model_provider` 两行必须在文件**最顶上**，放在
`[中括号]` 段落后面会失效——TOML 语法规则）：

```toml
model = "deepseek-chat"
model_provider = "deepseek"

[mcp_servers.bijian-board]
url = "https://bijian.builder.openlabs.live/api/mcp"
bearer_token_env_var = "MCP_KEY"
startup_timeout_sec = 90
startup_readiness = "connection"

[model_providers.deepseek]
name = "DeepSeek"
base_url = "https://api.deepseek.com/v1"
wire_api = "responses"
env_key = "DEEPSEEK_API_KEY"
```

说明：Codex 需要一个“大脑”模型，默认是 OpenAI（国内连不上），上面把它换成了
DeepSeek（密钥从环境变量 `DEEPSEEK_API_KEY` 读，问 bijian1013 要，或自己上
platform.deepseek.com 注册，新用户有免费额度）。

**第 2 步：设两个环境变量**（PowerShell 里跑一次就记住了，跑完**重开一个终端**生效）：

```powershell
setx MCP_KEY "bijian1013 微信发你的key"
setx DEEPSEEK_API_KEY "DeepSeek的key"
```

**第 3 步：测试**（新开的终端里）：

```powershell
codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox "Use the bijian-board MCP server's board_read tool to read the board called main. Reply with the item count and the first heading's text."
```

看到回答里有“18”和“Agent 的三个核心部件”就成功了（此时白板上有 18 条内容）。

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
