import { createServer } from "http";
import { randomUUID } from "crypto";
import { WebSocketServer, WebSocket } from "ws";
import dotenv from "dotenv";

dotenv.config();

const API_KEY = process.env.DASHSCOPE_API_KEY;
const PORT = Number(process.env.ASR_PROXY_PORT || 8787);
const DASHSCOPE_URL = "wss://dashscope.aliyuncs.com/api-ws/v1/inference";
const MODEL = "paraformer-realtime-v2";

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
    header: {
      action: "run-task",
      task_id: taskId,
      streaming: "duplex",
    },
    payload: {
      task_group: "audio",
      task: "asr",
      function: "recognition",
      model: MODEL,
      parameters: {
        format: "pcm",
        sample_rate: 16000,
        language_hints: ["zh"],
      },
      input: {},
    },
  };
}

function createFinishTaskMessage(taskId) {
  return {
    header: {
      action: "finish-task",
      task_id: taskId,
      streaming: "duplex",
    },
    payload: { input: {} },
  };
}

const httpServer = createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("DashScope ASR proxy is running. WebSocket: ws://127.0.0.1:" + PORT + "/asr");
});

const wss = new WebSocketServer({ server: httpServer, path: "/asr" });

wss.on("connection", (clientWs) => {
  let dashWs = null;
  let taskId = null;
  let taskReady = false;

  function closeDashScope() {
    taskReady = false;
    taskId = null;
    if (dashWs) {
      dashWs.removeAllListeners();
      if (dashWs.readyState === WebSocket.OPEN || dashWs.readyState === WebSocket.CONNECTING) {
        dashWs.close();
      }
      dashWs = null;
    }
  }

  function connectDashScope() {
    return new Promise((resolve, reject) => {
      dashWs = new WebSocket(DASHSCOPE_URL, {
        headers: {
          Authorization: "Bearer " + API_KEY,
          "X-DashScope-DataInspection": "enable",
        },
      });

      dashWs.on("open", () => resolve());
      dashWs.on("error", (err) => reject(err));

      dashWs.on("message", (data) => {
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
          closeDashScope();
          return;
        }

        if (event === "task-failed") {
          sendJson(clientWs, {
            type: "error",
            message: msg.header?.error_message || "语音识别任务失败",
          });
          closeDashScope();
        }
      });

      dashWs.on("close", () => {
        taskReady = false;
        dashWs = null;
      });
    });
  }

  async function startTask() {
    closeDashScope();
    taskId = randomUUID();
    taskReady = false;

    try {
      await connectDashScope();
      dashWs.send(JSON.stringify(createRunTaskMessage(taskId)));
    } catch (err) {
      sendJson(clientWs, { type: "error", message: "连接 DashScope 失败：" + err.message });
      closeDashScope();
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
  console.log("DashScope ASR proxy: ws://127.0.0.1:" + PORT + "/asr");
  console.log("Model: " + MODEL);
});
