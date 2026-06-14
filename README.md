# AI 语音绘图工具

纯中文语音驱动的 Web 绘图应用：**语音描述构图 → 生成草图线稿 → 万相渲染为插画**。

- **仓库：** https://github.com/nixinchen5-ship-it/voice-drawing-tool
- **画布：** 800×500（原点左上角，x 向右，y 向下）
- **设计文档：** [docs/DESIGN.md](docs/DESIGN.md)（早期版本，部分内容与现架构有出入）

---

## 功能概览

| 阶段 | 能力 |
|------|------|
| 语音识别 | DashScope 流式 ASR（paraformer-realtime-v2） |
| 草图构图 | 13 种意象专用线稿 + 开放意象（虚线框 + 标签）+ LLM 兜底 |
| 方位 / 颜色 | 九方位锚点、中文颜色词 → 描边色与 Prompt |
| 渲染成图 | 万相 `wanx2.1-imageedit` 线稿生图（`doodle` + `is_sketch`） |
| 编辑 | 撤销、返回、清空、保存 PNG |
| 交互 | 纯语音（仅首次需授权麦克风） |

---

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置 API Key

复制 `.env.example` 为 `.env`，填入阿里云 DashScope API Key：

```env
DASHSCOPE_API_KEY=sk-your-key-here
ASR_PROXY_PORT=8787
```

**渲染功能**还需在 [百炼控制台](https://dashscope.console.aliyun.com/) 开通 **万相图像编辑**（`wanx2.1-imageedit`）模型授权。

### 3. 启动（两个终端）

```bash
# 终端 1：本地 DashScope 代理（ASR + LLM + 万相）
npm run start:asr

# 终端 2：静态页面（请用 npx serve，不要用 npm serve）
npx serve .
```

浏览器打开 `http://localhost:3000`（或 serve 提示的地址）。

---

## 语音指令

| # | 说法 | 作用 |
|---|------|------|
| 1 | 小画 | 唤醒（同音：小话、校画） |
| 2 | 开始 → … → 结束 | 录制构图描述并生成草图 |
| 3 | 生成 / 上色 / 成画 | 将草图渲染为插画（渲染模式） |
| 4 | 撤销 | 撤销上一步 |
| 5 | 返回 | 恢复上一步 |
| 6 | 清空画布 | 清空内容 |
| 7 | 保存 | 下载当前画布 PNG |
| — | 草图模式 / 渲染模式 | 切换工作模式 |

### 推荐演示语句

```
小画
开始
靠左画一只红色的猪，中间正上方画一个黄色的太阳
结束
生成
保存
```

---

## 使用流程

```
授权麦克风
  → 小画（唤醒）
  → 开始 → 描述意象与位置 → 结束（草图）
  → 生成 或 侧栏「生成插画」（等待 10–30 秒）
  → 保存（下载 PNG）
```

**三态收音**（减少误触）：

- **wake**：只听「小画」
- **control**：听开始、编辑、模式切换、生成；不解析绘图内容
- **drawing**：说「开始」后才录制构图，说「结束」才提交解析

---

## 架构

```
浏览器 index.html
  ├─ WebSocket  ws://host:8787/asr          → 实时语音识别
  ├─ POST       /api/parse-sketch-layout    → 开放意象 LLM 解析
  └─ POST       /api/render-sketch          → 万相线稿生图

Node.js server.js（127.0.0.1:8787）
  ├─ DashScope paraformer-realtime-v2（ASR）
  ├─ qwen-turbo（LLM）
  └─ wanx2.1-imageedit（图像渲染）
```

---

## 草图与渲染说明

### 意象识别

- **白名单（13 种）**：猪、猴、树、太阳、云、花、车、狗、猫、兔、鸟、鱼、房子 → 专用简笔线稿
- **开放意象**：狐狸、乌龟、保温杯等 → 虚线椭圆 + 文字标签；布局由规则或 LLM 解析
- **Prompt**：自动汇总方位与颜色，供万相渲染

### 渲染尺寸

画布为 800×500，提交万相前会自动等比放大至高度 ≥512px（万相 API 要求宽高在 512–4096 像素之间）。

---

## 项目结构

```
voice-drawing-tool/
├── index.html      # 前端 UI、语音状态机、草图绘制、渲染调用
├── server.js       # DashScope 本地代理
├── package.json
├── .env.example
├── docs/
│   └── DESIGN.md
└── README.md
```

---

## 环境变量

| 变量 | 说明 | 默认 |
|------|------|------|
| `DASHSCOPE_API_KEY` | 阿里云 API Key | 必填 |
| `ASR_PROXY_PORT` | 本地代理端口 | 8787 |
| `DASHSCOPE_LLM_MODEL` | LLM 模型 | qwen-turbo |
| `DASHSCOPE_WANX_MODEL` | 万相渲染模型 | wanx2.1-imageedit |
| `RENDER_POLL_INTERVAL_MS` | 渲染任务轮询间隔 | 2000 |
| `RENDER_POLL_MAX_ATTEMPTS` | 渲染轮询最大次数 | 60 |

---

## 开发说明

- 前端单文件 `index.html`，无构建步骤
- `server.js` 统一代理 DashScope，前端不暴露 API Key
- 修改 `.env` 或代码后需重启 `npm run start:asr`
- 修改前端后刷新浏览器即可

### 本地调试

```powershell
netstat -ano | findstr 8787
taskkill /PID <PID> /F
```

---

## 已知局限

- 万相渲染通常需 10–30 秒，无细粒度进度条
- 开放意象草图仅为占位框，成片质量主要依赖 Prompt + 万相
- 无 TTS 语音播报、无自动化测试
- 早期矢量绘图代码仍保留，已非主流程

---

## 演进记录（摘要）

| PR / 里程碑 | 内容 |
|-------------|------|
| #1–#11 | Canvas、ASR、规则引擎、纯语音、三态收音 |
| #12–#15 | 草图管线、方位锚点、开放意象 LLM |
| UI 改版 | 侧栏布局、Prompt 持久化 |
| #16 | 万相渲染 API、生成指令、512px 尺寸修复 |

---

## 许可证

课程 / 作业项目，私有仓库。
