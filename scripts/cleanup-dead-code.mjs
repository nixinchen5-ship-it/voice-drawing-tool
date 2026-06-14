import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lines = readFileSync(join(root, "js", "app.legacy.js"), "utf8").split("\n");

function removeRange(start, end) {
  // 1-based inclusive
  lines.splice(start - 1, end - start + 1);
}

// Remove in reverse order to preserve line numbers
const ranges = [
  [2521, 2543], // startRecording
  [2402, 2404], // resumeIdleListening
  [2334, 2341], // llmCache, executeCommands
  [1825, 2074], // drawPart* + drawSketchFromParts
  [1669, 1800], // vector shape drawing
  [1520, 1668], // vector parse pipeline
  [1258, 1385], // parts assembly data (VALID_PART_TYPES..normalizeParts)
  [860, 1013],  // parseSize .. vector getParseFailureMessage
  [841, 846],   // parseColor (vector only)
  [789, 799],   // SHAPE_DEFS
  [775, 775],   // PARSE_API_URL
];

for (const [a, b] of ranges) removeRange(a, b);

const imageryIdx = lines.findIndex((l) => l.includes("const IMAGERY_LABELS"));
if (imageryIdx < 0) throw new Error("const IMAGERY_LABELS not found");
const simplified = [
  "      function getParseFailureMessage(text) {",
  '        return "没识别到构图意象，请说清楚画什么、在什么位置，例如：靠左画一只红色的猪 — " + RETRY_HINT;',
  "      }",
  "",
];
lines.splice(imageryIdx, 0, ...simplified);

// Dedent: remove 6 leading spaces from each line (legacy indent)
const cleaned = lines
  .map((line) => line.replace(/^      /, ""))
  .join("\n")
  .replace(/\n{3,}/g, "\n\n")
  .trim() + "\n";

writeFileSync(join(root, "js", "app.clean.js"), cleaned, "utf8");
console.log("Cleaned lines:", cleaned.split("\n").length);
