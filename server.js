import { createServer } from "http";
import { randomUUID } from "crypto";
import { WebSocketServer, WebSocket } from "ws";
import dotenv from "dotenv";

dotenv.config();

const API_KEY = process.env.DASHSCOPE_API_KEY;
const PORT = Number(process.env.ASR_PROXY_PORT || 8787);
const DASHSCOPE_WS_URL = "wss://dashscope.aliyuncs.com/api-ws/v1/inference";
const DASHSCOPE_CHAT_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const WANX_IMAGE_URL = "https://dashscope.aliyuncs.com/api/v1/services/aigc/image2image/image-synthesis";
const WANX_TASK_BASE_URL = "https://dashscope.aliyuncs.com/api/v1/tasks/";
const ASR_MODEL = "paraformer-realtime-v2";
const LLM_MODEL = process.env.DASHSCOPE_LLM_MODEL || "qwen-turbo";
const WANX_MODEL = process.env.DASHSCOPE_WANX_MODEL || "wanx2.1-imageedit";
const RENDER_POLL_INTERVAL_MS = Number(process.env.RENDER_POLL_INTERVAL_MS || 2000);
const RENDER_POLL_MAX_ATTEMPTS = Number(process.env.RENDER_POLL_MAX_ATTEMPTS || 60);
const WANX_MIN_PX = 512;
const WANX_MAX_PX = 4096;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const LLM_SYSTEM_PROMPT = `你是语音绘图指令解析器。画布尺寸为 800x500，原点在左上角，x 向右，y 向下。
根据用户的中文自然语言，输出 JSON 对象，格式：
{"shapes":[{"type":"circle|ellipse|rectangle|triangle|line|star|arrow|arc|polygon","x":400,"y":250,"color":"black","radius":50,"width":100,"height":80,"size":100,"radiusX":60,"radiusY":40,"x1":100,"y1":100,"x2":500,"y2":300,"points":5,"sides":6,"length":120,"direction":"right"}]}

规则：
- 只输出 JSON，不要 markdown 或其他文字
- type 必选；color 默认 black；位置未说明时合理布局，可多个图形
- circle 用 radius；ellipse 用 radiusX/radiusY；rectangle 用 width/height；triangle 用 size；line 用 x1/y1/x2/y2
- star 用 points(默认5) 和 radius；arrow 用 length 和 direction(right/left/up/down)；arc 用 radius；polygon 用 sides 和 radius
- 复合场景如房子：三角形在上、矩形在下，分别给出坐标`;

const SKETCH_LLM_SYSTEM_PROMPT = `你是语音草图构图解析器。画布尺寸为 800x500，原点在左上角，x 向右，y 向下。
根据用户中文描述，输出 JSON 对象，格式：
{"elements":[{"label":"狐狸","glyph":"generic","anchor":"left","colorHint":"橙色","scale":1,"parts":[{"type":"body","shape":"ellipse"},{"type":"head","shape":"circle"},{"type":"ear","style":"pointy","count":2},{"type":"tail","style":"bushy"},{"type":"leg","count":4}]}],"prompt":"根据线稿构图生成温暖可爱的插画..."}

规则：
- 只输出 JSON，不要 markdown 或其他文字
- label 为意象中文名（开放词表）
- parts 必选：用简笔零件组合表达意象特征，不必画完整细节。零件 type 可选：
  body, head, ear, leg, tail, wing, fin, trunk, crown, roof, wall, sun, cloud, flower, wheel, cabin, fuselage, beak, arm, serpent, ray
- 零件属性：shape(ellipse|circle|rect|triangle)、style(pointy|round|bushy|long|short|fork|swept)、count(数字)
- 示例：狐狸→body+head+pointy ear+bushy tail+legs；树→crown(triangle)+trunk；飞机→fuselage+wing(swept)
- anchor 必选；colorHint 可选；scale 默认 1
- 多个意象拆成多个 elements
- prompt 简述构图与颜色，供后续生图使用`;

if (!API_KEY) {
  console.error("错误：请在 .env 中设置 DASHSCOPE_API_KEY");
  process.exit(1);
}

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function createRunTaskMessage(taskId) {
  return {
    header: { action: "run-task", task_id: taskId, streaming: "duplex" },
    payload: {
      task_group: "audio",
      task: "asr",
      function: "recognition",
      model: ASR_MODEL,
      parameters: { format: "pcm", sample_rate: 16000, language_hints: ["zh"] },
      input: {},
    },
  };
}

function createFinishTaskMessage(taskId) {
  return {
    header: { action: "finish-task", task_id: taskId, streaming: "duplex" },
    payload: { input: {} },
  };
}

async function parseDrawingWithLLM(text) {
  const response = await fetch(DASHSCOPE_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [
        { role: "system", content: LLM_SYSTEM_PROMPT },
        { role: "user", content: text },
      ],
      temperature: 0.1,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error("LLM 请求失败：" + response.status + " " + errText);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || "";
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("LLM 未返回有效 JSON");
  const parsed = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(parsed.shapes)) throw new Error("LLM 返回格式无效");
  return parsed;
}

async function parseSketchLayoutWithLLM(text) {
  const response = await fetch(DASHSCOPE_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [
        { role: "system", content: SKETCH_LLM_SYSTEM_PROMPT },
        { role: "user", content: text },
      ],
      temperature: 0.1,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error("LLM 请求失败：" + response.status + " " + errText);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || "";
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("LLM 未返回有效 JSON");
  const parsed = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(parsed.elements)) throw new Error("LLM 返回格式无效");
  return parsed;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getDataUrlImageDimensions(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return null;
  const buf = Buffer.from(dataUrl.slice(comma + 1), "base64");
  if (buf.length < 24) return null;
  if (buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return null;
}

function assertWanxImageDimensions(dataUrl) {
  const dims = getDataUrlImageDimensions(dataUrl);
  if (!dims) return;
  const { width, height } = dims;
  if (
    width < WANX_MIN_PX || height < WANX_MIN_PX
    || width > WANX_MAX_PX || height > WANX_MAX_PX
  ) {
    throw new Error(
      "草图尺寸 " + width + "×" + height
        + " 不符合万相要求（宽高均需在 " + WANX_MIN_PX + "–" + WANX_MAX_PX + " 像素之间）"
    );
  }
}

function extractWanxErrorMessage(errText) {
  try {
    const parsed = JSON.parse(errText);
    return parsed.message || parsed.error?.message || parsed.code || errText;
  } catch {
    return errText;
  }
}

async function submitSketchRenderTask(prompt, sketchDataUrl) {
  const response = await fetch(WANX_IMAGE_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + API_KEY,
      "Content-Type": "application/json",
      "X-DashScope-Async": "enable",
    },
    body: JSON.stringify({
      model: WANX_MODEL,
      input: {
        function: "doodle",
        prompt,
        base_image_url: sketchDataUrl,
      },
      parameters: {
        n: 1,
        is_sketch: true,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(extractWanxErrorMessage(errText));
  }

  const data = await response.json();
  const taskId = data.output?.task_id;
  if (!taskId) throw new Error("万相未返回 task_id");
  return taskId;
}

async function pollSketchRenderTask(taskId) {
  for (let attempt = 0; attempt < RENDER_POLL_MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(RENDER_POLL_INTERVAL_MS);

    const response = await fetch(WANX_TASK_BASE_URL + taskId, {
      headers: { Authorization: "Bearer " + API_KEY },
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error("查询渲染任务失败：" + response.status + " " + errText);
    }

    const data = await response.json();
    const status = data.output?.task_status;

    if (status === "SUCCEEDED") {
      const result = data.output?.results?.find((item) => item.url);
      if (!result?.url) throw new Error("渲染成功但未返回图片 URL");
      return { imageUrl: result.url, taskId, usage: data.usage };
    }

    if (status === "FAILED") {
      throw new Error(data.output?.message || data.output?.code || "渲染任务失败");
    }
  }

  throw new Error("渲染超时，请稍后重试");
}

async function fetchImageAsDataUrl(imageUrl) {
  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error("下载渲染结果失败：" + response.status);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get("content-type") || "image/png";
  return "data:" + contentType + ";base64," + buffer.toString("base64");
}

async function renderSketchWithWanx(prompt, sketchDataUrl) {
  const taskId = await submitSketchRenderTask(prompt, sketchDataUrl);
  const { imageUrl, usage } = await pollSketchRenderTask(taskId);
  const imageDataUrl = await fetchImageAsDataUrl(imageUrl);
  return { imageUrl, imageDataUrl, taskId, usage };
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

const httpServer = createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (req.method === "POST" && req.url === "/api/parse-drawing") {
    try {
      const body = await readRequestBody(req);
      const { text } = JSON.parse(body || "{}");
      if (!text || typeof text !== "string") {
        res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "缺少 text 字段" }));
        return;
      }
      const result = await parseDrawingWithLLM(text);
      res.writeHead(200, { ...CORS_HEADERS, "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (err) {
      res.writeHead(500, { ...CORS_HEADERS, "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/parse-sketch-layout") {
    try {
      const body = await readRequestBody(req);
      const { text } = JSON.parse(body || "{}");
      if (!text || typeof text !== "string") {
        res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "缺少 text 字段" }));
        return;
      }
      const result = await parseSketchLayoutWithLLM(text);
      res.writeHead(200, { ...CORS_HEADERS, "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (err) {
      res.writeHead(500, { ...CORS_HEADERS, "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/render-sketch") {
    try {
      const body = await readRequestBody(req);
      const { prompt, sketchDataUrl } = JSON.parse(body || "{}");
      if (!prompt || typeof prompt !== "string") {
        res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "缺少 prompt 字段" }));
        return;
      }
      if (!sketchDataUrl || typeof sketchDataUrl !== "string") {
        res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "缺少 sketchDataUrl 字段" }));
        return;
      }
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(sketchDataUrl)) {
        res.writeHead(400, { ...CORS_HEADERS, "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "sketchDataUrl 须为 data:image/...;base64,... 格式" }));
        return;
      }
      assertWanxImageDimensions(sketchDataUrl);
      const result = await renderSketchWithWanx(prompt.trim(), sketchDataUrl);
      res.writeHead(200, { ...CORS_HEADERS, "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (err) {
      res.writeHead(500, { ...CORS_HEADERS, "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(
    "DashScope proxy running.\n" +
    "WebSocket ASR: ws://127.0.0.1:" + PORT + "/asr\n" +
    "LLM parse: POST http://127.0.0.1:" + PORT + "/api/parse-drawing\n" +
    "Sketch layout: POST http://127.0.0.1:" + PORT + "/api/parse-sketch-layout\n" +
    "Sketch render: POST http://127.0.0.1:" + PORT + "/api/render-sketch"
  );
});

const wss = new WebSocketServer({ server: httpServer, path: "/asr" });

function safeCloseWebSocket(ws) {
  if (!ws) return;
  try {
    if (ws.readyState === WebSocket.CONNECTING) {
      ws.terminate();
    } else if (ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
  } catch {
    // CONNECTING 时 close() 可能抛错，terminate 后忽略即可
  }
}

wss.on("connection", (clientWs) => {
  let dashWs = null;
  let taskId = null;
  let taskReady = false;
  let startBusy = false;
  let pendingStart = false;

  function closeDashScope() {
    taskReady = false;
    taskId = null;
    if (!dashWs) return;
    const ws = dashWs;
    dashWs = null;
    safeCloseWebSocket(ws);
  }

  function connectDashScope() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(DASHSCOPE_WS_URL, {
        headers: {
          Authorization: "Bearer " + API_KEY,
          "X-DashScope-DataInspection": "enable",
        },
      });
      dashWs = ws;
      let settled = false;

      const finish = (ok, err) => {
        if (settled) return;
        settled = true;
        if (ok) resolve();
        else reject(err || new Error("DashScope 连接已关闭"));
      };

      ws.on("open", () => {
        if (dashWs !== ws) {
          finish(false, new Error("DashScope 连接已取消"));
          return;
        }
        finish(true);
      });

      ws.on("error", (err) => finish(false, err));

      ws.on("message", (data) => {
        if (dashWs !== ws) return;

        let msg;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          return;
        }

        const event = msg.header?.event;

        if (event === "task-started") {
          taskReady = true;
          sendJson(clientWs, { type: "ready" });
          return;
        }

        if (event === "result-generated") {
          const sentence = msg.payload?.output?.sentence;
          if (!sentence || sentence.heartbeat) return;
          sendJson(clientWs, {
            type: sentence.sentence_end ? "final" : "partial",
            text: sentence.text || "",
          });
          return;
        }

        if (event === "task-finished") {
          taskReady = false;
          sendJson(clientWs, { type: "finished" });
          if (dashWs === ws) dashWs = null;
          safeCloseWebSocket(ws);
          return;
        }

        if (event === "task-failed") {
          sendJson(clientWs, {
            type: "error",
            message: msg.header?.error_message || "语音识别任务失败",
          });
          if (dashWs === ws) dashWs = null;
          safeCloseWebSocket(ws);
        }
      });

      ws.on("close", () => {
        taskReady = false;
        if (dashWs === ws) dashWs = null;
        finish(false, new Error("DashScope 连接已关闭"));
      });
    });
  }

  async function startTask() {
    if (startBusy) {
      pendingStart = true;
      return;
    }
    startBusy = true;

    try {
      do {
        pendingStart = false;
        closeDashScope();
        const currentTaskId = randomUUID();
        taskId = currentTaskId;
        taskReady = false;

        try {
          await connectDashScope();
          if (dashWs?.readyState === WebSocket.OPEN && taskId === currentTaskId) {
            dashWs.send(JSON.stringify(createRunTaskMessage(currentTaskId)));
          }
        } catch (err) {
          closeDashScope();
          if (!pendingStart) {
            sendJson(clientWs, { type: "error", message: "连接 DashScope 失败：" + err.message });
          }
        }
      } while (pendingStart);
    } finally {
      startBusy = false;
    }
  }

  function finishTask() {
    if (dashWs?.readyState === WebSocket.OPEN && taskId) {
      dashWs.send(JSON.stringify(createFinishTaskMessage(taskId)));
    } else {
      sendJson(clientWs, { type: "finished" });
      closeDashScope();
    }
  }

  clientWs.on("message", (data, isBinary) => {
    if (!isBinary) {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (msg.type === "start") startTask();
      else if (msg.type === "stop") finishTask();
      return;
    }

    if (taskReady && dashWs?.readyState === WebSocket.OPEN) {
      dashWs.send(data);
    }
  });

  clientWs.on("close", () => {
    closeDashScope();
  });
});

httpServer.listen(PORT, "127.0.0.1", () => {
  console.log("DashScope proxy: ws://127.0.0.1:" + PORT + "/asr");
  console.log("LLM parse:    http://127.0.0.1:" + PORT + "/api/parse-drawing");
  console.log("Sketch layout: http://127.0.0.1:" + PORT + "/api/parse-sketch-layout");
  console.log("Sketch render: http://127.0.0.1:" + PORT + "/api/render-sketch");
  console.log("ASR model: " + ASR_MODEL + " | LLM: " + LLM_MODEL + " | Wanx: " + WANX_MODEL);
});
