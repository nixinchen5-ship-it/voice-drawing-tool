/**
 * 前端主逻辑：UI、语音状态机、草图解析/绘制、万相渲染
 * 常量 → config.js | 文本规范化 → text-normalize.js
 */
import {
  ASR_WS_URL, TARGET_SAMPLE_RATE, STYLE_PRESETS, HELP_TEXT, RETRY_HINT,
  WAKE_PATTERN, START_PATTERN, END_PATTERN, HELP_PATTERN, SKETCH_MODE_PATTERN,
  RENDER_MODE_PATTERN, GENERATE_PATTERN, RENDER_MAX_WAIT_SEC, RENDER_CLIENT_TIMEOUT_MS,
  MAX_UI_HISTORY, MAX_HISTORY, UNDO_PATTERN, REDO_PATTERN, CLEAR_PATTERN, SAVE_PATTERN,
  WANX_MIN_PX, WANX_MAX_PX, DRAW_INTENT, COLOR_MAP, COLOR_HINT_ORDER,
  STYLE_PICK_PATTERN, PROMPT_REBUILD_PATTERN, PROMPT_EDIT_PATTERN, SUB_MODE_TIMEOUT_MS,
  IMAGERY_LABELS, SKETCH_LAYOUT_SLOTS, POSITION_COORDS, POSITION_ANCHOR_RULES, ANCHOR_LABELS,
  IMAGERY_NOISE_WORDS, IMAGERY_POSITION_WORDS, IMAGERY_COLOR_WORDS,
  KNOWN_SKETCH_GLYPHS, VALID_POSITION_ANCHORS, LLM_CACHE_MAX, SKETCH_STYLE,
} from "./config.js";
import {
  normalizeInputText, parseSketchColor, getParseFailureMessage, normalizeVoiceText,
} from "./text-normalize.js";


const canvas = document.getElementById("drawingCanvas");
const ctx = canvas.getContext("2d");
ctx.fillStyle = "#ffffff";
ctx.fillRect(0, 0, canvas.width, canvas.height);

const permissionOverlay = document.getElementById("permissionOverlay");
const grantMicBtn = document.getElementById("grantMicBtn");
const modeBadge = document.getElementById("modeBadge");
const voiceHintText = document.getElementById("voiceHintText");
const statusBar = document.getElementById("statusBar");
const statusText = document.getElementById("statusText");
const modeSketchBtn = document.getElementById("modeSketchBtn");
const modeRenderBtn = document.getElementById("modeRenderBtn");
const generateBtn = document.getElementById("generateBtn");
const modeDesc = document.getElementById("modeDesc");
const promptPanel = document.getElementById("promptPanel");
const userTranscriptEl = document.getElementById("userTranscript");
const sketchPromptEl = document.getElementById("sketchPrompt");
const rebuildPromptBtn = document.getElementById("rebuildPromptBtn");
const stylePresetRow = document.getElementById("stylePresetRow");
const historyListEl = document.getElementById("historyList");


let renderStyleId = "warm";




let appDrawMode = "sketch";
let isRendering = false;
let renderStatusTimer = null;

let asrWs = null;
let proxyReady = false;
let asrStarting = false;
let isRecording = false;
let micGranted = false;
let isAwake = false;
let listenState = "wake";
let appMode = "idle";
let canvasMode = "sketch";
let sketchLayout = null;
let mediaStream = null;
let audioContext = null;
let processor = null;
let transcript = "";
let wakeTranscript = "";
let listenSubMode = null;
let subModeTranscript = "";
let subModeTimer = null;

const promptEditBlock = sketchPromptEl.closest(".prompt-block");

const sessionTiming = { asrEnd: 0, parseMs: 0, drawMs: 0, responseMs: 0, source: "" };

function resetSessionTiming() {
  sessionTiming.asrEnd = 0;
  sessionTiming.parseMs = 0;
  sessionTiming.drawMs = 0;
  sessionTiming.responseMs = 0;
  sessionTiming.source = "";
}

function formatTimingSuffix() {
  if (!sessionTiming.parseMs && !sessionTiming.drawMs) return "";
  const parts = [];
  if (sessionTiming.responseMs > 0) {
    parts.push("响应 " + Math.round(sessionTiming.responseMs) + "ms");
  }
  parts.push("解析 " + Math.round(sessionTiming.parseMs) + "ms");
  parts.push("绘制 " + Math.round(sessionTiming.drawMs) + "ms");
  if (sessionTiming.source) parts.push(sessionTiming.source);
  return "（" + parts.join(" · ") + "）";
}

let historyStack = [];
let redoStack = [];

function initCanvasHistory() {
  historyStack = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
  redoStack = [];
}

function pushHistory() {
  historyStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  redoStack = [];
  if (historyStack.length > MAX_HISTORY) {
    historyStack.splice(1, 1);
  }
}

function undoCanvas() {
  if (historyStack.length <= 1) return false;
  redoStack.push(historyStack.pop());
  ctx.putImageData(historyStack[historyStack.length - 1], 0, 0);
  return true;
}

function redoCanvas() {
  if (redoStack.length === 0) return false;
  historyStack.push(redoStack.pop());
  ctx.putImageData(historyStack[historyStack.length - 1], 0, 0);
  return true;
}


function matchEditCommand(text) {
  const t = normalizeVoiceText(text);
  if (!t) return null;
  if (REDO_PATTERN.test(t)) return "redo";
  if (UNDO_PATTERN.test(t)) return "undo";
  if (CLEAR_PATTERN.test(t)) return "clear";
  if (SAVE_PATTERN.test(t)) return "save";
  return null;
}

function clearCanvasSurface() {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function clearCanvas() {
  clearCanvasSurface();
  canvasMode = "sketch";
  sketchLayout = null;
  updatePromptPanels("—", "—");
  pushHistory();
}

function saveCanvas() {
  const link = document.createElement("a");
  link.download = "voice-drawing-" + Date.now() + ".png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function tryEditCommand(text) {
  const cmd = matchEditCommand(text);
  if (!cmd) return false;
  if (cmd === "undo") {
    if (undoCanvas()) setStatus("已撤销上一步", "result");
    else setStatus("没有可撤销的操作", "result");
    return true;
  }
  if (cmd === "redo") {
    if (redoCanvas()) setStatus("已返回上一步", "result");
    else setStatus("没有可返回的操作", "result");
    return true;
  }
  if (cmd === "clear") {
    clearCanvas();
    setStatus("画布已清空", "result");
    return true;
  }
  if (cmd === "save") {
    saveCanvas();
    setStatus("已保存", "result");
    return true;
  }
  return false;
}

initCanvasHistory();

function setStatus(text, state) {
  statusText.textContent = text;
  statusBar.className = "live-status";
  if (state) statusBar.classList.add(state);
}

function getStylePrefix(styleId) {
  return STYLE_PRESETS[styleId]?.prefix || STYLE_PRESETS.warm.prefix;
}

function getSketchPromptValue() {
  const v = (sketchPromptEl.value || "").trim();
  return v === "—" ? "" : v;
}

function setSketchPromptValue(text) {
  sketchPromptEl.value = text || "";
}

function updateStyleButtonsUI() {
  stylePresetRow.querySelectorAll(".style-preset-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.styleId === renderStyleId);
  });
}

function applyRenderStyle(styleId) {
  if (!STYLE_PRESETS[styleId]) return;
  renderStyleId = styleId;
  updateStyleButtonsUI();
  if (sketchLayout?.elements?.length) {
    const prompt = buildSketchPrompt(sketchLayout.elements, renderStyleId);
    setSketchPromptValue(prompt);
    sketchLayout.prompt = prompt;
  }
}

function getStyleOptionHint() {
  return Object.values(STYLE_PRESETS).map((p) => p.label).join("、");
}

function clearSubModeTimer() {
  if (subModeTimer) {
    clearTimeout(subModeTimer);
    subModeTimer = null;
  }
}

function exitListenSubMode() {
  clearSubModeTimer();
  listenSubMode = null;
  subModeTranscript = "";
  stylePresetRow.classList.remove("voice-focus");
  promptEditBlock?.classList.remove("voice-focus-prompt");
  sketchPromptEl.classList.remove("voice-focus-input");
}

function armSubModeTimeout() {
  clearSubModeTimer();
  subModeTimer = setTimeout(() => {
    if (!listenSubMode) return;
    const was = listenSubMode;
    exitListenSubMode();
    setStatus(was === "style" ? "风格选择已超时，可再说「风格」" : "Prompt 编辑已取消", "result");
    setVoiceMode("waiting", "说「开始」进入绘图，或「风格」/「编辑 Prompt」");
  }, SUB_MODE_TIMEOUT_MS);
}

function focusStylePickUI() {
  promptPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  stylePresetRow.classList.add("voice-focus");
  promptEditBlock?.classList.remove("voice-focus-prompt");
  sketchPromptEl.classList.remove("voice-focus-input");
}

function focusPromptEditUI() {
  promptPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  stylePresetRow.classList.remove("voice-focus");
  promptEditBlock?.classList.add("voice-focus-prompt");
  sketchPromptEl.classList.add("voice-focus-input");
}

function enterStylePickMode() {
  exitListenSubMode();
  listenSubMode = "style";
  subModeTranscript = "";
  setAppDrawMode("render");
  focusStylePickUI();
  armSubModeTimeout();
  const hint = "风格选择 — 请说：" + getStyleOptionHint();
  setVoiceMode("waiting", hint);
  setStatus(hint, "listening");
}

function enterPromptEditMode() {
  exitListenSubMode();
  listenSubMode = "prompt_edit";
  subModeTranscript = "";
  setAppDrawMode("render");
  focusPromptEditUI();
  armSubModeTimeout();
  const hint = "Prompt 口述 — 说出完整 Prompt，说完说「结束」";
  setVoiceMode("recording", hint);
  setStatus(hint, "listening");
}

function matchStyleLabelFromVoice(text) {
  const t = normalizeVoiceText(text);
  if (!t) return null;
  for (const [id, preset] of Object.entries(STYLE_PRESETS)) {
    if (t === preset.label || new RegExp(preset.label).test(t)) return id;
    if (preset.pattern.test(t)) return id;
  }
  return null;
}

function matchStyleFromVoice(text) {
  const t = normalizeVoiceText(text);
  if (!t || !/风格|水彩|扁平|写实|动漫|赛博|绘本|切换|换成|改为/.test(t)) return null;
  for (const [id, preset] of Object.entries(STYLE_PRESETS)) {
    if (preset.pattern.test(t)) return id;
  }
  return null;
}

function initStylePresetButtons() {
  stylePresetRow.innerHTML = "";
  for (const [id, preset] of Object.entries(STYLE_PRESETS)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "style-preset-btn";
    btn.dataset.styleId = id;
    btn.textContent = preset.label;
    btn.addEventListener("click", () => {
      applyRenderStyle(id);
      setStatus("已切换为「" + preset.label + "」风格", "result");
    });
    stylePresetRow.appendChild(btn);
  }
  updateStyleButtonsUI();
}

function finishPromptEditFromVoice() {
  const text = stripControlPhrases(subModeTranscript).trim();
  exitListenSubMode();
  if (!text) {
    setStatus("未听到 Prompt 内容，可再说「编辑 Prompt」", "result");
    return;
  }
  setSketchPromptValue(text);
  if (sketchLayout) sketchLayout.prompt = text;
  addUiHistoryEntry("编辑 Prompt", "✓ " + text.slice(0, 24) + (text.length > 24 ? "…" : ""));
  setStatus("Prompt 已更新 — 可说「生成」渲染，或继续手动修改", "result");
  setVoiceMode("waiting", "渲染模式 — 说「生成」或「重新生成」");
}

function handleStylePickAsrText(combined, isFinal) {
  if (!isFinal) {
    setStatus("风格选择 — " + combined, "partial");
    return;
  }
  wakeTranscript = "";
  const styleId = matchStyleLabelFromVoice(combined);
  if (styleId) {
    exitListenSubMode();
    applyRenderStyle(styleId);
    setStatus("已切换为「" + STYLE_PRESETS[styleId].label + "」风格", "result");
    setVoiceMode("waiting", "可说「生成」或「重新生成」/「编辑 Prompt」");
    return;
  }
  armSubModeTimeout();
  setStatus("未识别风格，请说：" + getStyleOptionHint(), "result");
}

function handlePromptEditAsrText(combined, isFinal) {
  if (containsEndCommand(combined) || (isFinal && containsEndCommand(subModeTranscript + combined))) {
    if (isFinal && combined) subModeTranscript += combined;
    finishPromptEditFromVoice();
    return;
  }
  if (isFinal && combined) {
    subModeTranscript += combined;
    armSubModeTimeout();
    setStatus("Prompt 口述 — " + subModeTranscript + "（说完说「结束」）", "partial");
    return;
  }
  if (!isFinal && combined) {
    setStatus("Prompt 口述 — " + subModeTranscript + combined + "（说完说「结束」）", "partial");
  }
}

function refreshPromptFromLayout() {
  if (!sketchLayout?.elements?.length) {
    setStatus("请先完成草图构图再生成 Prompt", "result");
    return;
  }
  const prompt = buildSketchPrompt(sketchLayout.elements, renderStyleId);
  setSketchPromptValue(prompt);
  sketchLayout.prompt = prompt;
  setStatus("已按「" + STYLE_PRESETS[renderStyleId].label + "」风格重新生成 Prompt", "result");
}

function updatePromptPanels(userText, promptText) {
  if (userText !== undefined && userText !== null) {
    userTranscriptEl.textContent = userText || "—";
  }
  if (promptText !== undefined && promptText !== null) {
    setSketchPromptValue(promptText && promptText !== "—" ? promptText : "");
  }
}

function addUiHistoryEntry(text, result) {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  li.textContent = time + "  " + text + " — " + result;
  historyListEl.prepend(li);
  while (historyListEl.children.length > MAX_UI_HISTORY) {
    historyListEl.removeChild(historyListEl.lastChild);
  }
}

function updateModeSwitchUI() {
  modeSketchBtn.classList.toggle("active-sketch", appDrawMode === "sketch");
  modeRenderBtn.classList.toggle("active-render", appDrawMode === "render");
  promptPanel.classList.toggle("render-mode", appDrawMode === "render");
  if (appDrawMode === "render") {
    modeDesc.textContent = "草图完成后说「生成」；可说「风格」选画风、「重新生成」或「编辑 Prompt」。";
  } else {
    modeDesc.textContent = "描述意象与位置，生成构图草图。说「草图模式」可切换至此。";
  }
}

function setAppDrawMode(mode) {
  if (mode !== "sketch" && mode !== "render") return;
  appDrawMode = mode;
  updateModeSwitchUI();
  if (appDrawMode === "render" && !isRecording && listenState !== "drawing") {
    modeBadge.className = "mode-badge render";
    modeBadge.textContent = "渲染";
    voiceHintText.textContent = "渲染模式 — 说「生成」「风格」或「编辑 Prompt」";
  }
}

function setGenerateBusy(busy) {
  isRendering = busy;
  generateBtn.disabled = busy;
  modeSketchBtn.disabled = busy;
  modeRenderBtn.disabled = busy;
}

function displayRenderedImage(imageDataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvasMode = "rendered";
      pushHistory();
      resolve();
    };
    img.onerror = () => reject(new Error("渲染图片加载失败"));
    img.src = imageDataUrl;
  });
}


function exportSketchForRender() {
  let w = canvas.width;
  let h = canvas.height;
  let scale = 1;
  if (h < WANX_MIN_PX) scale = Math.max(scale, WANX_MIN_PX / h);
  if (w < WANX_MIN_PX) scale = Math.max(scale, WANX_MIN_PX / w);
  let outW = Math.round(w * scale);
  let outH = Math.round(h * scale);
  if (outW > WANX_MAX_PX || outH > WANX_MAX_PX) {
    const cap = WANX_MAX_PX / Math.max(outW, outH);
    outW = Math.round(outW * cap);
    outH = Math.round(outH * cap);
  }
  if (outW === w && outH === h) {
    return canvas.toDataURL("image/png");
  }
  const off = document.createElement("canvas");
  off.width = outW;
  off.height = outH;
  const offCtx = off.getContext("2d");
  offCtx.fillStyle = "#ffffff";
  offCtx.fillRect(0, 0, outW, outH);
  offCtx.imageSmoothingEnabled = true;
  offCtx.imageSmoothingQuality = "high";
  offCtx.drawImage(canvas, 0, 0, outW, outH);
  return off.toDataURL("image/png");
}

function formatRenderError(message) {
  const msg = message || "渲染失败";
  if (/abort|aborted/i.test(msg)) {
    return "渲染等待超时（约 " + RENDER_MAX_WAIT_SEC + " 秒）— 请检查网络后重试";
  }
  if (/512|4096|height of the image|width of the image|image should be/i.test(msg)) {
    return msg + " — 草图尺寸不符合万相要求，请刷新页面后重试";
  }
  if (/AccessDenied|InvalidApiKey|Unauthorized|未开通|not authorized|Forbidden/i.test(msg)) {
    return msg + " — 请确认 API Key 已开通万相图像编辑";
  }
  if (/timeout|超时/i.test(msg)) {
    return msg + " — 可稍后重试";
  }
  return msg;
}

function clearRenderStatusTimer() {
  if (renderStatusTimer) {
    clearInterval(renderStatusTimer);
    renderStatusTimer = null;
  }
}

function renderWaitStatusMessage(elapsedSec) {
  if (elapsedSec < 3) return "正在提交渲染任务…";
  if (elapsedSec < 15) {
    return "万相生成中，约需 10–30 秒…（已等待 " + elapsedSec + " 秒）";
  }
  if (elapsedSec < 30) {
    return "仍在生成中，请稍候…（已等待 " + elapsedSec + " 秒）";
  }
  if (elapsedSec < 60) {
    return "生成时间较长，继续等待…（已等待 " + elapsedSec + " 秒）";
  }
  if (elapsedSec < RENDER_MAX_WAIT_SEC) {
    return "接近最长等待时间，请耐心等待…（已等待 " + elapsedSec + " 秒）";
  }
  return "已达最长等待 " + RENDER_MAX_WAIT_SEC + " 秒，即将超时…";
}

function startRenderStatusTicker(renderStart) {
  clearRenderStatusTimer();
  const tick = () => {
    const elapsedSec = Math.floor((performance.now() - renderStart) / 1000);
    setStatus(renderWaitStatusMessage(elapsedSec), "partial");
  };
  tick();
  renderStatusTimer = setInterval(tick, 1000);
}

async function triggerGenerate() {
  if (isRendering) return;
  if (!sketchLayout?.elements?.length) {
    setStatus("请先完成草图构图（开始 → 描述 → 结束）再生成", "result");
    return;
  }

  const promptText = getSketchPromptValue();
  const prompt = promptText
    ? promptText
    : (sketchLayout.prompt || buildSketchPrompt(sketchLayout.elements, renderStyleId));
  if (!prompt) {
    setStatus("缺少构图 Prompt，请先完成一次草图描述", "result");
    return;
  }

  setAppDrawMode("render");
  setGenerateBusy(true);
  const renderStart = performance.now();
  startRenderStatusTicker(renderStart);

  const abortController = new AbortController();
  const abortTimer = setTimeout(() => abortController.abort(), RENDER_CLIENT_TIMEOUT_MS);

  try {
    const sketchDataUrl = exportSketchForRender();
    const response = await fetch(RENDER_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, sketchDataUrl }),
      signal: abortController.signal,
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "渲染请求失败");
    }
    await displayRenderedImage(data.imageDataUrl || data.imageUrl);
    const elapsed = Math.round(performance.now() - renderStart);
    setVoiceMode("rendered", "图片已生成 — 可说「开始」修改草图或「保存」下载");
    addUiHistoryEntry("生成", "✓ " + STYLE_PRESETS[renderStyleId].label + " " + elapsed + "ms");
    setStatus("✓ 图片已生成（" + STYLE_PRESETS[renderStyleId].label + "，耗时 " + elapsed + "ms）— 说「保存」可下载 PNG", "result");
  } catch (err) {
    addUiHistoryEntry("生成", "✗ " + (err.message || "失败"));
    setStatus(formatRenderError(err.message), "error");
  } finally {
    clearTimeout(abortTimer);
    clearRenderStatusTimer();
    setGenerateBusy(false);
  }
}

function setVoiceMode(mode, hint) {
  modeBadge.className = "mode-badge";
  if (mode === "recording") {
    modeBadge.textContent = "录音中";
    modeBadge.classList.add("recording");
  } else if (mode === "waiting") {
    modeBadge.textContent = isAwake ? "已唤醒" : "待唤醒";
    modeBadge.classList.add("waiting");
  } else if (mode === "sketch") {
    modeBadge.textContent = "草图";
    modeBadge.classList.add("sketch");
  } else if (mode === "rendered") {
    modeBadge.textContent = "成图";
    modeBadge.classList.add("rendered");
  } else {
    modeBadge.textContent = "就绪";
  }
  if (hint) voiceHintText.textContent = hint;
}


function stripControlPhrases(text) {
  let t = normalizeText(text)
    .replace(/小画/g, "")
    .replace(/^开始[，,：:\s]*/g, "")
    .replace(/^开始/g, "");
  while (/[，,。.\s]*结束[。，！？、.\s]*$/.test(t)) {
    t = t.replace(/[，,。.\s]*结束[。，！？、.\s]*$/g, "").trim();
  }
  return t.replace(/[。，！？、.\s]+$/g, "").trim();
}

function containsEndCommand(text) {
  const t = text.trim().replace(/\s+/g, "");
  return END_PATTERN.test(t);
}

function matchIdleVoiceCommand(text) {
  const t = normalizeVoiceText(text);
  if (!t) return null;
  if (HELP_PATTERN.test(t)) return "help";
  if (SKETCH_MODE_PATTERN.test(t)) return "sketch_mode";
  if (RENDER_MODE_PATTERN.test(t)) return "render_mode";
  if (GENERATE_PATTERN.test(t)) return "generate";
  if (WAKE_PATTERN.test(t)) return "wake";
  if (START_PATTERN.test(t)) return "start";
  return null;
}

function showHelp() {
  setStatus(HELP_TEXT, "result");
  setVoiceMode("waiting", "说「小画」唤醒；画画时「开始」→指令→「结束」");
}

function enterDrawingMode() {
  exitListenSubMode();
  listenState = "drawing";
  appMode = "drawing";
  isRecording = true;
  isAwake = true;
  transcript = "";
  wakeTranscript = "";
  resetSessionTiming();
  setVoiceMode("recording", "录音中 — 说绘图指令，说完说「结束」");
  setStatus("请说绘图指令，说完后说「结束」", "listening");
}

function handleControlAsrText(chunk, isFinal) {
  if (listenState === "drawing") return;

  const combined = isFinal
    ? (wakeTranscript += chunk, wakeTranscript)
    : wakeTranscript + chunk;
  if (!chunk) return;

  if (listenState === "control" && listenSubMode === "style") {
    if (!isFinal) {
      setStatus("风格选择 — " + combined, "partial");
      return;
    }
    handleStylePickAsrText(combined, true);
    return;
  }

  if (listenState === "control" && listenSubMode === "prompt_edit") {
    handlePromptEditAsrText(combined, isFinal);
    if (isFinal) wakeTranscript = "";
    return;
  }

  if (matchEditCommand(combined)) {
    if (!isFinal) return;
    wakeTranscript = "";
    if (listenState === "wake") {
      setStatus("请先说「小画」唤醒", "result");
      return;
    }
    tryEditCommand(combined);
    return;
  }

  const cmd = matchIdleVoiceCommand(combined);

  if (listenState === "wake") {
    if (cmd === "wake" && isFinal) {
      wakeTranscript = "";
      isAwake = true;
      listenState = "control";
      setVoiceMode("waiting", "已唤醒 — 说「开始」进入绘图录音");
      setStatus("小画在听 — 说「开始」进入绘图（当前未收音）", "result");
    } else if (isFinal && combined) {
      wakeTranscript = "";
      setStatus("请说「小画」唤醒", "result");
    }
    return;
  }

  if (cmd === "start" && isFinal) {
    wakeTranscript = "";
    enterDrawingMode();
    return;
  }
  if (cmd === "sketch_mode" && isFinal) {
    wakeTranscript = "";
    setAppDrawMode("sketch");
    setStatus("已切换到草图模式", "result");
    setVoiceMode("waiting", "草图模式 — 说「开始」录制构图描述");
    return;
  }
  if (cmd === "render_mode" && isFinal) {
    wakeTranscript = "";
    setAppDrawMode("render");
    setStatus("已切换到渲染模式 — 说「生成」「风格」或「编辑 Prompt」", "result");
    return;
  }
  if (isFinal && PROMPT_REBUILD_PATTERN.test(normalizeVoiceText(combined))) {
    wakeTranscript = "";
    refreshPromptFromLayout();
    return;
  }
  if (isFinal && PROMPT_EDIT_PATTERN.test(normalizeVoiceText(combined))) {
    wakeTranscript = "";
    enterPromptEditMode();
    return;
  }
  if (isFinal && STYLE_PICK_PATTERN.test(normalizeVoiceText(combined))) {
    wakeTranscript = "";
    enterStylePickMode();
    return;
  }
  if (isFinal) {
    const styleId = matchStyleFromVoice(combined);
    if (styleId) {
      wakeTranscript = "";
      applyRenderStyle(styleId);
      setStatus("已切换为「" + STYLE_PRESETS[styleId].label + "」风格", "result");
      return;
    }
  }
  if (cmd === "generate" && isFinal && !PROMPT_REBUILD_PATTERN.test(normalizeVoiceText(combined))) {
    wakeTranscript = "";
    triggerGenerate();
    return;
  }
  if (cmd === "help" && isFinal) {
    wakeTranscript = "";
    showHelp();
    return;
  }
  if (isFinal && combined) {
    wakeTranscript = "";
    setStatus("可说「开始」绘图，或「风格」「重新生成」「编辑 Prompt」、撤销/保存", "result");
  }
}

function requestAsrStart() {
  if (asrStarting || proxyReady || asrWs?.readyState !== WebSocket.OPEN) return false;
  asrStarting = true;
  asrWs.send(JSON.stringify({ type: "start" }));
  return true;
}

async function startListenSession(state) {
  if (listenState === "drawing") return;

  exitListenSubMode();
  listenState = state;
  appMode = "idle";
  isRecording = false;
  wakeTranscript = "";
  transcript = "";

  if (state === "wake") {
    isAwake = false;
    setVoiceMode("waiting", "说「小画」唤醒");
  } else {
    isAwake = true;
    setVoiceMode("waiting", "说「开始」进入绘图（未开始不收音）");
  }

  try {
    setStatus("正在连接语音识别…", "partial");
    await connectAsrProxy();
    if (!mediaStream) await startMic();
    requestAsrStart();
  } catch (err) {
    setStatus((err.message || "无法连接语音识别") + " — 请确认已运行 npm run start:asr", "error");
    setTimeout(() => startListenSession(state), 3000);
  }
}

function startWakeListening() {
  startListenSession("wake");
}

function startControlListening() {
  startListenSession("control");
}

function resumeToControl() {
  isAwake = true;
  listenState = "control";
  appMode = "idle";
  isRecording = false;
  wakeTranscript = "";
  transcript = "";
  setVoiceMode("waiting", "说「开始」进入绘图");
  if (asrWs?.readyState === WebSocket.OPEN) {
    if (requestAsrStart()) {
      setStatus("等待「开始」— 说「开始」后才会录制绘图指令", "listening");
    }
  } else {
    startControlListening();
  }
}

async function grantMicrophone() {
  if (!window.isSecureContext) {
    setStatus("需要在 HTTPS 或 localhost 环境下运行。", "error");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    stream.getTracks().forEach((t) => t.stop());
    micGranted = true;
    permissionOverlay.classList.add("hidden");
    setVoiceMode("waiting", "说「小画」唤醒；画画时「开始」→指令→「结束」");
    setStatus("麦克风已就绪 — 正在启动语音监听…", "partial");
    startWakeListening();
  } catch (err) {
    const msg = err.name === "NotAllowedError"
      ? "麦克风权限被拒绝，请在浏览器设置中允许访问。"
      : (err.message || "无法访问麦克风");
    setStatus(msg, "error");
  }
}

function floatTo16BitPCM(float32Array) {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function resampleTo16k(input, inputRate) {
  if (inputRate === TARGET_SAMPLE_RATE) return input;
  const ratio = inputRate / TARGET_SAMPLE_RATE;
  const length = Math.floor(input.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const idx = i * ratio;
    const i0 = Math.floor(idx);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = idx - i0;
    output[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return output;
}

function stopMic() {
  if (processor) {
    processor.disconnect();
    processor.onaudioprocess = null;
    processor = null;
  }
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
}

async function startMic() {
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(mediaStream);
  processor = audioContext.createScriptProcessor(2048, 1, 1);
  processor.onaudioprocess = (e) => {
    if (!proxyReady || asrWs?.readyState !== WebSocket.OPEN) return;
    if (listenState === "drawing" && !isRecording) return;
    if (listenState !== "wake" && listenState !== "control" && listenState !== "drawing") return;
    const channel = e.inputBuffer.getChannelData(0);
    const resampled = resampleTo16k(channel, audioContext.sampleRate);
    asrWs.send(floatTo16BitPCM(resampled));
  };
  source.connect(processor);
  processor.connect(audioContext.destination);
}

const SKETCH_PARSE_API_URL = "http://" + location.hostname + ":8787/api/parse-sketch-layout";
const RENDER_API_URL = "http://" + location.hostname + ":8787/api/render-sketch";
const CW = canvas.width;
const CH = canvas.height;





function detectPositionAnchor(part, index, prevElement) {
  for (const rule of POSITION_ANCHOR_RULES) {
    if (rule.pattern.test(part)) {
      const coords = POSITION_COORDS[rule.anchor];
      return { anchor: rule.anchor, x: coords.x, y: coords.y };
    }
  }
  if (/旁边|挨着|邻近|附近|边上/.test(part) && prevElement) {
    return {
      anchor: "beside",
      x: Math.min(CW - 100, Math.max(100, prevElement.x + 200)),
      y: prevElement.y,
    };
  }
  if (/(?:在|往)?上方|在上面|在上边/.test(part) && prevElement) {
    return {
      anchor: "above",
      x: prevElement.x,
      y: Math.max(60, prevElement.y - 100),
    };
  }
  if (/(?:在|往)?下方|在下面|在下边/.test(part) && prevElement) {
    return {
      anchor: "below",
      x: prevElement.x,
      y: Math.min(CH - 60, prevElement.y + 100),
    };
  }
  const slot = SKETCH_LAYOUT_SLOTS[index % SKETCH_LAYOUT_SLOTS.length];
  return { anchor: slot.anchor, x: slot.x, y: slot.y };
}

function detectImageryInPart(part) {
  for (const item of IMAGERY_LABELS) {
    if (item.pattern.test(part)) return item;
  }
  return null;
}


function extractImageryNoun(part) {
  const regexMatch = part.match(/(?:画|绘|绘制)(?:一个|一只|一座|一条|一幅)?\s*(.+?)(?:在|靠|旁边|上面|下面|左边|右边|$)/);
  if (regexMatch) {
    const noun = regexMatch[1]
      .replace(IMAGERY_POSITION_WORDS, "")
      .replace(IMAGERY_COLOR_WORDS, "")
      .replace(/大一点|小一点|较大|较小/g, "")
      .replace(/[。，！？、.．]+$/g, "")
      .trim();
    if (noun.length >= 1 && noun.length <= 10) return noun;
  }

  let t = part
    .replace(IMAGERY_NOISE_WORDS, "")
    .replace(IMAGERY_POSITION_WORDS, "")
    .replace(IMAGERY_COLOR_WORDS, "")
    .replace(/大一点|小一点|较大|较小/g, "")
    .replace(/[。，！？、.．]+$/g, "")
    .trim();
  if (t.length >= 1 && t.length <= 10) return t;
  return null;
}

function resolveImageryMatch(part) {
  const known = detectImageryInPart(part);
  if (known) return { label: known.label, glyph: known.glyph };
  const noun = extractImageryNoun(part);
  if (noun) return { label: noun, glyph: "generic" };
  return null;
}

function splitImageryParts(text) {
  return text
    .split(/(?:[。．.!?！？]+|[，,；;]+|然后|接着|再画|再|并且|以及|和)/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function isMeaningfulImageryPart(part) {
  const t = part.trim();
  if (!t) return false;
  return !!(resolveImageryMatch(t) || /画|绘|绘制/.test(t));
}

function countDrawClauses(text) {
  const matches = text.match(/画|绘|绘制/g);
  return matches ? matches.length : 0;
}

function isDuplicateTrailingPart(part, prevElement) {
  if (!prevElement || /画|绘|绘制/.test(part)) return false;
  const match = resolveImageryMatch(part);
  return !!match && match.label === prevElement.label;
}

function formatAnchorLabel(anchor) {
  return ANCHOR_LABELS[anchor] || "中间";
}

function formatSketchElementSummary(el) {
  const bits = [];
  if (el.colorHint) bits.push(el.colorHint);
  bits.push(formatAnchorLabel(el.anchor));
  bits.push(el.label);
  return bits.join("·");
}

function buildSketchPrompt(elements, styleId) {
  if (!elements?.length) return "";
  const parts = elements.map((el) => {
    let phrase = formatAnchorLabel(el.anchor) + "有";
    if (el.colorHint) phrase += el.colorHint + "的";
    phrase += el.label;
    return phrase;
  });
  return getStylePrefix(styleId || renderStyleId) + parts.join("，");
}

function parseImageryLayout(text) {
  const normalized = normalizeInputText(text);
  const parts = splitImageryParts(normalized);
  const elements = [];
  let prev = null;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const match = resolveImageryMatch(part);
    if (!match) continue;
    if (isDuplicateTrailingPart(part, prev)) continue;
    const pos = detectPositionAnchor(part, elements.length, prev);
    const colorInfo = parseSketchColor(part);
    const element = {
      label: match.label,
      glyph: match.glyph,
      anchor: pos.anchor,
      x: pos.x,
      y: pos.y,
      color: colorInfo.color,
      colorHint: colorInfo.colorHint,
      scale: /大一点|较大|大/.test(part) ? 1.25 : /小一点|较小|小/.test(part) ? 0.8 : 1,
    };
    elements.push(element);
    prev = element;
  }

  if (elements.length === 0) {
    const whole = resolveImageryMatch(normalized);
    if (whole) {
      const pos = detectPositionAnchor(normalized, 0, null);
      const colorInfo = parseSketchColor(normalized);
      elements.push({
        label: whole.label,
        glyph: whole.glyph,
        anchor: pos.anchor,
        x: pos.x,
        y: pos.y,
        color: colorInfo.color,
        colorHint: colorInfo.colorHint,
        scale: 1,
      });
    }
  }

  return {
    mode: "sketch",
    elements,
    prompt: buildSketchPrompt(elements),
  };
}



function glyphForLabel(label, suggestedGlyph) {
  if (suggestedGlyph && KNOWN_SKETCH_GLYPHS.has(suggestedGlyph) && suggestedGlyph !== "generic") {
    return suggestedGlyph;
  }
  for (const item of IMAGERY_LABELS) {
    if (item.label === label || item.pattern.test(label)) return item.glyph;
  }
  return "generic";
}

function resolveElementCoords(anchor, index) {
  if (POSITION_COORDS[anchor]) {
    return { anchor, x: POSITION_COORDS[anchor].x, y: POSITION_COORDS[anchor].y };
  }
  const slot = SKETCH_LAYOUT_SLOTS[index % SKETCH_LAYOUT_SLOTS.length];
  return { anchor: slot.anchor, x: slot.x, y: slot.y };
}

function normalizeSketchElement(raw, index) {
  if (!raw?.label) return null;
  const anchor = VALID_POSITION_ANCHORS.has(raw.anchor) ? raw.anchor : "auto";
  const pos = resolveElementCoords(anchor === "auto" ? SKETCH_LAYOUT_SLOTS[index % SKETCH_LAYOUT_SLOTS.length].anchor : anchor, index);
  const colorText = raw.colorHint || raw.color || "";
  const colorInfo = colorText ? parseSketchColor(String(colorText)) : parseSketchColor("");
  const glyph = glyphForLabel(raw.label, raw.glyph);
  return {
    label: String(raw.label).trim(),
    glyph,
    anchor: pos.anchor,
    x: typeof raw.x === "number" ? Math.min(CW - 40, Math.max(40, raw.x)) : pos.x,
    y: typeof raw.y === "number" ? Math.min(CH - 40, Math.max(40, raw.y)) : pos.y,
    color: colorInfo.color,
    colorHint: colorInfo.colorHint,
    scale: raw.scale || 1,
  };
}

function normalizeSketchLayout(raw) {
  const elements = (raw.elements || [])
    .map((el, i) => normalizeSketchElement(el, i))
    .filter(Boolean);
  return {
    mode: "sketch",
    elements,
    prompt: raw.prompt || buildSketchPrompt(elements),
  };
}

function needsSketchLLMFallback(text, layout) {
  if (!layout?.elements?.length) return true;
  const normalized = normalizeInputText(text);
  const parts = splitImageryParts(normalized);
  const meaningfulParts = parts.filter(isMeaningfulImageryPart);
  if (meaningfulParts.length >= 2 && layout.elements.length < meaningfulParts.length) {
    return true;
  }
  const drawClauseCount = countDrawClauses(normalized);
  if (drawClauseCount >= 2 && layout.elements.length < drawClauseCount) {
    return true;
  }
  return false;
}

const sketchLlmCache = new Map();

async function parseSketchLayoutWithLLM(text) {
  const cacheKey = normalizeInputText(text);
  if (sketchLlmCache.has(cacheKey)) {
    return sketchLlmCache.get(cacheKey);
  }
  const response = await fetch(SKETCH_PARSE_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: cacheKey }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || "草图 AI 解析失败");
  }
  const result = await response.json();
  sketchLlmCache.set(cacheKey, result);
  if (sketchLlmCache.size > LLM_CACHE_MAX) {
    sketchLlmCache.delete(sketchLlmCache.keys().next().value);
  }
  return result;
}

async function resolveSketchLayout(text) {
  const ruleLayout = parseImageryLayout(text);
  if (!needsSketchLLMFallback(text, ruleLayout)) {
    sessionTiming.source = "规则";
    return ruleLayout;
  }
  try {
    const llmRaw = await parseSketchLayoutWithLLM(text);
    sessionTiming.source = "AI";
    return normalizeSketchLayout(llmRaw);
  } catch (err) {
    console.warn("Sketch LLM fallback failed:", err);
    sessionTiming.source = ruleLayout.elements.length ? "规则" : "失败";
    return ruleLayout;
  }
}

function isSketchDrawCommand(text) {
  const normalized = normalizeInputText(text);
  return (
    DRAW_INTENT.test(normalized) ||
    /我想画|我要画|帮我画|给我画/.test(normalized)
  );
}

function validateSketchLayout(text, layout) {
  if (!layout?.elements?.length) {
    return {
      ok: false,
      msg: "没识别到意象，请说清楚画什么，例如：靠左画一只猪，旁边画一棵树 — " + RETRY_HINT,
    };
  }
  return { ok: true };
}


function applySketchStyle(strokeColor) {
  ctx.save();
  ctx.strokeStyle = strokeColor || SKETCH_STYLE.strokeStyle;
  ctx.fillStyle = "transparent";
  ctx.lineWidth = SKETCH_STYLE.lineWidth;
  ctx.globalAlpha = SKETCH_STYLE.globalAlpha;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

function resetSketchStyle() {
  ctx.restore();
}

function sketchStroke() {
  ctx.stroke();
}


function hasDedicatedSketchGlyph(glyph) {
  return glyph && glyph !== "generic" && Object.prototype.hasOwnProperty.call(SKETCH_GLYPH_DRAWERS, glyph);
}

function drawSketchElement(el) {
  if (hasDedicatedSketchGlyph(el.glyph)) {
    drawSketchGlyph(el.glyph, el.x, el.y, el.scale, el.label, el.color);
    return;
  }
  drawSketchGeneric(el.x, el.y, el.scale, el.label, el.color);
}

function drawSketchPig(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.ellipse(x, y + 8 * s, 42 * s, 28 * s, 0, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.arc(x + 38 * s, y - 18 * s, 16 * s, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.moveTo(x + 30 * s, y - 32 * s);
  ctx.lineTo(x + 36 * s, y - 44 * s);
  ctx.lineTo(x + 42 * s, y - 30 * s);
  sketchStroke();
  for (const dx of [-22, -8, 8, 22]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * s, y + 30 * s);
    ctx.lineTo(x + dx * s, y + 48 * s);
    sketchStroke();
  }
}

function drawSketchTree(x, y, scale) {
  const s = scale || 1;
  const h = 55 * s;
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.lineTo(x - 38 * s, y + 8 * s);
  ctx.lineTo(x + 38 * s, y + 8 * s);
  ctx.closePath();
  sketchStroke();
  ctx.strokeRect(x - 8 * s, y + 8 * s, 16 * s, 42 * s);
}

function drawSketchSun(x, y, scale) {
  const s = scale || 1;
  const r = 28 * s;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  sketchStroke();
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * 2 * i) / 8;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * (r + 6 * s), y + Math.sin(angle) * (r + 6 * s));
    ctx.lineTo(x + Math.cos(angle) * (r + 20 * s), y + Math.sin(angle) * (r + 20 * s));
    sketchStroke();
  }
}

function drawSketchCloud(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.arc(x - 20 * s, y, 14 * s, 0, Math.PI * 2);
  ctx.arc(x, y - 10 * s, 18 * s, 0, Math.PI * 2);
  ctx.arc(x + 22 * s, y, 15 * s, 0, Math.PI * 2);
  sketchStroke();
}

function drawSketchFlower(x, y, scale) {
  const s = scale || 1;
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI * 2 * i) / 6;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 14 * s, y + Math.sin(angle) * 14 * s, 8 * s, 0, Math.PI * 2);
    sketchStroke();
  }
  ctx.beginPath();
  ctx.arc(x, y, 6 * s, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.moveTo(x, y + 8 * s);
  ctx.lineTo(x, y + 38 * s);
  sketchStroke();
}

function drawSketchCar(x, y, scale) {
  const s = scale || 1;
  ctx.strokeRect(x - 50 * s, y - 12 * s, 100 * s, 28 * s);
  ctx.beginPath();
  ctx.moveTo(x - 28 * s, y - 12 * s);
  ctx.lineTo(x - 14 * s, y - 28 * s);
  ctx.lineTo(x + 24 * s, y - 28 * s);
  ctx.lineTo(x + 38 * s, y - 12 * s);
  sketchStroke();
  for (const dx of [-32, 32]) {
    ctx.beginPath();
    ctx.arc(x + dx * s, y + 20 * s, 12 * s, 0, Math.PI * 2);
    sketchStroke();
  }
}

function drawSketchDog(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.ellipse(x, y + 6 * s, 34 * s, 20 * s, 0, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.arc(x + 32 * s, y - 10 * s, 14 * s, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.moveTo(x + 40 * s, y - 4 * s);
  ctx.lineTo(x + 54 * s, y + 2 * s);
  sketchStroke();
}

function drawSketchCat(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.ellipse(x, y + 10 * s, 30 * s, 18 * s, 0, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.arc(x + 28 * s, y - 8 * s, 13 * s, 0, Math.PI * 2);
  sketchStroke();
  for (const sign of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + (28 + sign * 6) * s, y - 20 * s);
    ctx.lineTo(x + (28 + sign * 14) * s, y - 32 * s);
    ctx.lineTo(x + (28 + sign * 2) * s, y - 18 * s);
    sketchStroke();
  }
}

function drawSketchRabbit(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.ellipse(x, y + 12 * s, 26 * s, 20 * s, 0, 0, Math.PI * 2);
  sketchStroke();
  for (const sign of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + sign * 10 * s, y - 28 * s, 7 * s, 22 * s, 0, 0, Math.PI * 2);
    sketchStroke();
  }
}

function drawSketchBird(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.moveTo(x - 24 * s, y);
  ctx.quadraticCurveTo(x, y - 18 * s, x + 28 * s, y);
  ctx.quadraticCurveTo(x, y + 10 * s, x - 24 * s, y);
  sketchStroke();
  ctx.beginPath();
  ctx.moveTo(x - 6 * s, y - 4 * s);
  ctx.lineTo(x - 20 * s, y - 16 * s);
  sketchStroke();
}

function drawSketchFish(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.ellipse(x, y, 36 * s, 20 * s, 0, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.moveTo(x - 36 * s, y);
  ctx.lineTo(x - 56 * s, y - 14 * s);
  ctx.lineTo(x - 56 * s, y + 14 * s);
  ctx.closePath();
  sketchStroke();
}

function drawSketchMonkey(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.arc(x, y, 24 * s, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.arc(x - 26 * s, y - 4 * s, 10 * s, 0, Math.PI * 2);
  ctx.arc(x + 26 * s, y - 4 * s, 10 * s, 0, Math.PI * 2);
  sketchStroke();
  ctx.beginPath();
  ctx.arc(x, y + 6 * s, 10 * s, 0, Math.PI * 2);
  sketchStroke();
}

function drawSketchHouse(x, y, scale) {
  const s = scale || 1;
  ctx.beginPath();
  ctx.moveTo(x, y - 42 * s);
  ctx.lineTo(x - 40 * s, y + 4 * s);
  ctx.lineTo(x + 40 * s, y + 4 * s);
  ctx.closePath();
  sketchStroke();
  ctx.strokeRect(x - 34 * s, y + 4 * s, 68 * s, 46 * s);
}

function drawSketchGeneric(x, y, scale, label, strokeColor) {
  const s = scale || 1;
  const w = 88 * s;
  const h = 56 * s;
  applySketchStyle(strokeColor);
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  sketchStroke();
  ctx.setLineDash([]);
  if (label) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = strokeColor || "#6b7280";
    ctx.font = Math.round(15 * s) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y);
    ctx.restore();
  }
  resetSketchStyle();
}

const SKETCH_GLYPH_DRAWERS = {
  pig: drawSketchPig,
  tree: drawSketchTree,
  sun: drawSketchSun,
  cloud: drawSketchCloud,
  flower: drawSketchFlower,
  car: drawSketchCar,
  dog: drawSketchDog,
  cat: drawSketchCat,
  rabbit: drawSketchRabbit,
  bird: drawSketchBird,
  fish: drawSketchFish,
  monkey: drawSketchMonkey,
  house: drawSketchHouse,
  generic: drawSketchGeneric,
};

function drawSketchGlyph(glyph, x, y, scale, label, strokeColor) {
  const drawer = SKETCH_GLYPH_DRAWERS[glyph];
  if (!drawer) return;
  applySketchStyle(strokeColor);
  if (glyph === "generic") {
    drawer(x, y, scale || 1, label, strokeColor);
  } else {
    drawer(x, y, scale || 1);
  }
  resetSketchStyle();
}

function redrawFromSketchLayout(layout) {
  if (!layout?.elements?.length) return;
  clearCanvasSurface();
  canvasMode = "sketch";
  for (const el of layout.elements) {
    drawSketchElement(el);
  }
  pushHistory();
}


async function handleRecognizedText(text) {
  if (tryEditCommand(text)) {
    resumeToControl();
    return;
  }

  const drawingText = stripControlPhrases(text);
  if (!drawingText) {
    if (containsEndCommand(text)) {
      setStatus("已结束 — 说「开始」继续绘图", "result");
    } else {
      setStatus("（未识别到绘图内容）— 说「开始」后描述要画的内容 — " + RETRY_HINT, "result");
    }
    resumeToControl();
    return;
  }
  setStatus(drawingText + "（解析中…）", "partial");
  try {
    const parseStart = performance.now();

    if (!isSketchDrawCommand(drawingText)) {
      setStatus(
        "没听清绘图指令，请重新说：开始 → 描述意象与位置 → 结束 — " + RETRY_HINT,
        "result"
      );
      resumeToControl();
      return;
    }

    const layout = await resolveSketchLayout(drawingText);
    sessionTiming.parseMs = performance.now() - parseStart;
    const validation = validateSketchLayout(drawingText, layout);
    if (validation.ok) {
      const drawStart = performance.now();
      redrawFromSketchLayout(layout);
      sketchLayout = layout;
      canvasMode = "sketch";
      sessionTiming.drawMs = performance.now() - drawStart;
      if (sessionTiming.asrEnd) {
        sessionTiming.responseMs = performance.now() - sessionTiming.asrEnd;
      }
      setVoiceMode("sketch", "草图已更新 — 说「生成」或切换到渲染模式");
      const summary = layout.elements.map(formatSketchElementSummary).join("；");
      const promptText = layout.prompt || buildSketchPrompt(layout.elements);
      updatePromptPanels(drawingText, promptText);
      addUiHistoryEntry(drawingText, "✓ " + summary);
      setStatus(
        "✓ 草图已更新：" + summary + formatTimingSuffix(),
        "result"
      );
    } else {
      setStatus(validation.msg, "result");
    }
  } catch (err) {
    setStatus(getParseFailureMessage(drawingText) + " — " + RETRY_HINT, "error");
  }
  resumeToControl();
}


function connectAsrProxy() {
  return new Promise((resolve, reject) => {
    if (asrWs?.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    if (asrWs) {
      asrWs.onclose = null;
      asrWs.onmessage = null;
      try { asrWs.close(); } catch (_) { /* ignore */ }
      asrWs = null;
    }
    asrWs = new WebSocket(ASR_WS_URL);
    asrWs.onopen = () => resolve();
    asrWs.onerror = () => reject(new Error("无法连接语音识别代理"));
    asrWs.onclose = () => {
      asrStarting = false;
      proxyReady = false;
      if (!micGranted) return;
      if (listenState === "drawing" && isRecording) {
        isRecording = false;
        listenState = "control";
        appMode = "idle";
        setVoiceMode("waiting", "说「开始」进入绘图");
        setStatus("语音识别连接已断开", "error");
        resumeToControl();
      } else if (listenState !== "drawing") {
        setTimeout(() => startListenSession(listenState === "control" ? "control" : "wake"), 1500);
      }
    };
    asrWs.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === "ready") {
        asrStarting = false;
        proxyReady = true;
        if (listenState === "drawing") {
          setStatus("正在聆听 — 说出绘图指令，说完说「结束」", "listening");
        } else if (listenState === "control") {
          setStatus("等待「开始」— 说「开始」后才会录制绘图指令", "listening");
        } else {
          setStatus("等待「小画」唤醒 — 绘图录音未开始", "listening");
        }
        return;
      }

      if (listenState !== "drawing") {
        if (msg.type === "partial" || msg.type === "final") {
          handleControlAsrText(msg.text || "", msg.type === "final");
        } else if (msg.type === "finished") {
          asrStarting = false;
          proxyReady = false;
          if (listenState === "control") {
            startControlListening();
          } else {
            startWakeListening();
          }
        } else if (msg.type === "error") {
          asrStarting = false;
          proxyReady = false;
          setStatus(msg.message || "语音识别出错", "error");
          setTimeout(() => startListenSession(listenState === "control" ? "control" : "wake"), 2000);
        }
        return;
      }

      if (msg.type === "partial") {
        const partial = msg.text || "";
        if (containsEndCommand(partial) || containsEndCommand(transcript + partial)) {
          stopRecording();
          return;
        }
        setStatus((transcript + partial) || "正在识别…", "partial");
        return;
      }

      if (msg.type === "final") {
        if (msg.text) transcript += msg.text;
        if (containsEndCommand(transcript)) {
          stopRecording();
          return;
        }
        setStatus(transcript || msg.text || "正在识别…", "partial");
        return;
      }

      if (msg.type === "finished") {
        asrStarting = false;
        proxyReady = false;
        isRecording = false;
        listenState = "control";
        appMode = "idle";
        sessionTiming.asrEnd = performance.now();
        handleRecognizedText(transcript);
        return;
      }

      if (msg.type === "error") {
        asrStarting = false;
        proxyReady = false;
        isRecording = false;
        listenState = "control";
        appMode = "idle";
        setStatus(msg.message || "语音识别出错", "error");
        resumeToControl();
      }
    };
  });
}


function stopRecording() {
  if (!isRecording || listenState !== "drawing") return;
  isRecording = false;
  asrStarting = false;
  proxyReady = false;
  setStatus("正在完成识别…", "partial");

  if (asrWs?.readyState === WebSocket.OPEN) {
    asrWs.send(JSON.stringify({ type: "stop" }));
  } else {
    handleRecognizedText(transcript);
  }
}

grantMicBtn.addEventListener("click", grantMicrophone);

modeSketchBtn.addEventListener("click", () => {
  setAppDrawMode("sketch");
  setStatus("已切换到草图模式", "result");
  if (!isRecording && listenState !== "drawing") {
    setVoiceMode("waiting", "草图模式 — 说「开始」录制构图描述");
  }
});
modeRenderBtn.addEventListener("click", () => {
  setAppDrawMode("render");
  setStatus("已切换到渲染模式 — 点击或说「生成」开始渲染", "result");
});
generateBtn.addEventListener("click", () => triggerGenerate());
rebuildPromptBtn.addEventListener("click", () => refreshPromptFromLayout());

initStylePresetButtons();
updateModeSwitchUI();

document.addEventListener("keydown", (e) => {
  if (e.key === " " || e.key === "Enter") e.preventDefault();
});

setVoiceMode("waiting", "请先授权麦克风以启用纯语音控制");
setStatus("请先允许麦克风，之后全程使用语音操作", "partial");
