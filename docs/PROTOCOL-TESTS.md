# OpenKodo 聊天协议实测

## 2026-12-08

本轮覆盖测试账户的 `/v1/models` 返回的全部 6 个聊天模型。厂商按模型 ID 从 `/api/public/models` 匹配。测试规则是 OpenAI 用 Responses，Anthropic 用 Messages，其他厂商用 Chat Completions。账户目录未返回其他厂商的模型，因此本轮未实测 Chat Completions。

每个模型使用本扩展的 Pi 原生流适配器发送一次 `Reply with exactly OK.`，输出上限为 64 token，不重试。只有流中收到 `OK` 才记为通过。

| 模型 ID | 厂商 | 测试协议 | HTTP | 结果 |
|---|---|---|---|---|
| `claude-sonnet-5-5` | Anthropic | `anthropic-messages` | 200 | 通过 |
| `claude-opus-5-5` | Anthropic | `anthropic-messages` | 200 | 流以 `length` 结束，无可见文本；结果待定 |
| `claude-haiku-5-5` | Anthropic | `anthropic-messages` | 200 | 通过 |
| `gpt-6.2-sol` | OpenAI | `openai-responses` | 200 | 通过 |
| `gpt-6.2-astra` | OpenAI | `openai-responses` | 200 | 通过 |
| `gpt-6.1-terra` | OpenAI | `openai-responses` | 404 | 本轮失败；未确定原因 |

本轮仅验证了上述模型与指定协议的组合。HTTP 404 不足以判断这是协议不支持、模型路由异常还是其他问题；未测试同一模型的替代协议。结果也不覆盖工具调用、图像或长上下文。

## 2026-12-08 复测（1024 token）

对相同 6 个模型使用同一协议和提示词，各发起 3 次独立流式请求。每次都核对实际请求体中的输出上限为 1024 token，未自动重试。

| 模型 ID | 协议 | 第 1 次 | 第 2 次 | 第 3 次 | 通过 |
|---|---|---|---|---|---|
| `claude-sonnet-5-5` | `anthropic-messages` | 200 / OK | 200 / OK | 200 / OK | 3/3 |
| `claude-opus-5-5` | `anthropic-messages` | 200 / OK | 200 / OK | 200 / OK | 3/3 |
| `gpt-6.2-sol` | `openai-responses` | 200 / OK | 200 / OK | 200 / OK | 3/3 |
| `claude-haiku-5-5` | `anthropic-messages` | 200 / OK | 200 / OK | 200 / OK | 3/3 |
| `gpt-6.1-terra` | `openai-responses` | 404 | 404 | 404 | 0/3 |
| `gpt-6.2-astra` | `openai-responses` | 200 / OK | 200 / OK | 200 / OK | 3/3 |

Claude Opus 在 1024 token 上限下连续三次正常返回。Terra 的 Responses 请求连续三次返回 HTTP 404；本轮未测试替代协议，仍不能确定原因。

1024 token 只是探测参数，不是扩展默认值；扩展使用目录声明的输出上限。

## 2026-12-08 对照测试（Chat Completions）

本轮目的：确认默认按厂商路由是否必要，并判断 `gpt-6.1-terra` 的 404 是否来自协议选择。

条件与复测相同：本扩展的 Pi 原生流适配器、Pi 保存的 OpenKodo 凭据、提示词 `Reply with exactly OK.`、输出上限 1024 token、不自动重试。每次请求都核对实际路径和请求体字段。

| 模型 ID | 协议 | 实际路径 | 请求次数 | 结果 |
|---|---|---|---|---|
| `gpt-6.1-terra` | `openai-completions` | `/v1/chat/completions` | 3 | 3/3 HTTP 404 `model_not_found` |
| `claude-sonnet-5-5` | `openai-completions` | `/v1/chat/completions` | 1 | 200，返回 `OK` |
| `gpt-6.2-sol` | `openai-completions` | `/v1/chat/completions` | 1 | 200，返回 `OK` |

结论：

- `gpt-6.1-terra` 在 Responses 上 3/3、在 Chat Completions 上 3/3，共 6 次请求全部返回 HTTP 404，响应体为 `{"code":"model_not_found","message":"This model is not available right now. Try another model.","type":"invalid_request_error"}`。两种协议的 404 都发生在模型选择层，与协议字段无关，因此扩展不为该模型设置单模型协议例外；该模型是否可用以 OpenKodo 的实际状态为准。
- Claude 和 OpenAI 模型在 Chat Completions 上也能成功返回，说明按厂商路由是协议保真选择，不是可用性前提。Messages 与 Responses 仍是这两个厂商的原生协议。
- 每个模型每次只有 1 次 HTTP 请求，未发生自动重发。

## 2026-12-08 默认路由验证

`0.2.0` 的默认路由（不设置 `OPENKODO_API`）在真实账户目录上核对。目录厂商来自 `GET /api/public/models`。

| 模型 ID | 目录厂商 | 选中协议 | 实际路径 | 结果 |
|---|---|---|---|---|
| `claude-sonnet-5-5` | `anthropic` | `anthropic-messages` | `/v1/messages` | 200，返回 `OK` |
| `gpt-6.2-sol` | `openai` | `openai-responses` | `/v1/responses` | 200，返回 `OK` |

账户目录全部 6 个模型的路由：

| 模型 ID | 协议 | base URL 结尾 |
|---|---|---|
| `claude-sonnet-5-5` | `anthropic-messages` | 无 `/v1` |
| `claude-opus-5-5` | `anthropic-messages` | 无 `/v1` |
| `claude-haiku-5-5` | `anthropic-messages` | 无 `/v1` |
| `gpt-6.2-sol` | `openai-responses` | `/v1` |
| `gpt-6.2-astra` | `openai-responses` | `/v1` |
| `gpt-6.1-terra` | `openai-responses` | `/v1` |

两个实际请求各发出 1 次 HTTP 请求，未重试。

Pi 分发层验证：通过 Pi CLI 加载本扩展，用三个合成目录模型（厂商分别为 `anthropic`、`openai`、`deepseek`）指向本地监听端口。Pi 实际发出的请求依次为 `POST /v1/messages?beta=true`、`POST /v1/responses`、`POST /v1/chat/completions`，说明 Pi 把每个模型的 `api` 原样交给本扩展，扩展也按模型选择端点。合成模型只用占位 key，因此本项只验证路由与分发，不代表请求成功。

升级说明：Pi 启动时先恢复已保存的目录。0.1.x 保存的缓存不含厂商，因此升级后的第一次启动仍使用 Chat Completions；需要一次在线目录刷新（例如在 Pi 中打开 `/model`）才会写入厂商并按厂商路由。全新安装没有缓存，直接使用按厂商路由。

本轮未覆盖工具调用、图像输入、长上下文、Off-peak 计费和缓存读写。测试账户目录只有 Anthropic 和 OpenAI 模型，因此其他厂商（`deepseek`、`glm`、`other` 等）的 Chat Completions 路由只在模拟目录上验证，未在真实账户上实测。
