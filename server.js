const http = require('http');
const WebSocket = require('ws');
const { WebcastPushConnection } = require('tiktok-live-connector');

const PORT = process.env.PORT || 10000;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('TikTok Live Laser Plotter WebSocket Server is running.');
});

const wss = new WebSocket.Server({ server });

let activeConnection = null;
let activeUsername = '';

function broadcast(payload) {
  const message = JSON.stringify(payload);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

function disconnectCurrent(reason = 'disconnected') {
  if (activeConnection) {
    try {
      activeConnection.disconnect();
    } catch (e) {}
    activeConnection = null;
  }
  if (activeUsername) {
    broadcast({
      type: 'live_status',
      status: 'offline',
      username: activeUsername,
      reason
    });
  }
}

async function connectToTikTokLive(username) {
  const cleanUsername = String(username || '').trim().replace(/^@/, '');
  if (!cleanUsername) {
    broadcast({
      type: 'live_status',
      status: 'offline',
      username: '',
      reason: 'missing_username'
    });
    return;
  }

  if (activeConnection) {
    try {
      activeConnection.disconnect();
    } catch (e) {}
    activeConnection = null;
  }

  activeUsername = cleanUsername;
  broadcast({
    type: 'live_status',
    status: 'connecting',
    username: cleanUsername
  });

  const tiktokConnection = new WebcastPushConnection(cleanUsername, {
    enableExtendedGiftInfo: true
  });
  activeConnection = tiktokConnection;

  tiktokConnection.on('gift', (data) => {
    if (data.giftType === 1 && !data.repeatEnd) {
      return;
    }

    const payload = {
      type: 'tiktok_gift',
      username: data.uniqueId || 'viewer',
      nickname: data.nickname || data.uniqueId || 'Viewer',
      giftName: data.giftName || 'Gift',
      repeatCount: data.repeatCount || 1,
      diamondCount: data.diamondCount || 1,
      avatarUrl: data.profilePictureUrl || ''
    };

    console.log('Gift received:', payload.username, payload.giftName, 'x' + payload.repeatCount);
    broadcast(payload);
  });

  tiktokConnection.on('streamEnd', () => {
    console.log('Stream ended for:', cleanUsername);
    disconnectCurrent('stream_end');
  });

  tiktokConnection.on('disconnected', () => {
    console.log('Disconnected from:', cleanUsername);
    if (activeConnection === tiktokConnection) {
      activeConnection = null;
      broadcast({
        type: 'live_status',
        status: 'offline',
        username: cleanUsername,
        reason: 'disconnected'
      });
    }
  });

  tiktokConnection.on('error', (err) => {
    console.error('TikTok connection error:', err && err.message ? err.message : err);
  });

  try {
    await tiktokConnection.connect();
    console.log('Connected to TikTok Live:', cleanUsername);
    broadcast({
      type: 'live_status',
      status: 'live',
      username: cleanUsername
    });
  } catch (err) {
    console.error('Failed to connect to TikTok Live:', err && err.message ? err.message : err);
    if (activeConnection === tiktokConnection) {
      activeConnection = null;
    }
    broadcast({
      type: 'live_status',
      status: 'offline',
      username: cleanUsername,
      reason: 'offline_or_error'
    });
  }
}

wss.on('connection', (ws) => {
  ws.send(
    JSON.stringify({
      type: 'live_status',
      status: activeConnection ? 'live' : 'offline',
      username: activeUsername
    })
  );

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }

    if (msg.type === 'connect_live' || msg.action === 'connect') {
      connectToTikTokLive(msg.username || msg.uniqueId || activeUsername);
    } else if (msg.type === 'disconnect_live' || msg.action === 'disconnect') {
      disconnectCurrent('manual_disconnect');
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});
