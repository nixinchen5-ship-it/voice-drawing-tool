# Voice Drawing Tool
# AI 语音绘图工具

用**中文纯语音**描述要画的内容，系统在 800×500 Canvas 上自动绘制图形。

> 详细设计说明见 [docs/DESIGN.md](docs/DESIGN.md)

## 功能概览

- 六项核心语音指令：唤醒、开始/结束、撤销、返回、清空、保存
- DashScope 流式中文语音识别（paraformer-realtime-v2）
- 规则引擎 + LLM 复合解析（简单图形走规则，复杂场景走 AI）
- 画布历史栈（撤销 / 返回）、PNG 导出

## 快速开始

### 1. 安装依赖

```bash
npm install
### 2. 配置 API Key
复制 .env.example 为 .env，填入阿里云 DashScope API Key：

DASHSCOPE_API_KEY=sk-your-key-here
ASR_PROXY_PORT=8787
### 3. 启动服务
终端 1 — 语音识别与 LLM 代理：

npm run start:asr
终端 2 — 静态页面：

npx serve .
浏览器打开 http://localhost:3000（端口以 serve 输出为准）。
### 4. 使用流程
点击「允许麦克风并开始」（仅首次，浏览器授权要求）
说 「小画」 唤醒
说 「开始」 进入绘图录音
说出绘图指令，例如：「画一个红色的圆在左边」
说 「结束」 停止并绘制
可说 「撤销」、「返回上一步」、「清空画布」、「保存」
### 六项语音指令
#	功能	说法
1
唤醒
小画（同音：小话、校画）
2
画画
开始 → 绘图指令 → 结束
3
撤销
撤销 / 撤销上一步
4
返回
返回 / 返回上一步
5
清空
清空画布
6
保存
保存（下载 PNG）
辅助：帮助 — 显示指令说明。

### 支持的绘图说法（示例）
类型	示例
基本图形
画一个圆、画椭圆、画矩形、画三角形、画线、画五角星、画箭头
位置/颜色
在左边画一个红色的大圆
复合场景
画一个房子（规则预设或 LLM）
### 项目结构
voice-drawing-tool/
├── index.html      # 前端：采音、解析、Canvas 绘制
├── server.js       # DashScope ASR 代理 + LLM 解析 API
├── package.json
├── .env.example
└── docs/
    └── DESIGN.md   # 设计文档
### 架构简述
浏览器麦克风 → index.html
    ↓ WebSocket ws://localhost:8787/asr
server.js → DashScope 流式 ASR
    ↓ 识别文本
规则引擎 parseCommandRules（优先）
    ↓ 复杂场景
POST /api/parse-drawing → qwen-turbo
    ↓ shapes JSON
Canvas 绘制
### 常见问题
端口 8787 被占用（EADDRINUSE）

netstat -ano | findstr :8787
taskkill /PID <PID> /F
语音识别连接失败

确认 npm run start:asr 已运行，且 .env 中 API Key 有效。

### 已知局限
需本地运行 server.js，依赖 DashScope 网络与 API 配额
猪、猴等意象类描述暂不支持（会提示改用基础图形）
除首次麦克风授权外为纯语音；Canvas 已禁用鼠标操作

