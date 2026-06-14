# 前端维护脚本

从单体 `index.html` 拆分为模块化前端时使用的 Node 脚本（评委审阅可忽略，日常改代码直接编辑 `js/` 与 `css/` 即可）。

| 脚本 | 作用 |
|------|------|
| `extract-frontend.mjs` | 从旧版单体 HTML 提取内联 CSS/JS（生成 `app.legacy.js`） |
| `cleanup-dead-code.mjs` | 从 legacy 移除矢量绘图等死代码 → `app.clean.js` |
| `extract-modules-v2.mjs` | 将 clean 版拆为 `config.js` / `text-normalize.js` / `app.js` |
| `build-index-shell.mjs` | 将 `index.html` 替换为外链样式与 ES Module 的壳页面 |

典型顺序（仅需在大幅重构时运行）：

```bash
node scripts/extract-frontend.mjs
node scripts/cleanup-dead-code.mjs
node scripts/extract-modules-v2.mjs
node scripts/build-index-shell.mjs
```

`js/app.legacy.js` 与 `js/app.clean.js` 为中间产物，不提交到仓库。
