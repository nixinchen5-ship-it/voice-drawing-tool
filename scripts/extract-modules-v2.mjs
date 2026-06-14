import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lines = readFileSync(join(root, "js", "app.clean.js"), "utf8").split("\n");

function slice(a, b) {
  return lines.slice(a - 1, b).join("\n");
}

function exportify(block) {
  return block.replace(/^const /gm, "export const ");
}

const configParts = [
  exportify(slice(1, 2)),
  exportify(slice(26, 57)),
  exportify(slice(61, 64)),
  exportify(slice(66, 66)),
  exportify(slice(68, 74)),
  exportify(slice(79, 81)),
  exportify(slice(121, 121)),
  exportify(slice(152, 155)),
  exportify(slice(352, 353)),
  exportify(slice(780, 786)),
  exportify(slice(830, 830)),
  exportify(slice(847, 861)),
  exportify(slice(863, 915)),
  exportify(slice(956, 958)),
  exportify(slice(1091, 1100)),
  exportify(slice(1224, 1228)),
  "export const LLM_CACHE_MAX = 50;",
];

writeFileSync(join(root, "js", "config.js"), configParts.join("\n\n") + "\n", "utf8");

const textFns = [
  slice(789, 827),
  slice(832, 840),
  slice(843, 845),
  slice(505, 507),
]
  .join("\n\n")
  .replace(/^function /gm, "export function ")
  .replace(/^const TRAD_TO_SIMP/gm, "const TRAD_TO_SIMP")
  .replace(/^const ASR_TYPO_FIXES/gm, "const ASR_TYPO_FIXES");

writeFileSync(
  join(root, "js", "text-normalize.js"),
  `import { RETRY_HINT, COLOR_MAP, COLOR_HINT_ORDER } from "./config.js";\n\n${textFns}\n`,
  "utf8"
);

const drop = [
  [1, 2],
  [26, 57],
  [61, 64],
  [66, 66],
  [68, 74],
  [79, 81],
  [121, 121],
  [152, 155],
  [352, 353],
  [505, 507],
  [780, 786],
  [789, 845],
  [830, 830],
  [847, 915],
  [956, 958],
  [1091, 1100],
  [1224, 1228],
]
  .sort((a, b) => b[0] - a[0])
  .filter(([a, b], i, arr) => {
    // merge overlapping drops
    return true;
  });

// dedupe overlapping ranges
const merged = [];
for (const [a, b] of drop.sort((x, y) => x[0] - y[0])) {
  if (!merged.length || merged[merged.length - 1][1] < a - 1) {
    merged.push([a, b]);
  } else {
    merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b);
  }
}

let appLines = [...lines];
for (const [a, b] of merged.sort((x, y) => y[0] - x[0])) {
  appLines.splice(a - 1, b - a + 1);
}

const imports = `/**
 * 前端主逻辑：UI、语音状态机、草图解析/绘制、万相渲染
 * 常量 → config.js | 文本规范化 → text-normalize.js
 */
import {
  ASR_WS_URL, TARGET_SAMPLE_RATE, STYLE_PRESETS, HELP_TEXT, RETRY_HINT,
  WAKE_PATTERN, START_PATTERN, END_PATTERN, HELP_PATTERN, SKETCH_MODE_PATTERN,
  RENDER_MODE_PATTERN, GENERATE_PATTERN, RENDER_MAX_WAIT_SEC, RENDER_CLIENT_TIMEOUT_MS,
  MAX_UI_HISTORY, MAX_HISTORY, UNDO_PATTERN, REDO_PATTERN, CLEAR_PATTERN, SAVE_PATTERN,
  WANX_MIN_PX, WANX_MAX_PX, DRAW_INTENT, COLOR_MAP, COLOR_HINT_ORDER,
  IMAGERY_LABELS, SKETCH_LAYOUT_SLOTS, POSITION_COORDS, POSITION_ANCHOR_RULES, ANCHOR_LABELS,
  IMAGERY_NOISE_WORDS, IMAGERY_POSITION_WORDS, IMAGERY_COLOR_WORDS,
  KNOWN_SKETCH_GLYPHS, VALID_POSITION_ANCHORS, LLM_CACHE_MAX, SKETCH_STYLE,
} from "./config.js";
import {
  normalizeInputText, parseSketchColor, getParseFailureMessage, normalizeVoiceText,
} from "./text-normalize.js";

`;

writeFileSync(join(root, "js", "app.js"), imports + appLines.join("\n"), "utf8");
writeFileSync(join(root, "js", "main.js"), 'import "./app.js";\n', "utf8");

console.log("app.js:", appLines.length, "lines");
