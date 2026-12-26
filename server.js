'use strict';
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const { Game, loadQuestions } = require('./lib/game');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');

const questions = loadQuestions(path.join(__dirname, 'questions'));
const game = new Game({ questions, statsFile: path.join(__dirname, 'data', 'stats.json') });

// ---------- network helpers ----------
function lanAddress() {
  if (process.env.JOIN_HOST) return process.env.JOIN_HOST;
  const nets = os.networkInterfaces();
  const preferred = ['en0', 'en1', 'eth0', 'wlan0'];
  const all = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) all.push({ name, address: i.address });
    }
  }
  all.sort((a, b) => {
    const pa = preferred.indexOf(a.name); const pb = preferred.indexOf(b.name);
    return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
  });
  return all.length ? all[0].address : 'localhost';
}

function isLocal(addr) {
  if (!addr) return false;
  const a = String(addr).replace(/^::ffff:/, '');
  if (a === '127.0.0.1' || a === '::1') return true;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.address === a) return true;
  }
  return false;
}

const joinUrl = `http://${lanAddress()}:${PORT}`;
let qrDataUrl = '';
let qrClassicUrl = '';

// family.json lists the portraits (public/family/*.jpg). Name is optional: it fills the join form for that person.
function readFamily() {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'family.json'), 'utf8'));
    return list.filter((f) => f && f.id && f.file && fs.existsSync(path.join(PUBLIC, 'family', f.file)))
      .map((f) => ({ id: String(f.id), name: String(f.name || '').slice(0, 14), url: `/family/${f.file}` }));
  } catch (e) { return []; }
}

// ---------- http ----------
const app = express();
app.disable('x-powered-by');
app.use(express.static(PUBLIC, { index: false }));
app.get('/api/family', (req, res) => res.json(readFamily()));
app.use('/voice', express.static(path.join(__dirname, 'voice')));
app.use('/qimg', express.static(path.join(__dirname, 'questions', 'img')));
app.get('/favicon.ico', (req, res) => res.sendStatus(204));
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC, 'play.html')));
app.get('/demo', (req, res) => {
  if (!isLocal(req.socket.remoteAddress)) return res.status(403).send('The demo page can only be opened on the computer running the game.');
  res.sendFile(path.join(PUBLIC, 'demo.html'));
});
app.get('/host', (req, res) => {
  if (!isLocal(req.socket.remoteAddress)) {
    return res.status(403).send('The host screen can only be opened on the computer running the game.');
  }
  res.sendFile(path.join(PUBLIC, 'host.html'));
});
app.get('/api/stats', (req, res) => {
  if (!isLocal(req.socket.remoteAddress)) return res.sendStatus(403);
  res.json(questions.map((q) => {
    const s = game.stats.get(q.id);
    return { id: q.id, target: q.tier, asked: s.asked, correct: s.correct, actual: s.asked ? Math.round((s.correct / s.asked) * 100) : null };
  }));
});

const server = http.createServer(app);
const io = new Server(server);
const hostNs = io.of('/host');
const { Autoplay } = require('./lib/autoplay');
const autoplay = new Autoplay(game);
const playNs = io.of('/play');

hostNs.use((socket, next) => {
  if (isLocal(socket.handshake.address)) return next();
  next(new Error('Host controls are only available on the host computer.'));
});

// ---------- host sockets ----------
hostNs.on('connection', (socket) => {
  socket.emit('info', { joinUrl, qr: qrDataUrl, qrClassic: qrClassicUrl, family: readFamily() });
  socket.emit('state', game.hostState());
  const reply = (ack, result) => { if (typeof ack === 'function') ack(result || { ok: true }); };
  socket.on('start', (_, ack) => reply(ack, game.start()));
  socket.on('next', (_, ack) => reply(ack, game.next()));
  socket.on('reveal', (_, ack) => { game.forceReveal(); reply(ack); });
  socket.on('skipIntro', (_, ack) => { game.skipIntro(); reply(ack); });
  socket.on('reinstate', (id, ack) => { game.reinstate(id); reply(ack); });
  socket.on('resolveDispute', (d, ack) => { game.resolveDispute(String(d && d.id), !!(d && d.accept)); reply(ack); });
  socket.on('revealDone', () => game.revealDone());
  socket.on('reset', (_, ack) => { autoplay.stop('Stopped'); game.reset(); reply(ack); });
  socket.on('demoStart', (cfg, ack) => reply(ack, autoplay.start(cfg)));
  socket.on('demoStop', (_, ack) => { autoplay.stop('Stopped'); reply(ack); });
  socket.on('demoStatus', (_, ack) => reply(ack, autoplay.status()));
  socket.on('kick', (id, ack) => reply(ack, { ok: game.kick(String(id)) }));
  socket.on('settings', (s, ack) => { game.setSettings(s || {}); reply(ack); });
});

// ---------- player sockets ----------
const socketsPerToken = new Map();
const bump = (token, d) => {
  const n = (socketsPerToken.get(token) || 0) + d;
  if (n <= 0) socketsPerToken.delete(token); else socketsPerToken.set(token, n);
  return n;
};

playNs.on('connection', (socket) => {
  socket.on('join', (data, ack) => {
    const { name, token, portrait, portraits } = data || {};
    // One phone can play for several people (a team): the faces they ticked, in the order the family list shows them.
    const wanted = [].concat(portraits || portrait || []);
    const picks = readFamily().filter((f) => wanted.includes(f.id));
    const names = picks.map((f) => f.name).filter(Boolean);
    const teamName = names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names[0];
    const res = game.join(name || teamName || '', token, picks.map((f) => f.url));
    if (!res.ok) return typeof ack === 'function' && ack({ ok: false, error: res.error });
    if (socket.data.token) bump(socket.data.token, -1);
    socket.data.token = res.player.token;
    bump(res.player.token, 1);
    game.setConnected(res.player.token, true);
    if (typeof ack === 'function') ack({ ok: true, token: res.player.token });
    socket.emit('state', game.playerState(res.player.token));
  });
  socket.on('answer', (choice) => { if (socket.data.token) game.select(socket.data.token, choice); });
  socket.on('pass', () => { if (socket.data.token) game.usePass(socket.data.token); });
  socket.on('dispute', () => { if (socket.data.token) game.dispute(socket.data.token); });
  socket.on('lock', (text) => { if (socket.data.token) game.lock(socket.data.token, text); });
  socket.on('disconnect', () => {
    const t = socket.data.token;
    if (t && bump(t, -1) === 0) game.setConnected(t, false);
  });
});

game.on('kicked', (token) => {
  for (const s of playNs.sockets.values()) {
    if (s.data.token === token) { s.emit('kicked'); s.data.token = null; }
  }
  socketsPerToken.delete(token);
});

// Push fresh state to everyone whenever anything changes (coalesced).
let pending = false;
game.on('change', () => {
  if (pending) return;
  pending = true;
  setImmediate(() => {
    pending = false;
    hostNs.emit('state', game.hostState());
    for (const s of playNs.sockets.values()) {
      if (!s.data.token) continue;
      const st = game.playerState(s.data.token);
      if (st) s.emit('state', st);
    }
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. Try: PORT=3001 npm start`);
  else console.error(e);
  process.exit(1);
});

QRCode.toDataURL(joinUrl, { margin: 0, width: 480, color: { dark: '#ffffffee', light: '#00000000' } })
  .then((url) => { qrDataUrl = url; return QRCode.toDataURL(joinUrl, { margin: 1, width: 480, color: { dark: '#0b1020', light: '#ffffff' } }); })
  .then((url) => { qrClassicUrl = url; })
  .catch((e) => console.error('QR code failed:', e.message))
  .finally(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(require('./lib/banner').banner());
      console.log('  The Family 1% Club is running\n');
      console.log(`  Host screen (open on this Mac):  http://localhost:${PORT}/host`);
      console.log(`  Phones join at:                  ${joinUrl}`);
      console.log(`  Questions loaded: ${questions.length}\n`);
    });
  });
