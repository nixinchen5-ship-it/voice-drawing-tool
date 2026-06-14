import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");

const headEnd = html.indexOf("</head>");
const bodyStart = html.indexOf("<body>");
const scriptStart = html.lastIndexOf("<script>");

if (headEnd < 0 || bodyStart < 0 || scriptStart < 0) {
  throw new Error("Failed to parse index.html structure");
}

const shell = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AI语音绘图工具</title>
  <link rel="stylesheet" href="css/styles.css">
</head>
${html.slice(bodyStart, scriptStart).trimEnd()}
  <script type="module" src="js/main.js"></script>
</body>
</html>
`;

writeFileSync(join(root, "index.html"), shell, "utf8");
console.log("index.html shell:", shell.split("\n").length, "lines");
