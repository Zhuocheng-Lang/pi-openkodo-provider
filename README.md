# pi-openkodo-provider

[![CI](https://github.com/Zhuocheng-Lang/pi-openkodo-provider/actions/workflows/ci.yml/badge.svg)](https://github.com/Zhuocheng-Lang/pi-openkodo-provider/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/pi-openkodo-provider)](https://www.npmjs.com/package/pi-openkodo-provider)

将 [OpenKodo](https://openkodo.dev) 作为原生模型 provider 接入 [Pi](https://pi.dev)。扩展复用 Pi 内置的 Chat Completions、Responses 和 Anthropic Messages 实现，并按模型厂商为每个模型选择协议。

## 功能

- 支持 `/login openkodo`，密钥通过 OpenKodo 用量接口验证后交由 Pi 保存。
- 支持 `OPENKODO_API_KEY` 和 OpenKodo 官方文档使用的 `OPENKODO_KEY`。
- 从 `GET /v1/models` 获取当前账户可用的模型、上下文、输出限制、视觉和思考能力；启动时的首次发现也会使用 Pi 保存的凭据。
- 从 `GET /api/public/models` 合并实时价格、缓存价格和高上下文价格档位。
- 将 OpenKodo 的 `reasoning_efforts` 映射为 Pi 思考级别，不暴露模型未声明的级别。
- 按公开目录的厂商为每个模型选择原生协议：Anthropic → Messages、OpenAI → Responses、其他 → Chat Completions。
- 复用 Pi 的文本、思考、工具调用、工具结果、取消、重试和用量统计实现。
- 保存最后一次成功目录，离线或目录刷新失败时保留已有模型。
- 单个目录来源失败时尝试另一来源；两个来源都不可用时报告错误。

扩展只注册文本输出的聊天模型。图片生成、视频、embedding 和文本转语音接口不在本扩展范围内。

## 要求

- Pi 1.8.0 或提供相同原生 Provider API 的兼容版本。
- Node.js 22.19 或更新版本。
- OpenKodo 账户和 API key。在 **Console → API keys → Create key** 创建。

## 安装

从 npm 安装最新版本：

```bash
pi install npm:pi-openkodo-provider
```

从源码安装时，在本仓库的父目录执行：

```bash
pi install ./pi-openkodo-provider
```

或直接安装当前目录的绝对路径：

```bash
pi install /home/ckbc/Programs/school/pi-openkodo-provider
```

开发时无需安装，可直接加载：

```bash
pi -e /home/ckbc/Programs/school/pi-openkodo-provider/src/index.ts
```

安装为包后可用 `pi list` 检查。修改已发现的扩展后，在 Pi 中执行 `/reload`。

如果 `~/.pi/agent/models.json` 已有 `providers.openkodo`，Pi 会按配置层级把它叠加到扩展上。旧的 `apiKey` 可能覆盖扩展认证，旧的 `models` 可能与动态目录合并；迁移到本扩展前先检查并合并这份手工配置。不要在同一台机器上用相互冲突的两份配置判断扩展是否工作。

## 配置密钥

### 交互式登录（推荐）

启动 Pi 后执行：

```text
/login openkodo
```

粘贴以 `ok_live_` 开头的 key。扩展调用只读的 `/api/plugin/usage` 验证 key，Pi 将凭据保存到自己的 `auth.json`。不要把该文件提交到版本库。

### 环境变量

```bash
export OPENKODO_API_KEY='ok_live_...'
pi
```

也支持官方快速开始中的变量名：

```bash
export OPENKODO_KEY='ok_live_...'
pi
```

凭据优先级为：Pi 中保存的 key、`OPENKODO_API_KEY`、`OPENKODO_KEY`。

## 使用

列出 OpenKodo 模型：

```bash
pi --list-models openkodo
```

直接指定模型：

```bash
pi --model openkodo/deepseek-v4.1-flash-1017
```

在交互界面中也可以通过 `/model` 选择。模型是否可选取决于账户套餐；OpenKodo 对未包含在套餐中的模型返回 `403 model_not_in_plan`。

DeepSeek 和 GLM 默认可能开启思考。扩展根据账户目录声明的 `reasoning_efforts` 提供级别；DeepSeek 的 `none` 映射为 Pi 的 `off`。不要把 `maxTokens` 设置得过小，否则思考可能耗尽输出预算。

## 选择 API 协议

扩展默认按公开目录 `GET /api/public/models` 的 `provider` 字段为每个模型选择协议：

| 目录中的厂商 | 协议 | OpenKodo 请求路径 |
|---|---|---|
| `anthropic` | `anthropic-messages` | `/v1/messages` |
| `openai` | `openai-responses` | `/v1/responses` |
| 其他厂商：`deepseek`、`glm`、`other` 等 | `openai-completions` | `/v1/chat/completions` |

厂商只从公开目录读取，扩展不根据模型 ID 或名称猜测。账户目录的 `owned_by` 始终是 `openkodo`，不作为厂商依据。测试账户的 6 个模型因此分配为 3 个 Messages 和 3 个 Responses。

`OPENKODO_API` 为整个扩展显式指定协议，此时忽略厂商：

| `OPENKODO_API` | 效果 |
|---|---|
| 未设置或 `auto` | 按厂商选择，默认值 |
| `openai-completions` | 所有模型使用 `/v1/chat/completions` |
| `openai-responses` | 所有模型使用 `/v1/responses` |
| `anthropic-messages` | 所有模型使用 `/v1/messages` |

例如强制所有模型使用 Chat Completions：

```bash
OPENKODO_API=openai-completions pi --model openkodo/gpt-6.2-sol
```

Messages 的 base URL 不含 `/v1`，扩展在需要时去掉结尾的 `/v1`；Chat Completions 和 Responses 保留 `/v1`。协议选择不改变模型 ID、密钥或目录端点。三种协议都保留 OpenKodo 目录声明的思考档位。Responses 和 Messages 使用各自的协议参数，不沿用 Chat Completions 的 `compat`。

厂商未知时使用 Chat Completions：

- 公开目录请求失败、账户目录仍可用时，这些模型没有厂商记录。
- 早于 0.2.0 保存的目录缓存不含厂商，离线恢复时按 Chat Completions 处理；需要一次在线目录刷新（例如在 Pi 中打开 `/model`）才会写入厂商并按厂商分配。全新安装没有缓存，首次启动即按厂商路由。
- 公开目录出现扩展尚未映射的厂商名。

对照测试显示 Chat Completions 也能返回 Claude 和 OpenAI 模型的结果；默认按厂商路由是为了使用各厂商的原生协议，而不是因为 Chat Completions 不可用。扩展不会在请求失败后自动改用其他协议重发：所选模型与协议不兼容时，用 `OPENKODO_API` 显式切换，或查看 [实测记录](docs/PROTOCOL-TESTS.md)。若旧的 `models.json` 显式锁定了 `api` 或替换了模型，请先移除冲突的覆盖。

`gpt-6.1-terra` 在测试账户目录中可见，但 2026-12-08 在 Responses 和 Chat Completions 上均连续返回 HTTP 404 `model_not_found`。这是模型可用性问题，不是协议选择问题，因此扩展不为它设置单模型例外。

## 目录、价格和离线行为

OpenKodo 的在线目录是模型可用性和价格的唯一权威来源。本扩展不维护一份容易过期的静态模型清单。扩展加载时会先做一次初始目录发现，使首次 `--list-models`、print 和 RPC 启动也能选择模型；设置 `PI_OFFLINE` 时跳过这次网络发现。

- 已登录或已配置 key 时，账户目录决定模型 ID 集合，公开目录补充价格。扩展启动时按 Pi 的凭据优先级读取保存的 key，因此首次 `--list-models`、print 和 RPC 启动也能得到账户目录。
- 完全没有凭据，或账户目录请求失败时，公开目录作为回退，因此列表可能包含当前套餐不可用的模型，选中后会收到 `403`。
- 公开目录失败时，账户目录仍可提供模型；缺失的价格按 0 显示，实际扣费以 OpenKodo 控制台为准。
- 非活跃的、即将上线的和非聊天模型会被过滤。
- 缺少上下文或输出限制时分别使用保守默认值 128,000 和 16,384。
- 最近一次成功目录由 Pi 的模型存储持久化，并从 0.2.0 起同时保存每个模型的厂商，因此离线启动仍按厂商选择协议。0.1.x 保存的缓存没有厂商，按上一节的规则恢复。首次使用且完全离线时，没有可恢复的目录。

价格按每百万 token 的美元成本映射。标准价格与 off-peak 价格同时存在时采用 off-peak；存在高上下文档位时映射为 Pi `cost.tiers`。Pi 显示的是估算成本，套餐窗口与实际扣费以 OpenKodo 为准。

## 错误排查

- **401**：key 缺失、无效或已撤销。重新执行 `/login openkodo` 或更新环境变量。
- **402**：额度耗尽。检查 OpenKodo 控制台。
- **403**：模型不在当前套餐中。换用套餐内模型或升级套餐。
- **429**：5 小时、7 天、模型月度窗口或并发限制已触发。等待窗口重置或降低并发。
- **503**：模型或订阅检查暂不可用。OpenKodo 文档说明此类请求不计费，可稍后重试。

扩展不会打印 key、Authorization 头或完整 provider 响应。所有目录请求的默认超时为 15 秒，并响应 Pi 的取消信号。

## 开发

```bash
npm install --ignore-scripts
npm run check
npm pack --dry-run
```

测试使用 `node:test` 和模拟响应，不需要真实 key。覆盖目录合并、能力/价格映射、认证、厂商路由与 `OPENKODO_API` 覆盖优先级、新旧缓存离线恢复、文本流、usage 和工具调用。

## 设计依据

- [OpenKodo Getting started](https://openkodo.dev/docs/getting-started)
- [OpenKodo API reference](https://openkodo.dev/docs/api)
- [OpenKodo Models](https://openkodo.dev/docs/models)
- [OpenKodo 官方 Magpie/OpenCode 插件](https://github.com/OpenKodo/OpenKodo-magpie-plugin)
- [Pi Custom Providers](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/custom-provider.md)
- [Pi Packages](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/packages.md)

目录合并和能力映射参考了 OpenKodo 官方插件的行为；对应 MIT 版权与许可保留在 `LICENSE` 中。
