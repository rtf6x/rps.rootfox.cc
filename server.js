const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3803;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// ---- Site meta locals ----
app.use((req, res, next) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  res.locals.baseUrl = baseUrl;
  res.locals.siteName = 'Socket RPS';
  res.locals.meta = {
    title: 'Камень–Ножницы–Бумага — Socket RPS',
    desc: 'Создай комнату, скопируй ссылку и играй в реальном времени. Без регистрации и без базы данных.',
    url: `${baseUrl}${req.originalUrl || '/'}`,
    image: `${baseUrl}/logo.png`
  };
  next();
});

// ===== In-memory rooms (no DB) =====
/**
 * rooms: Map<roomId, {
 *   id: string,
 *   players: Map<socketId, { id: string, name: string, ready: boolean, inRound: boolean, choice: 'rock'|'paper'|'scissors'|null }>,
 *   hostId: string|null,
 *   phase: 'lobby'|'countdown'|'reveal',
 *   isPublic: boolean,
 *   roundPlayers: Set<string>,
 *   countdownRemaining: number,
 *   countdownTimer: NodeJS.Timeout|null,
 *   revealTimer: NodeJS.Timeout|null,
 *   createdAt: number,
 *   updatedAt: number
 * }>
 */
const rooms = new Map();

const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

function makeRoomId() { return crypto.randomUUID().split('-')[0]; }
function ensureRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    const now = Date.now();
    room = {
      id: roomId,
      players: new Map(),
      hostId: null,
      phase: 'lobby',
      isPublic: true,
      roundPlayers: new Set(),
      countdownRemaining: 0,
      countdownTimer: null,
      revealTimer: null,
      createdAt: now,
      updatedAt: now
    };
    rooms.set(roomId, room);
  }
  return room;
}
function touch(room){ room.updatedAt = Date.now(); }
function clearTimers(room){
  if (room.countdownTimer) clearInterval(room.countdownTimer);
  room.countdownTimer = null;
  if (room.revealTimer) clearTimeout(room.revealTimer);
  room.revealTimer = null;
}
function getPublicRoomState(room){
  return {
    id: room.id,
    phase: room.phase,
    hostId: room.hostId,
    isPublic: room.isPublic,
    countdownRemaining: room.countdownRemaining || 0,
    playerCount: room.players.size,
    players: Array.from(room.players.entries()).map(([sid, p]) => ({
      id: sid, name: p.name, ready: p.ready, inRound: p.inRound
    }))
  };
}
function broadcastRoom(roomId){
  const room = rooms.get(roomId);
  if (!room) return;
  io.to(roomId).emit('roomState', getPublicRoomState(room));
}

function decideWinners(room){
  const entries = Array.from(room.players.entries()).filter(([sid, p]) => p.inRound);
  const choices = entries.map(([sid, p]) => p.choice).filter(Boolean);
  const distinct = Array.from(new Set(choices));
  if (distinct.length !== 2) return { winnerChoice: null, winners: [] };
  const [a, b] = distinct;
  const winnerChoice = BEATS[a] === b ? a : b;
  const winners = entries.filter(([sid, p]) => p.choice === winnerChoice).map(([sid]) => sid);
  return { winnerChoice, winners };
}
function resetToLobby(room){
  clearTimers(room);
  room.phase = 'lobby';
  room.countdownRemaining = 0;
  room.roundPlayers.clear();
  for (const [, p] of room.players) { p.ready = false; p.inRound = false; p.choice = null; }
  touch(room);
}
function startGame(roomId, countdownSeconds = 7, revealSeconds = 5){
  const room = rooms.get(roomId); if (!room) return;
  clearTimers(room);
  room.roundPlayers = new Set(
    Array.from(room.players.entries()).filter(([sid, p]) => p.ready).map(([sid]) => sid)
  );
  if (room.roundPlayers.size < 2) { resetToLobby(room); broadcastRoom(roomId); return; }
  for (const [sid, p] of room.players) { p.inRound = room.roundPlayers.has(sid); p.choice = null; }
  room.phase = 'countdown'; room.countdownRemaining = countdownSeconds; touch(room);
  io.to(roomId).emit('gameStarting', { seconds: room.countdownRemaining }); broadcastRoom(roomId);

  room.countdownTimer = setInterval(() => {
    const r = rooms.get(roomId); if (!r) return clearInterval(room.countdownTimer);
    r.countdownRemaining -= 1;
    if (r.countdownRemaining > 0) {
      io.to(roomId).emit('tick', { seconds: r.countdownRemaining });
    } else {
      clearInterval(r.countdownTimer); r.countdownTimer = null;
      const result = decideWinners(r);
      const resultsPayload = Array.from(r.players.entries())
        .filter(([sid, p]) => p.inRound)
        .map(([sid, p]) => ({ id: sid, name: p.name, choice: p.choice }));
      r.phase = 'reveal'; touch(r);
      io.to(roomId).emit('results', { winnerChoice: result.winnerChoice, winnerIds: result.winners, players: resultsPayload });
      r.revealTimer = setTimeout(() => { const rr = rooms.get(roomId); if (!rr) return; resetToLobby(rr); broadcastRoom(roomId); }, revealSeconds * 1000);
    }
  }, 1000);
}

// ===== Routes =====
app.get('/', (req, res) => {
  const meta = { ...res.locals.meta, title: 'Камень–Ножницы–Бумага — играй онлайн с друзьями', url: `${res.locals.baseUrl}/` };
  res.render('index', { meta, siteName: res.locals.siteName });
});
app.get('/create', (req, res) => res.redirect(`/r/${makeRoomId()}`));
app.get('/r/:roomId', (req, res) => {
  const roomId = (req.params.roomId || '').toLowerCase();
  const meta = {
    ...res.locals.meta,
    title: `Комната ${roomId} — Socket RPS`,
    desc: 'Отметь «Готов» и сыграй раунд в камень-ножницы-бумагу! 🎮',
    url: `${res.locals.baseUrl}/r/${roomId}`
  };
  res.render('room', { roomId, meta, siteName: res.locals.siteName });
});
// Public rooms for homepage
app.get('/api/rooms', (req, res) => {
  const list = Array.from(rooms.values())
    .filter(r => r.isPublic && r.players.size > 0)
    .map(r => ({ id: r.id, players: r.players.size, updatedAt: r.updatedAt }))
    .sort((a, b) => (b.players - a.players) || (b.updatedAt - a.updatedAt));
  res.json(list);
});

// ===== Socket.IO =====
io.on('connection', (socket) => {
  socket.on('joinRoom', ({ roomId, name }) => {
    roomId = String(roomId || '').toLowerCase(); if (!roomId) return;
    const room = ensureRoom(roomId);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.name = String(name || '').trim().slice(0,24) || `Игрок-${Math.random().toString(36).slice(2,6)}`;
    room.players.set(socket.id, { id: socket.id, name: socket.data.name, ready: false, inRound: false, choice: null });
    if (!room.hostId) room.hostId = socket.id;
    touch(room); broadcastRoom(roomId);
  });

  socket.on('setName', (newName) => {
    const roomId = socket.data.roomId; const room = rooms.get(roomId); if (!room) return;
    const p = room.players.get(socket.id); if (!p) return;
    p.name = String(newName || '').trim().slice(0,24) || p.name; touch(room); broadcastRoom(roomId);
  });

  socket.on('setReady', (isReady) => {
    const roomId = socket.data.roomId; const room = rooms.get(roomId);
    if (!room || room.phase !== 'lobby') return;
    const p = room.players.get(socket.id); if (!p) return;
    p.ready = !!isReady; touch(room); broadcastRoom(roomId);
    const players = Array.from(room.players.values());
    const readyCount = players.filter(pl => pl.ready).length;
    if (readyCount >= 2 && readyCount === players.length) startGame(roomId);
  });

  socket.on('setVisibility', (isPublic) => {
    const roomId = socket.data.roomId; const room = rooms.get(roomId);
    if (!room) return; if (room.hostId !== socket.id) return;
    room.isPublic = !!isPublic; touch(room); broadcastRoom(roomId);
  });

  socket.on('choose', (choice) => {
    const roomId = socket.data.roomId; const room = rooms.get(roomId);
    if (!room || room.phase !== 'countdown') return;
    const p = room.players.get(socket.id); if (!p || !p.inRound) return;
    if (!['rock','paper','scissors'].includes(choice)) return;
    if (room.countdownRemaining > 0) { p.choice = choice; touch(room); }
  });

  socket.on('disconnect', () => {
    const roomId = socket.data.roomId; const room = rooms.get(roomId); if (!room) return;
    room.players.delete(socket.id);
    if (room.hostId === socket.id) {
      const first = room.players.keys().next();
      room.hostId = first.done ? null : first.value;
    }
    if (room.players.size === 0) { clearTimers(room); rooms.delete(roomId); }
    else { touch(room); broadcastRoom(roomId); }
  });
});

server.listen(PORT, () => console.log(`RPS running at http://localhost:${PORT}`));
