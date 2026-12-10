# @indexyz/pi-custom-provider

一个通用的 [pi](https://github.com/earendil-works/pi-mono) provider 扩展，支持：

- OpenAI Chat Compatible（`openai-completions`）
- Anthropic Messages（`anthropic-messages`）
- OpenAI Responses（`openai-responses`）
- Ollama Chat（`ollama-chat`，原生 `/api/chat` + NDJSON 流）
- 从上游 `/models` 拉取模型列表
- 从 [models.dev](https://models.dev/) 补全价格、上下文窗口、输出上限、模态和 reasoning/thinking 元数据
- 缓存上游模型列表和 models.dev 元数据到 `~/.pi/agent/custom-provider-models.json`
- 根据上游或 models.dev 返回的 reasoning/thinking 能力映射 pi 的思考等级
- 可选按模型生效的系统提示词字面量替换（`promptReplacements`，覆盖上述全部 4 种 API）

## 安装

需要 Pi 1.5.0 或更新版本，以及 Node.js 22.19 或更新版本。

```bash
pi install npm:@indexyz/pi-custom-provider
```

发布版本发布到 npm 上的 `@indexyz/pi-custom-provider`，每个版本的 tag 为 `@indexyz/pi-custom-provider@<version>`。

在仓库根目录执行 `npm install` 后，可直接试用仓库中的代码：

```bash
pi -e ./pi-custom-provider/index.ts
```

## 配置

创建 `~/.pi/agent/custom-provider.json`。推荐使用 `providers` 包裹 provider，也兼容直接以 provider 名称作为顶层 key：

```json
{
  "providers": {
    "my-openai": {
      "baseURL": "https://api.example.com/v1",
      "apiKey": "$MY_OPENAI_KEY",
      "api": "openai-completions",
      "cache": { "ttlSeconds": 3600 }
    },
    "my-anthropic": {
      "baseURL": "https://anthropic.example.com",
      "apiKey": "sk-ant-...",
      "api": "anthropic-messages",
      "modelsURL": "https://anthropic.example.com/v1/models"
    },
    "my-responses": {
      "baseURL": "https://responses.example.com/v1",
      "apiKey": "sk-...",
      "api": "openai-responses"
    },
    "ollama": {
      "baseURL": "http://localhost:11434",
      "apiKey": "ollama",
      "api": "ollama"
    }
  }
}
```

`baseURL` 支持带或不带 `/v1`。Chat/Responses provider 会使用 `/v1`，Anthropic 和 Ollama provider 会去掉末尾 `/v1`，以适配 pi 原生 API 实现和 Ollama 的根路径端点。`modelsURL` 可用于上游不使用标准 `/v1/models` 的服务；Ollama 默认为 `/api/tags`。

API 也接受以下别名：`openai-chat-compatible`、`chat-completions`、`anthropic`、`responses`、`ollama`、`ollama-chat-api`。未填写 `api` 时默认为 `openai-completions`。

### Ollama

`api: "ollama"`（或 `ollama-chat`）使用 Ollama 原生 API：模型发现走 `GET /api/tags`，并逐个调用 `POST /api/show` 读取 `capabilities`（`thinking`、`vision`）与 `model_info.*.context_length`，映射为 reasoning、图像输入和上下文窗口。对话走 `POST /api/chat` 的 NDJSON 流，支持 thinking 块、tool calls 和 `think` effort 字符串（pi 的 thinking 等级通过 `thinkingLevelMap` 映射到 `low`/`medium`/`high`/`max`）。

每次请求使用当前会话的工具集合和系统提示：工具添加、移除以及系统提示段落的替换、删除都会反映到下一次请求，工具执行结果会传回 Ollama。切换模型后，上一个模型的 thinking 不会发送给新模型，可见回复和工具调用会保留。原始 NDJSON 事件会交给 Pi 的 `provider_stream_event` 观察者，并等待观察者处理完成后再更新回复。

Ollama 本身不要求鉴权，但 pi 会过滤没有 credential 的 provider，本地部署时可写任意占位值（如 `"apiKey": "ollama"`）；Ollama 云端或反代网关则配置真实 key，会以 `Authorization: Bearer` 发送。

认证支持：

- `apiKey`、`api_key` 或 `token`
- `$ENV_NAME` / `${ENV_NAME}` 环境变量引用
- `!command`：执行 shell 命令，以标准输出作为 API key；模型发现和聊天请求均支持
- `headers` 自定义请求头，值也支持 `!command`
- Anthropic discovery 默认发送 `x-api-key`；如网关要求其他认证，可用 `headers` 覆盖或设置 `authHeader: "authorization"`

### 从命令读取 API Key

```json
{
  "providers": {
    "gateway": {
      "baseURL": "https://gateway.example.com/v1",
      "apiKey": "!/home/you/bin/get-api-key",
      "api": "openai-responses"
    }
  }
}
```

扩展在实际联网发现模型时执行命令（包括启动、强制刷新及 Ollama 模型详情查询）；命中模型缓存时不会为发现执行命令。命令结果不缓存、不写入模型缓存文件，聊天请求仍由 Pi 解析原始表达式。自定义请求头也可以使用命令，例如 `"Authorization": "!printf 'Bearer %s' \"$(/home/you/bin/get-api-key)\""`，命令必须占据整个配置值。

模型发现使用异步命令执行，超时为 10 秒，输出上限为 64 KiB，并支持取消。标准输出应只包含 Key 或请求头值；会去掉首尾空白，拒绝空值及内嵌控制字符。命令失败不会发送缺少凭证的发现请求，而是按现有规则使用模型缓存或 `fallbackModels`。错误日志不包含命令、标准输出或标准错误；聊天阶段的执行限制由 Pi 控制。

命令以 Pi 的权限和环境通过系统 shell 执行，仅配置可信的非交互命令，建议使用绝对路径。`$!` 表示字面量开头的 `!`，`$$` 表示字面量 `$`；命令输出和环境变量内容不会再次作为表达式执行。

## 模型元数据

上游返回的模型对象可以提供这些字段（camelCase 和 snake_case 均支持）：

- `id` / `slug` / `model_id`
- `name` / `display_name`
- `context_window`、`context_length`、`max_context_tokens`
- `max_tokens`、`max_output_tokens`、`max_completion_tokens`
- `input_modalities`（包含 `image` 时启用图像输入）
- `reasoning`、`thinking`、`supports_reasoning`、`capabilities.reasoning`
- `supported_reasoning_levels` / `supportedThinkingLevels`
- `supported_parameters` 中的 `reasoning_effort`、`thinking` 等能力标记

如果上游明确提供思考等级，扩展会生成 `thinkingLevelMap`，对不支持的等级写入 `null`，避免 pi 发出上游不接受的 effort。`ultra` 会映射到 pi 的 `max`。如果上游没有能力信息，扩展不会依据模型名称猜测 reasoning；可以使用 `modelOverrides` 补充或修正：

```json
{
  "providers": {
    "gateway": {
      "baseURL": "http://localhost:8000/v1",
      "api": "openai-completions",
      "modelOverrides": {
        "deepseek-r1": {
          "reasoning": true,
          "thinkingLevelMap": {
            "off": null,
            "low": "low",
            "medium": "medium",
            "high": "high"
          },
          "compat": {
            "thinkingFormat": "deepseek",
            "supportsReasoningEffort": true
          }
        }
      }
    }
  }
}
```

`modelOverrides` 的 key 是上游模型 ID，可覆盖 `name`、`reasoning`、`thinkingLevelMap`、`input`、`contextWindow`、`maxTokens`、`cost`、`compat`，以及 `rank` 和 `label`（模型列表排序权重与短标签，在 Pi 1.9.0+ 生效）。

### 上游不提供能力信息时

部分网关（如自建 Anthropic 网关）的 `/v1/models` 只返回 `id`/`max_input_tokens`，不含 capabilities。可以用 provider 级别的选项补齐：

```json
{
  "providers": {
    "gateway": {
      "baseURL": "https://gateway.example",
      "api": "anthropic-messages",
      "authHeader": "authorization",
      "reasoningPattern": "glm-5|claude|gpt-5",
      "modelDefaults": {
        "input": ["text", "image"],
        "thinkingLevelMap": { "xhigh": "max", "max": "max" }
      },
      "fallbackModels": [
        {
          "id": "glm-5.3",
          "display_name": "GLM-5.3",
          "max_input_tokens": 1000000,
          "max_tokens": 128000,
          "reasoning": true,
          "input": ["text", "image"]
        }
      ],
      "sessionAffinityHeader": "x-session-id"
    }
  }
}
```

- `reasoningPattern`：正则（不区分大小写），对上游未声明 reasoning 能力的模型按 ID 匹配补齐；上游明确返回 `reasoning`/`capabilities` 时不受影响。
- `modelDefaults`：填充仍未提供的字段，支持 `reasoning`、`input`、`contextWindow`、`maxTokens`、`cost`、`thinkingLevelMap`（仅对 reasoning 模型生效）、`compat`，以及 `rank` 和 `label`（Pi 1.9.0+ 生效）。优先级低于上游返回值和 `modelOverrides`。
- `fallbackModels`：模型发现失败（网络错误、无缓存、上游返回空列表）时使用的静态目录，字段格式与上游 `/models` 条目相同，也接受 pi 风格的 `input`/`contextWindow`/`thinkingLevelMap`。
- `sessionAffinityHeader`：在每个 LLM 请求（含重试）上注入值为当前 pi 会话 UUID 的请求头。`true` 等价于 `"x-session-id"`；上游需要别的 header 名时直接写名字。

模型列表还会注册到 pi 原生的模型刷新流程：刷新时使用 `auth.json` 中已存储的 credential（如果有），否则回退到 `apiKey` 配置值。

### 系统提示词替换（`promptReplacements`）

可在任意 provider 下配置可选的 `promptReplacements`（也兼容 `prompt_replacements`），在发送请求前按模型替换首个系统提示词中的字面量文本。省略该字段或设为 `[]` 时请求保持原样，且不会注册请求拦截钩子：

```json
{
  "providers": {
    "gateway": {
      "baseURL": "https://gateway.example.com/v1",
      "apiKey": "$GATEWAY_API_KEY",
      "api": "anthropic-messages",
      "promptReplacements": [
        {
          "models": ["claude-*", "gemini-*"],
          "from": "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.",
          "to": "You are a helpful, knowledgeable, and direct AI assistant."
        }
      ]
    }
  }
}
```

每条规则包含三个字段（额外字段会被忽略）：

| 字段     | 说明                                                     |
| -------- | -------------------------------------------------------- |
| `models` | 一个或多个精确模型 ID 或通配符模式，命中任意一项即生效。 |
| `from`   | 要查找的非空字面量文本（区分大小写、不做正则解析）。     |
| `to`     | 替换后的文本；设为 `""` 会删除所有匹配到的 `from`。      |

匹配与替换规则：

- **通配符**：模式匹配整个模型 ID 且区分大小写。`*` 匹配任意字符序列（含空串），其它字符（包括 `.`、`+` 等正则元字符）按字面量匹配；例如 `gemini-*` 匹配 `gemini-2.5-pro`，不匹配 `gemini` 或 `my-gemini-2.5-pro`，`*` 匹配该 provider 下的所有模型。每个模式需为 1–256 字符、无首尾空白且不含控制字符。
- **执行顺序与作用域**：仅在当前请求归属声明规则的 provider、模型 ID 命中且请求体的 `model` 与当前模型一致时生效。规则按声明顺序依次执行，后续规则看到前序规则替换后的结果；每条规则替换全部出现位置。`from` 不存在时静默跳过，不会报错。
- **覆盖的 4 种 API**：
  - `openai-completions`：替换 `messages[0]`（`system` 或 `developer` 角色）的字符串 `content`，或文本块数组中的 `{ type: "text", text }`（保留 `cache_control` 等字段）。
  - `openai-responses`：替换 `input[0]`（`developer` 或 `system` 消息）的字符串 `content`。
  - `anthropic-messages`：替换顶层 `system`（文本块数组中的 `{ type: "text", text }` 或纯字符串，保留 `cache_control` 等字段）。
  - `ollama-chat`：替换 `messages[0]`（`system` 角色）的字符串 `content`。
- **其余内容保持不变**：只改首个系统提示词，后续 `system`/`developer` 消息、用户消息、`tools` 及其他请求字段均不变；修改 `promptReplacements` 后 `/reload` 即生效，不会触发模型发现缓存失效。配置非法（非数组、空 `models`、非法模式、空 `from`、非字符串 `to`）会在加载配置时报错，指明 provider 与字段名，不会输出 `apiKey`/`token`。

### models.dev 补全

默认会查询并缓存 `https://models.dev/api.json` 和 `https://models.dev/models.json`。上游模型对象的字段优先，models.dev 只补充缺失字段；两份 models.dev 数据也会合并，优先使用带 provider 的价格数据。

查询 models.dev 时会自动处理常见模型变体：

- `deepseek/deepseek-flash` 会按 provider `deepseek` 和模型 `deepseek-flash` 查找
- `glm-5.3-max`、`model-high` 等思考 effort 后缀会先移除再查找基础模型

provider 名称无法自动匹配时，可以指定 models.dev provider：

```json
{
  "providers": {
    "gateway": {
      "baseURL": "https://gateway.example.com/v1",
      "api": "openai-responses",
      "modelsDevProvider": "openrouter"
    }
  }
}
```

设置顶层 `"modelsDev": false` 可关闭补全；也可以配置 `apiURL`、`modelsURL` 和独立缓存 TTL。provider 设置 `"modelsDev": false` 时只使用上游元数据。

## 缓存和刷新

默认缓存有效期为 1 小时。启动时只要存在匹配的缓存（API、`baseURL`、`modelsURL` 一致），无论是否过期都直接注册缓存中的模型，不等待网络；过期的 provider 缓存和 models.dev 元数据会在会话开始（`session_start`）后于后台刷新，成功后在当前会话中重新注册模型。后台刷新失败时保留已注册的模型和原有缓存。没有可用缓存的 provider（首次启动、修改了端点或禁用缓存）仍会在启动时拉取并等待结果，多个 provider 并发拉取。缓存只包含模型元数据，不包含 API key；models.dev 数据只保存补全所需的字段。

```json
{
  "cache": {
    "ttlSeconds": 1800,
    "file": "custom-provider-models.json"
  },
  "providers": {
    "gateway": {
      "baseURL": "https://gateway.example.com/v1",
      "api": "openai-responses",
      "cache": { "enabled": true }
    }
  }
}
```

`cache: false` 可对单个 provider 禁用缓存；也可以使用 `/refresh-custom-provider-models` 强制重新拉取所有 provider 的模型列表和 models.dev 元数据，该命令会等待刷新完成。缓存文件路径可以是绝对路径，也可以是相对于 `PI_CODING_AGENT_DIR` 的路径。

使用 `--offline` 或 `PI_OFFLINE=1` 时，扩展不发起任何自动网络请求：有匹配缓存的 provider 直接注册缓存（即使已过期，也不会后台刷新），没有缓存的 provider 使用 `fallbackModels`，models.dev 补全只使用已有缓存。由用户显式执行的 `/refresh-custom-provider-models` 不受影响。

## 开发

```bash
npm install
npm run check --workspace @indexyz/pi-custom-provider
```

## License

MIT
