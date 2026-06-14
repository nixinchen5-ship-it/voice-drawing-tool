# AI 语音绘图工具

纯中文语音驱动的 Web 绘图应用：**语音描述构图 → 生成草图线稿 → 万相渲染为图片**。

- **仓库：** https://github.com/nixinchen5-ship-it/voice-drawing-tool
- **画布：** 800×500，原点左上角，x 向右、y 向下
- **设计文档：** [docs/DESIGN.md](docs/DESIGN.md)

---

## 功能概览

| 能力 | 说明 |
|------|------|
| 语音识别 | DashScope `paraformer-realtime-v2` 流式 ASR |
| 草图构图 | 13 种简笔意象 + 开放意象（虚线框）+ LLM 兜底 |
| 多意象一句 | 支持 ASR 句号分段（如：太阳。石头。花盆。） |
| 方位与颜色 | 九方位锚点 + 中文颜色词 |
| 渲染成图 | 万相 `wanx2.1-imageedit` 线稿生图 |
| 风格预设 | 绘本 / 水彩 / 扁平 / 写实 / 动漫 / 赛博，Prompt 可编辑 |
| 纯语音 | 唤醒、构图、编辑、渲染、保存均可语音完成 |
| 三态收音 | wake / control / drawing |

---

## 快速启动

```bash
npm install
# 复制 .env.example 为 .env，填入 DASHSCOPE_API_KEY
npm run dev
```

- 代理：http://127.0.0.1:8787
- 页面：http://localhost:3000

分终端启动：`npm run start:asr` + `npx serve . -l 3000`

需在 DashScope 控制台开通 **万相图像编辑** 授权。

---

## 语音指令

| # | 说法 | 作用 |
|---|------|------|
| 1 | 小画 | 唤醒 |
| 2 | 开始 → … → 结束 | 录制构图 |
| 3 | 生成 | 渲染为图片 |
| 4 | 水彩风格 等 | 切换风格 |
| 5 | 撤销 / 返回 | 撤销或重做 |
| 6 | 清空画布 | 清空 |
| 7 | 保存 | 下载 PNG |

---

## 推荐演示流程（约 3 分钟）

1. `npm run dev` → 授权麦克风
2. 「小画」唤醒
3. 「开始」→「靠左画一只红色的猪，中间正上方画一个黄色的太阳」→「结束」
4. 「风格」→「水彩」；或「重新生成」刷新 Prompt
5. 「渲染模式」→「生成」→ 等待 10–30 秒
6. 「保存」下载 PNG

**多意象：** 在右上角画一个太阳。在中间画一个石头。在右下角画一个花盆。

---

## 项目结构

```
index.html          # HTML 壳（~90 行）
css/styles.css      # 样式
js/
  main.js           # ES Module 入口
  app.js            # UI、语音状态机、草图绘制、万相渲染
  config.js         # 常量、风格预设、意象表
  text-normalize.js # 文本规范化与颜色解析
server.js           # DashScope 代理（ASR / 草图 LLM / 万相）
scripts/            # 维护脚本（见 scripts/README.md）
docs/DESIGN.md      # 设计说明与答辩脚本
```

前端已移除早期矢量绘图死代码；`server.js` 不再提供 `/api/parse-drawing`。

---

## 架构

```
index.html → ws://host:8787/asr
          → POST /api/parse-sketch-layout
          → POST /api/render-sketch
server.js  → DashScope ASR / LLM / 万相
```

---

## 环境变量

| 变量 | 默认 |
|------|------|
| `DASHSCOPE_API_KEY` | 必填 |
| `ASR_PROXY_PORT` | 8787 |
| `DASHSCOPE_LLM_MODEL` | qwen-turbo |
| `DASHSCOPE_WANX_MODEL` | wanx2.1-imageedit |
| `RENDER_POLL_INTERVAL_MS` | 2000 |
| `RENDER_POLL_MAX_ATTEMPTS` | 60 |

---

## 已知局限

- 渲染 10–30 秒，最长等待 120 秒
- 风格靠 Prompt 引导，效果因模型而异
- 未知意象草图为虚线框 + 文字
- ASR 停顿可能插入句号（已适配拆分）
- 无 TTS、无自动化测试

答辩脚本与完整说明见 [docs/DESIGN.md](docs/DESIGN.md)。
