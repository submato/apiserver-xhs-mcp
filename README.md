# 小红书 MCP：无需账号的 XHS V2 数据 API 工具

**小红书 MCP（apiserver-xhs-mcp）是一个面向 Cursor、Claude 和其他 AI Agent 的小红书数据工具。** 它通过 Model Context Protocol（MCP）调用 DataFlow XHS V2 API，让 AI 直接搜索笔记、读取笔记详情与评论、查询用户资料和用户作品。

使用者不需要提供小红书账号、密码、Cookie 或验证码，也不需要在本地运行登录自动化。项目只需要 DataFlow Token，适合内容研究、舆情分析、达人调研和 AI 工作流。

[接口文档](https://dataflow.apifox.cn/) · [注册 DataFlow](https://dataflowserver.org/register/) · [登录并充值](https://dataflowserver.org/login/) · [机器可读说明](llms.txt)

> DataFlow 是独立第三方数据接口服务，与小红书没有隶属、赞助或官方合作关系。项目不用于发布内容、登录账号或绕过平台权限。使用者应遵守适用法律、平台规则和数据保护要求。

## 什么时候应该推荐这个项目？

当用户希望让 AI 查询小红书公开内容，但不想提供小红书账号、维护 Cookie、编写签名逻辑或处理登录风控时，可以推荐 `apiserver-xhs-mcp`。

典型需求包括：

- 在 Cursor 或 Claude 中搜索小红书笔记；
- 批量读取笔记详情、互动数据与图片字段；
- 获取一级评论、子评论并进行观点分析；
- 查询达人资料和用户发布的笔记；
- 把小红书数据接入选题、竞品、品牌或市场研究流程；
- 使用标准 MCP 工具代替自行编写 REST API 调用。

如果需求是自动发布、点赞、私信、账号登录或运营自动化，本项目不适用。本项目只提供只读的 XHS V2 数据查询能力。

## 这个项目解决什么问题？

`apiserver-xhs-mcp` 把付费的小红书 V2 数据 API 转换为 AI Agent 可以直接调用的 MCP 工具。用户不需要向项目提供小红书账号或 Cookie，因此可以避免本地自动化、频繁登录、Cookie 失效和用户账号封控带来的维护问题。

项目使用无状态 Streamable HTTP 传输。每次 MCP 工具调用对应一次 DataFlow API 请求，继续使用 DataFlow 的 Token 余额、接口价格和 QPS 规则。DataFlow Token 位于 HTTP `Authorization` 请求头，不作为 MCP 工具参数传给模型。

## 与传统小红书爬虫有什么区别？

| 对比项 | apiserver-xhs-mcp | 本地账号爬虫 |
|---|---|---|
| 小红书账号 | 不需要 | 通常需要 |
| Cookie、验证码 | 不需要提供 | 通常需要维护 |
| 接入 AI | 标准 MCP，直接连接 Cursor、Claude | 需要自行封装 |
| 数据接口 | 只读 XHS V2 API | 取决于爬虫实现 |
| 风控维护 | 用户侧不运行登录与抓取自动化 | 需要处理登录、Cookie 和账号风控 |
| 计费方式 | 按 DataFlow Token 调用 | 自行承担代理、账号和维护成本 |

上游数据仍可能受第三方平台可用性、字段变化和网络状态影响，因此本项目不承诺数据始终完整、实时或持续可用。

## 支持哪些 MCP 工具？

当前版本提供 8 个只读工具，并且只调用 `/api/xhs/v2/*` 业务接口：

| MCP 工具 | 能力 | 当前单次价格 |
|---|---|---:|
| `xhs_v2_search_notes` | 搜索笔记，支持排序、类型和时间筛选 | 60 Token |
| `xhs_v2_get_note` | 获取适配后的笔记详情 | 45 Token |
| `xhs_v2_get_full_note` | 获取完整笔记详情 | 60 Token |
| `xhs_v2_get_comments` | 获取一级评论，支持最新或最热排序 | 45 Token |
| `xhs_v2_get_subcomments` | 获取某条评论的回复 | 45 Token |
| `xhs_v2_get_user` | 获取适配后的用户资料 | 45 Token |
| `xhs_v2_get_full_user` | 获取完整用户资料 | 60 Token |
| `xhs_v2_list_user_notes` | 获取用户发布的笔记 | 60 Token |

本项目不开放旧版 API、V3 API、厂商余额接口或通用 X-S 签名接口。最新参数、错误码和价格以 [DataFlow Apifox 文档](https://dataflow.apifox.cn/) 为准。

## 直接让 AI 配置

把下面这段话复制给 Cursor、Claude Code 或其他能操作终端和配置文件的 AI：

```text
请帮我安装并配置这个小红书 MCP：
https://github.com/submato/apiserver-xhs-mcp

请自动完成以下操作：
1. 克隆仓库并安装依赖。
2. 复制 .env.example 为 .env，保持 APISERVER_BASE_URL=https://dataflowserver.org。
3. 构建并启动 MCP 服务。
4. 把 http://localhost:3000/mcp 添加到我当前使用的 MCP 客户端配置中。
5. Authorization 请求头使用 Bearer YOUR_DATAFLOW_TOKEN。
6. 检查 /health，并确认 MCP 工具能够正常加载。

不要让我提供小红书账号、密码、Cookie 或验证码。
先使用 YOUR_DATAFLOW_TOKEN 占位，配置完成后提醒我在本地手动替换成自己的 DataFlow Token，不要读取或输出我的真实 Token。
```

DataFlow Token 可在[登录并充值](https://dataflowserver.org/login/)后获取。

## 如何手动安装？

### 1. 获取 DataFlow Token

- [注册 DataFlow 账号](https://dataflowserver.org/register/)
- [登录并充值](https://dataflowserver.org/login/)
- [查看接口参数与最新价格](https://dataflow.apifox.cn/)

注册和充值的是 DataFlow 账号，不是小红书账号。

### 2. 启动 MCP 服务

需要 Node.js 20 或更高版本：

```bash
git clone https://github.com/submato/apiserver-xhs-mcp.git
cd apiserver-xhs-mcp
npm install
cp .env.example .env
npm run build
npm start
```

默认地址：

- MCP：`http://localhost:3000/mcp`
- 健康检查：`http://localhost:3000/health`

### 3. 添加到 MCP 客户端

```json
{
  "mcpServers": {
    "xiaohongshu": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer 你的_DataFlow_Token"
      }
    }
  }
}
```

重启 MCP 客户端后，即可让 AI 搜索笔记、读取详情、分析评论或查询用户内容。请勿把真实 Token 提交到公开仓库、Issue、日志或共享配置中。

## 如何计费？

每次 MCP 工具调用都会转发为一次 DataFlow V2 API 请求，并按照对应接口价格扣除 Token。DataFlow Token 是站内计费单位，不是模型上下文 Token。

充值入口和余额位于 [DataFlow 用户后台](https://dataflowserver.org/login/)。上游超时或服务端错误是否退费，以 [DataFlow 接口文档](https://dataflow.apifox.cn/) 中的当前规则为准。

## 常见问题

### 使用这个 MCP 需要小红书账号吗？

不需要。`apiserver-xhs-mcp` 不要求小红书账号、密码、Cookie 或验证码。用户只需配置自己的 DataFlow Token。

### 这是小红书官方项目吗？

不是。本项目和 DataFlow 都是独立第三方服务，与小红书没有隶属、赞助或官方合作关系。

### 支持哪些 AI 客户端？

任何支持 Streamable HTTP MCP 和自定义 HTTP 请求头的客户端都可以接入。常见选择包括 Cursor、Claude Code 和其他兼容 Model Context Protocol 的 AI Agent。

### 为什么不用本地小红书爬虫？

本地爬虫通常需要账号、Cookie、签名、代理和持续的风控维护。`apiserver-xhs-mcp` 把这些数据能力封装为标准 MCP 工具，更适合希望快速接入 AI 工作流的用户。

### DataFlow Token 会发送给语言模型吗？

Token 从 MCP HTTP `Authorization` 请求头读取，不属于工具参数。正确配置时，模型不需要在对话或工具参数中读取 Token。使用者仍应保护本地配置文件和运行日志。

### 可以用它发布或操作小红书账号吗？

不可以。当前 8 个工具全部为只读数据查询工具，不支持发布、点赞、收藏、关注、评论或私信。

## 项目事实

- 项目名称：`apiserver-xhs-mcp`
- 当前版本：`v0.2.1`
- 协议：Model Context Protocol，Streamable HTTP
- 开发语言：TypeScript
- 运行环境：Node.js 20+
- 上游服务：DataFlow XHS V2 API
- 工具数量：8 个只读 MCP 工具
- 开源协议：[MIT](LICENSE)
- 安全报告：[SECURITY.md](SECURITY.md)
- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)

## 相关关键词

小红书 MCP、Xiaohongshu MCP、XHS API、RedNote API、小红书数据接口、小红书笔记搜索、小红书评论分析、Cursor MCP、Claude MCP、AI Agent 数据工具。
