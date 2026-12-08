const http = require('http');
const { WebSocketServer } = require('ws');
const { WebcastPushConnection } = require('tiktok-live-connector');

// ⚠️ အောက်က 'YOUR_TIKTOK_USERNAME' နေရာမှာ ကိုယ့် TikTok username ပြောင်းထည့်ပါ (@ မပါရပါ)
const TIKTOK_USERNAME = 'YOUR_TIKTOK_USERNAME';

const server = http.createServer((req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/plain',
    'Access-Control-Allow-Origin': '*'
  });
  res.end('TikTok Live Horse Racing Server is Running!');
});

const wss = new WebSocketServer({ server });

function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(msg);
    }
  });
}

const tiktokLive = new WebcastPushConnection(TIKTOK_USERNAME);

function connectTikTok() {
  console.log(`Connecting to TikTok Live: ${TIKTOK_USERNAME}...`);
  tiktokLive
    .connect()
    .then((state) => {
      console.log(`Successfully connected to TikTok Live! Room ID: ${state.roomId}`);
      broadcast({ type: 'status', message: 'Connected to TikTok Live' });
    })
    .catch((err) => {
      console.log(`Connection failed: ${err.message}. Retrying in 10s...`);
      setTimeout(connectTikTok, 10000);
    });
}

tiktokLive.on('chat', (data) => {
  const text = (data.comment || '').trim();
  broadcast({
    type: 'comment',
    comment: text,
    nickname: data.nickname,
    uniqueId: data.uniqueId,
    profilePictureUrl: data.profilePictureUrl || ''
  });
});

tiktokLive.on('gift', (data) => {
  if (data.giftType === 1 && !data.repeatEnd) return;
  const repeatCount = data.repeatCount || 1;
  const diamondPerGift = data.diamondCount || 1;
  broadcast({
    type: 'gift',
    giftName: data.giftName,
    repeatCount,
    diamondCount: diamondPerGift * repeatCount,
    nickname: data.nickname,
    uniqueId: data.uniqueId,
    profilePictureUrl: data.profilePictureUrl || ''
  });
});

tiktokLive.on('streamEnd', () => {
  console.log('Stream ended by host.');
  broadcast({ type: 'status', message: 'Stream ended' });
  setTimeout(connectTikTok, 10000);
});

tiktokLive.on('disconnected', () => {
  console.log('Disconnected from TikTok Live. Reconnecting...');
  setTimeout(connectTikTok, 5000);
});

connectTikTok();

const PORT = process.env.PORT || 8080;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server is running on port ${PORT}`);
});
