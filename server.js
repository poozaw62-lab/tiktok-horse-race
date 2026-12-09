const http = require('http');
const https = require('https');
const { URL } = require('url');
const WebSocket = require('ws');
const { WebcastPushConnection } = require('tiktok-live-connector');

const PORT = process.env.PORT || 10000;
const PUBLIC_BASE_URL = process.env.PUBLIC_URL || 'https://tiktok-horse-race-2.onrender.com';

function fetchImageBuffer(targetUrl, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (!targetUrl || redirectCount > 5) {
      return reject(new Error('Invalid or redirected URL'));
    }

    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (e) {
      return reject(new Error('Malformed URL'));
    }

    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://www.tiktok.com/'
        }
      },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          const nextUrl = new URL(res.headers.location, parsed).toString();
          res.resume();
          return resolve(fetchImageBuffer(nextUrl, redirectCount + 1));
        }

        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`Image status ${res.statusCode}`));
        }

        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            buffer: Buffer.concat(chunks),
            contentType: res.headers['content-type'] || 'image/jpeg'
          });
        });
      }
    );

    req.on('error', reject);
    req.setTimeout(8000, () => {
      req.destroy(new Error('Image fetch timeout'));
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url && req.url.startsWith('/avatar')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const parsedReq = new URL(req.url, `http://localhost:${PORT}`);
      const imgUrl = parsedReq.searchParams.get('url');
      const { buffer, contentType } = await fetchImageBuffer(imgUrl);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600'
      });
      res.end(buffer);
    } catch (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Avatar unavailable');
    }
    return;
  }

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

    const rawAvatar = data.profilePictureUrl || '';
    const proxiedAvatar = rawAvatar
      ? `${PUBLIC_BASE_URL}/avatar?url=${encodeURIComponent(rawAvatar)}`
      : '';

    const payload = {
      type: 'tiktok_gift',
      username: data.uniqueId || 'viewer',
      nickname: data.nickname || data.uniqueId || 'Viewer',
      giftName: data.giftName || 'Gift',
      repeatCount: data.repeatCount || 1,
      diamondCount: data.diamondCount || 1,
      avatarUrl: proxiedAvatar || rawAvatar,
      rawAvatarUrl: rawAvatar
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
