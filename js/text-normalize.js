import { RETRY_HINT, COLOR_MAP, COLOR_HINT_ORDER } from "./config.js";

export function normalizeText(text) {
  return text.trim().replace(/[。，！？、.\s]+$/g, "");
}

const TRAD_TO_SIMP = {
  畫: "画", 繪: "绘", 圓: "圆", 園: "圆", 紅: "红", 藍: "蓝", 綠: "绿",
  黃: "黄", 橢: "椭", 長: "长", 線: "线", 個: "个", 橫: "横", 豎: "竖",
  顆: "颗", 們: "们",
};

const ASR_TYPO_FIXES = [
  ["化圆", "画圆"], ["化一个圆", "画一个圆"], ["话圆", "画圆"], ["画元", "画圆"],
  ["画园", "画圆"], ["圆型", "圆形"], ["方型", "方形"], ["矩型", "矩形"],
  ["三角型", "三角形"], ["星型", "星形"],
];

export function toSimplified(text) {
  return text.replace(/./g, (c) => TRAD_TO_SIMP[c] || c);
}

export function fixAsrTypos(text) {
  let t = text;
  for (const [wrong, right] of ASR_TYPO_FIXES) {
    t = t.split(wrong).join(right);
  }
  return t;
}

export function applyShapeSynonyms(text) {
  return text
    .replace(/画个圈/g, "画个圆")
    .replace(/画一圈/g, "画一个圆")
    .replace(/方块/g, "方形")
    .replace(/正方(?!形)/g, "正方形");
}

export function normalizeInputText(text) {
  return applyShapeSynonyms(fixAsrTypos(toSimplified(normalizeText(text))));
}

export function parseSketchColor(text) {
  for (const key of COLOR_HINT_ORDER) {
    if (text.includes(key)) {
      const colorHint = key.length === 1 ? key + "色" : key;
      return { color: COLOR_MAP[key], colorHint };
    }
  }
  return { color: "#9ca3af", colorHint: "" };
}

export function getParseFailureMessage(text) {
  return "没识别到构图意象，请说清楚画什么、在什么位置，例如：靠左画一只红色的猪 — " + RETRY_HINT;
}

export function normalizeVoiceText(text) {
  return text.trim().replace(/\s+/g, "").replace(/[。，！？、.]+$/g, "");
}
