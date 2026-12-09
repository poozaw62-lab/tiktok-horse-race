import http from "http";
import { WebSocketServer } from "ws";
import { WebcastPushConnection } from "tiktok-live-connector";

const PORT = process.env.PORT || 10000;
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");
});

const wss = new WebSocketServer({ server });

function parseUsername(raw) {
  if (!raw) return "";
  const str = String(raw).trim();
  const match = str.match(/tiktok\.com\/@([A-Za-z0-9._]+)/i);
  if (match && match[1]) return match[1];
  return str.replace(/^@+/, "").split(/[/?#]/)[0].trim();
}

wss.on("connection", (ws, req) => {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  let username = parseUsername(
    reqUrl.searchParams.get("user") ||
      reqUrl.searchParams.get("username") ||
      reqUrl.searchParams.get("link") ||
      ""
  );

  let tiktokConn = null;

  function sendJson(obj) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  async function connectTikTok(targetUser) {
    if (tiktokConn) {
      try {
        tiktokConn.disconnect();
      } catch (e) {}
      tiktokConn = null;
    }

    if (!targetUser) {
      sendJson({ type: "live_status", status: "no_user", message: "No username" });
      return;
    }

    sendJson({ type: "live_status", status: "connecting", username: targetUser });
    tiktokConn = new WebcastPushConnection(targetUser);

    tiktokConn.on("connected", (state) => {
      sendJson({
        type: "live_status",
        status: "live",
        username: targetUser,
        roomId: state?.roomId || ""
      });
    });

    tiktokConn.on("disconnected", () => {
      sendJson({ type: "live_status", status: "offline", username: targetUser });
    });

    tiktokConn.on("streamEnd", () => {
      sendJson({ type: "live_status", status: "offline", username: targetUser });
    });

    tiktokConn.on("error", (err) => {
      sendJson({
        type: "live_status",
        status: "offline",
        username: targetUser,
        error: err?.message || "Connection error"
      });
    });

    tiktokConn.on("gift", (data) => {
      if (data.giftType === 1 && !data.repeatEnd) return;
      sendJson({
        type: "gift",
        uniqueId: data.uniqueId,
        nickname: data.nickname,
        profilePictureUrl: data.profilePictureUrl || "",
        diamondCount: data.diamondCount || 1,
        repeatCount: data.repeatCount || 1
      });
    });

    try {
      await tiktokConn.connect();
    } catch (err) {
      sendJson({
        type: "live_status",
        status: "offline",
        username: targetUser,
        error: err?.message || "Live not active"
      });
    }
  }

  connectTikTok(username);

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg && (msg.type === "connect_live" || msg.type === "set_user")) {
        username = parseUsername(msg.username || msg.user || msg.link || "");
        connectTikTok(username);
      }
    } catch (e) {}
  });

  ws.on("close", () => {
    if (tiktokConn) {
      try {
        tiktokConn.disconnect();
      } catch (e) {}
      tiktokConn = null;
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
