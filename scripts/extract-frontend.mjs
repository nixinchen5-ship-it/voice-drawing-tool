import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");

const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
const scriptMatch = html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
if (!styleMatch || !scriptMatch) throw new Error("Failed to parse index.html");

let js = scriptMatch[1].trim();
// Remove IIFE wrapper
js = js.replace(/^\(function \(\) \{\s*/, "").replace(/\s*\}\)\(\);\s*$/, "");

mkdirSync(join(root, "css"), { recursive: true });
mkdirSync(join(root, "js"), { recursive: true });
writeFileSync(join(root, "css", "styles.css"), styleMatch[1].trim() + "\n", "utf8");
writeFileSync(join(root, "js", "app.legacy.js"), js + "\n", "utf8");
console.log("Extracted css and js");
