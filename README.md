# 多角色有声书制作工作台

本项目目前包含一个可交互的 React 工作台，以及一个只监听本机的 CosyVoice Provider 服务。

## 已完成

- 章节和文本片段复核工作台。
- 角色、置信度、音色状态和未解决项展示。
- 待复核筛选、角色修正、保存和生成进度交互。
- 阿里云百炼 `cosyvoice-v3.5-flash` Provider：
  - 查询自定义音色。
  - 通过文本描述设计音色。
  - 非实时语音合成。
  - 将百炼返回的临时音频下载到本地 `generated/`。
- 前端百炼连接状态、可用音色数量和真实片段试听入口。
- 本地 JSON 项目库，持久保存角色、样音来源和角色—音色映射。
- 角色管理界面：新增角色、绑定已有 Flash 音色、通过公网样音 URL 创建复刻音色。
- 单进程生产运行：本地 API 可同时托管构建后的工作台。

## 密钥安全

API Key 只由本地 Node 服务从 `DASHSCOPE_API_KEY` 环境变量读取。前端代码、网络响应和日志不会返回密钥。

不要把真实密钥写入源码。`.env` 与 `.env.*` 已加入 `.gitignore`。

## 本地运行

打开两个 PowerShell 窗口。

第一个窗口启动本地 API：

```powershell
$env:DASHSCOPE_API_KEY = "你的北京地域百炼API Key"
npm run dev:api
```

第二个窗口启动前端：

```powershell
npm run dev
```

默认地址：

- 前端：`http://127.0.0.1:5173`
- 本地 API：`http://127.0.0.1:8787`

生产构建完成后，本地 API 也会直接托管 `dist/`，此时只启动 `npm run dev:api`，打开 `http://127.0.0.1:8787` 即可使用完整工作台。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 检查 Provider 配置，不发起计费请求 |
| GET | `/api/voices` | 查询与 Flash 模型匹配的自定义音色 |
| GET | `/api/project` | 读取本地项目与角色—音色映射 |
| POST | `/api/characters` | 新增角色 |
| PATCH | `/api/characters/:id` | 修改角色 |
| POST | `/api/characters/:id/bind` | 绑定已有 Flash 音色 |
| POST | `/api/characters/:id/clone` | 用公网样音 URL 复刻并绑定音色 |
| POST | `/api/voices/design` | 创建声音设计音色 |
| POST | `/api/synthesize` | 合成 WAV 并保存到本地 |

`POST /api/synthesize` 示例：

```json
{
  "text": "雨声敲打着窗棂，夜色渐渐笼罩了城市。",
  "voiceId": "cosyvoice-v3.5-flash-vd-yourvoice-xxxx",
  "instruction": "沉稳克制地讲述，语速稍慢。",
  "seed": 42
}
```

## 验证过的真实输出

- 模型：`cosyvoice-v3.5-flash`
- 格式：RIFF/WAVE、24 kHz、单声道、16-bit
- 测试音频：`test-output/cosyvoice-v3.5-flash-test.wav`
- 试听时长：约 12.78 秒

## 声音复刻输入限制

CosyVoice 的 `url` 参数必须是百炼可以直接访问的公网 URL，本机路径、`localhost` 和 Base64 数据均不可用。本项目会在发送请求前拦截明显的内网地址，并强制角色音色与 `cosyvoice-v3.5-flash` 绑定。

## 下一阶段

1. 接入 OSS 临时对象存储，把本地样音自动转换为短期公网 URL。
2. 把章节拆分为可恢复的片段任务队列。
3. 加入并发限制、失败重试、生成哈希和成本统计。
4. 使用 FFmpeg 统一响度、插入停顿、拼接章节并导出 MP3/M4B。
