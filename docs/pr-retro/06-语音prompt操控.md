# 补录 PR #06：风格与 Prompt 纯语音操控

- **补录分支：** `retro/补录-06-语音prompt操控`
- **原功能分支：** `feature/voice-prompt-style-control`
- **main 提交：** `f9efb4d`
- **性质：** 追溯补录（代码已在 main，本 PR 仅补审核记录）

## 功能描述

在保留手动点击与编辑的前提下，新增语音操控：说「风格」进入风格子模式并高亮风格区，再说「水彩」等切换；说「重新生成」按构图重写 Prompt；说「编辑 Prompt」口述后说「结束」写入文本框。

## 实现思路

control 态增加 `listenSubMode`（style / prompt_edit）；`config.js` 定义相关 pattern；子模式 10 秒超时；CSS `voice-focus` 高亮；与 `handleControlAsrText` 集成，避免「重新生成」误触「生成」。

## 测试方式

1. 完成草图，说「小画」唤醒  
2. 说「风格」→「水彩」，确认高亮且 Prompt 更新  
3. 说「重新生成」，确认 Prompt 刷新  
4. 说「编辑 Prompt」→ 口述 →「结束」，确认 textarea 更新  
5. 说「生成」，确认使用最新 Prompt 渲染成功  
