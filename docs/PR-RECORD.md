# PR 补录说明

下列 6 项功能的**代码已合并进 `main`**，但当时为本地 fast-forward 合并，**未在 GitHub 创建 Pull Request**。

为符合「每项功能需有 PR 记录」的要求，新增 **`retro/补录-*` 分支**：每个分支**只增加一份补录文档**（不重复提交业务代码），用于在 GitHub 上创建并合并追溯 PR。

## 与原功能分支的关系

| 补录分支（新建，用于开 PR） | 原功能分支（代码已在此分支开发并合入 main） | main 上对应提交 |
|---------------------------|---------------------------------------------|-----------------|
| `retro/补录-01-多意象解析` | `fix/multi-imagery-parse` | `cc50c8c` |
| `retro/补录-02-渲染等待与dev` | `feature/render-waiting-and-dev-script` | `89f925d`、`49ae15a` |
| `retro/补录-03-prompt与风格预设` | `feature/prompt-edit-and-style-presets` | `6eaeb38` |
| `retro/补录-04-文档同步` | `docs/sync-design-and-demo-script` | `b2fef71`、`19fd27d` |
| `retro/补录-05-模块化清理` | `chore/cleanup-and-modularize` | `9802e30` |
| `retro/补录-06-语音prompt操控` | `feature/voice-prompt-style-control` | `f9efb4d` |

**原 6 个分支可保留**，无需删除；它们记录真实开发历史。补录分支仅用于补 GitHub PR 审核记录。

详细四要素（功能描述 / 实现思路 / 测试方式）见 [`docs/pr-retro/`](pr-retro/) 下各文件。
