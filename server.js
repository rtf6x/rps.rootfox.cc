// server.js
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const {Server} = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3803;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// ---- Site meta locals (for OG/Twitter/canonical) ----
app.use((req, res, next) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  res.locals.baseUrl = baseUrl;
  res.locals.siteName = 'Socket RPS';
  res.locals.defaultOgImage = `${baseUrl}/img/og.png`;
  res.locals.meta = {
    title: 'Камень–Ножницы–Бумага — Socket RPS',
    desc: 'Создай комнату, скопируй ссылку и играй в реальном времени. Без регистрации и без базы данных.',
    url: `${baseUrl}${req.originalUrl || '/'}`,
    image: `${baseUrl}/img/og.png`
  };
  next();
});

// ===== In-memory rooms (no DB) =====
/**
 * rooms: Map<roomId, {
 *   id: string,
 *   players: Map<socketIdOrBotId, { id: string, name: string, ready: boolean, inRound: boolean, choice: 'rock'|'paper'|'scissors'|null }>,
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

// ---- Bot helpers ----
const BOT_NAME = '🤖 Bot';
const BEATS = {rock: 'scissors', paper: 'rock', scissors: 'paper'};

const botIdFor = (roomId) => `bot_${roomId}`;
const isBotId = (id) => typeof id === 'string' && id.startsWith('bot_');

function humanCount(room) {
  let c = 0;
  for (const id of room.players.keys()) if (!isBotId(id)) c++;
  return c;
}

function firstHumanId(room) {
  for (const id of room.players.keys()) if (!isBotId(id)) return id;
  return null;
}

function touch(room) {
  room.updatedAt = Date.now();
}

function clearTimers(room) {
  if (room.countdownTimer) clearInterval(room.countdownTimer);
  room.countdownTimer = null;
  if (room.revealTimer) clearTimeout(room.revealTimer);
  room.revealTimer = null;
}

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

// Add or remove bot depending on number of humans
function ensureBotPresence(room) {
  const botId = botIdFor(room.id);
  const humans = humanCount(room);
  const hasBot = room.players.has(botId);

  if (humans === 1 && !hasBot) {
    room.players.set(botId, {id: botId, name: BOT_NAME, ready: true, inRound: false, choice: null});
    // never assign host to bot
    if (!room.hostId) room.hostId = firstHumanId(room);
    touch(room);
  } else if ((humans >= 2 || humans === 0) && hasBot) {
    room.players.delete(botId);
    // if no humans -> room will be deleted by caller
    touch(room);
  }
}

function randomChoice() {
  const opts = ['rock', 'paper', 'scissors'];
  return opts[Math.floor(Math.random() * opts.length)];
}

function getPublicRoomState(room) {
  return {
    id: room.id,
    phase: room.phase,
    hostId: room.hostId,
    isPublic: room.isPublic,
    countdownRemaining: room.countdownRemaining || 0,
    players: Array.from(room.players.entries()).map(([sid, p]) => ({
      id: sid,
      name: p.name,
      ready: p.ready,
      inRound: p.inRound
    }))
  };
}

function broadcastRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  io.to(roomId).emit('roomState', getPublicRoomState(room));
}

function decideWinners(room) {
  const entries = Array.from(room.players.entries()).filter(([sid, p]) => p.inRound);
  const choices = entries.map(([sid, p]) => p.choice).filter(Boolean);
  const distinct = Array.from(new Set(choices));

  if (distinct.length !== 2) {
    return {winnerChoice: null, winners: []};
  }
  const [a, b] = distinct;
  const winnerChoice = BEATS[a] === b ? a : b;
  const winners = entries.filter(([sid, p]) => p.choice === winnerChoice).map(([sid]) => sid);
  return {winnerChoice, winners};
}

function resetToLobby(room) {
  clearTimers(room);
  room.phase = 'lobby';
  room.countdownRemaining = 0;
  room.roundPlayers.clear();
  for (const [, p] of room.players) {
    p.ready = !!isBotId(p.id); // бот всегда готов; люди — нет
    p.inRound = false;
    p.choice = null;
  }
  touch(room);
}

function startGame(roomId, countdownSeconds = 5, revealSeconds = 3) {
  const room = rooms.get(roomId);
  if (!room) return;
  clearTimers(room);

  // Make sure bot presence matches current humans
  ensureBotPresence(room);

  // Snapshot participants = all ready players (бот всегда готов)
  room.roundPlayers = new Set(
    Array.from(room.players.entries())
      .filter(([sid, p]) => p.ready)
      .map(([sid]) => sid)
  );

  if (room.roundPlayers.size < 2) {
    resetToLobby(room);
    broadcastRoom(roomId);
    return;
  }

  for (const [sid, p] of room.players) {
    p.inRound = room.roundPlayers.has(sid);
    p.choice = null;
  }

  // Bot picks immediately if participating
  const botId = botIdFor(room.id);
  if (room.roundPlayers.has(botId)) {
    const bot = room.players.get(botId);
    bot.choice = randomChoice();
  }

  room.phase = 'countdown';
  room.countdownRemaining = countdownSeconds;
  touch(room);
  io.to(roomId).emit('gameStarting', {seconds: room.countdownRemaining});
  broadcastRoom(roomId);

  room.countdownTimer = setInterval(() => {
    const r = rooms.get(roomId);
    if (!r) return clearInterval(room.countdownTimer);

    r.countdownRemaining -= 1;
    if (r.countdownRemaining > 0) {
      io.to(roomId).emit('tick', {seconds: r.countdownRemaining});
    } else {
      clearInterval(r.countdownTimer);
      r.countdownTimer = null;

      const result = decideWinners(r);
      const resultsPayload = Array.from(r.players.entries())
        .filter(([sid, p]) => p.inRound)
        .map(([sid, p]) => ({id: sid, name: p.name, choice: p.choice}));

      r.phase = 'reveal';
      touch(r);
      io.to(r.id).emit('results', {
        winnerChoice: result.winnerChoice,
        winnerIds: result.winners,
        players: resultsPayload
      });

      r.revealTimer = setTimeout(() => {
        const rr = rooms.get(r.id);
        if (!rr) return;
        resetToLobby(rr);
        // Remove bot if someone else joined (now >1 humans)
        ensureBotPresence(rr);
        broadcastRoom(rr.id);
      }, revealSeconds * 1000);
    }
  }, 1000);
}

// ===== Routes =====
function makeRoomId() {
  return crypto.randomUUID().split('-')[0];
}

app.get('/', (req, res) => {
  const meta = {
    ...res.locals.meta,
    title: 'Камень–Ножницы–Бумага — играй онлайн с друзьями',
    url: `${res.locals.baseUrl}/`
  };
  res.render('index', {meta, siteName: res.locals.siteName});
});

app.get('/create', (req, res) => {
  const id = makeRoomId();
  res.redirect(`/r/${id}`);
});

app.get('/r/:roomId', (req, res) => {
  const roomId = (req.params.roomId || '').toLowerCase();
  const meta = {
    ...res.locals.meta,
    title: `Комната ${roomId} — Socket RPS`,
    desc: 'Заходи в комнату, отметь “Готов” и сыграй раунд в камень-ножницы-бумагу! 🎮',
    url: `${res.locals.baseUrl}/r/${roomId}`
  };
  res.render('room', {roomId, meta, siteName: res.locals.siteName});
});

// Public rooms JSON for homepage (humans only)
app.get('/api/rooms', (req, res) => {
  const list = Array.from(rooms.values())
    .map(r => {
      const humans = humanCount(r);
      return {id: r.id, players: humans, isPublic: r.isPublic, updatedAt: r.updatedAt};
    })
    .filter(r => r.isPublic && r.players > 0)
    .sort((a, b) => (b.players - a.players) || (b.updatedAt - a.updatedAt));
  res.json(list);
});

// ===== Sockets =====
io.on('connection', (socket) => {
  socket.on('joinRoom', ({roomId, name}) => {
    roomId = String(roomId || '').toLowerCase();
    if (!roomId) return;

    const room = ensureRoom(roomId);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.name = String(name || '').trim().slice(0, 24) || `Player-${Math.random().toString(36).slice(2, 6)}`;

    room.players.set(socket.id, {
      id: socket.id,
      name: socket.data.name,
      ready: false,
      inRound: false,
      choice: null
    });
    if (!room.hostId) room.hostId = socket.id;

    // If single human -> add bot
    ensureBotPresence(room);
    touch(room);
    broadcastRoom(roomId);
  });

  socket.on('setName', (newName) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;
    p.name = String(newName || '').trim().slice(0, 24) || p.name;
    touch(room);
    broadcastRoom(roomId);
  });

  socket.on('setReady', (isReady) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room || room.phase !== 'lobby') return;
    const p = room.players.get(socket.id);
    if (!p) return;
    p.ready = Boolean(isReady);

    // Maintain bot presence (may add bot if user is alone)
    ensureBotPresence(room);
    touch(room);
    broadcastRoom(roomId);

    // Start when everyone ready & at least 2 participants (bot counts if present)
    const readyCount = Array.from(room.players.values()).filter(pl => pl.ready).length;
    const allCount = room.players.size;
    if (readyCount >= 2 && readyCount === allCount) {
      startGame(roomId);
    }
  });

  socket.on('setVisibility', (isPublic) => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room) return;
    if (room.hostId !== socket.id) return; // only host can toggle
    room.isPublic = !!isPublic;
    touch(room);
    broadcastRoom(roomId);
  });

  socket.on('choose', (choice) => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room || room.phase !== 'countdown') return;
    const p = room.players.get(socket.id);
    if (!p || !p.inRound) return;
    if (!['rock', 'paper', 'scissors'].includes(choice)) return;
    if (room.countdownRemaining > 0) {
      p.choice = choice;
      touch(room);
    }
  });

  socket.on('disconnect', () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;

    room.players.delete(socket.id);

    // reassign host to first human (never bot)
    room.hostId = firstHumanId(room);

    // Add/remove bot depending on humans left
    ensureBotPresence(room);

    // If room empty (no humans and no bot) — delete
    if (room.players.size === 0) {
      clearTimers(room);
      rooms.delete(roomId);
    } else {
      touch(room);
      broadcastRoom(roomId);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Rock–Paper–Scissors running at http://localhost:${PORT}`);
});
