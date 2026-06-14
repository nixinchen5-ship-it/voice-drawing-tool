# 补录 PR #03：Prompt 可编辑与六种风格预设

- **补录分支：** `retro/补录-03-prompt与风格预设`
- **原功能分支：** `feature/prompt-edit-and-style-presets`
- **main 提交：** `6eaeb38`
- **性质：** 追溯补录（代码已在 main，本 PR 仅补审核记录）

## 功能描述

草图完成后自动生成渲染用 Prompt；侧栏提供可编辑 textarea 与绘本/水彩/扁平/写实/动漫/赛博六种风格预设。切换风格更新 Prompt 前缀；生成前可手动修改 Prompt；亦可用语音说「水彩风格」等一步切换。

## 实现思路

`STYLE_PRESETS` 定义 label、prefix、语音 pattern；`buildSketchPrompt()` 拼接方位、意象与风格前缀；侧栏动态生成风格按钮；`triggerGenerate()` 读取 textarea 提交万相。

## 测试方式

1. 完成草图后确认 Prompt 自动生成  
2. 点击「水彩」或说「水彩风格」，确认 Prompt 前缀变化  
3. 手动修改 textarea 后「生成图片」，确认渲染反映修改  
4. 点「从构图重新生成」，确认 Prompt 按当前风格重置  
