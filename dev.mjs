import { spawn } from "node:child_process";

const children = [];

function run(label, command, args) {
  const child = spawn(command, args, { stdio: "inherit", shell: true });
  children.push(child);
  child.on("exit", (code) => {
    if (code && code !== 0) {
      console.error(`[dev] ${label} exited with code ${code}`);
      shutdown(code);
    }
  });
}

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("[dev] Starting ASR proxy on :8787 and static server on :3000");
run("asr", "node", ["server.js"]);
run("web", "npx", ["--yes", "serve", ".", "-l", "3000"]);
