const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3803;
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// Simple in-memory room store (no DB)
/**
 * rooms: Map<roomId, {
 * id: string,
 * players: Map<socketId, { id: string, name: string, ready: boolean, inRound: boolean, choice: 'rock'|'paper'|'scissors'|null }>,
 * hostId: string|null,
 * phase: 'lobby'|'countdown'|'reveal',
 * roundPlayers: Set<string>,
 * countdownRemaining: number,
 * countdownTimer: NodeJS.Timeout|null,
 * revealTimer: NodeJS.Timeout|null
 * }>
 */
const rooms = new Map();

function makeRoomId() {
  // Short, URL-friendly id
  return crypto.randomUUID().split('-')[0]; // e.g. 'a1b2c3d4'
}


app.get('/', (req, res) => {
  res.render('index');
});


app.get('/create', (req, res) => {
  const id = makeRoomId();
  res.redirect(`/r/${id}`);
});


app.get('/r/:roomId', (req, res) => {
  const roomId = (req.params.roomId || '').toLowerCase();
  // No pre-creation needed; room will materialize on first socket join.
  res.render('room', { roomId });
});


function getPublicRoomState(room) {
  return {
    id: room.id,
    phase: room.phase,
    hostId: room.hostId,
    countdownRemaining: room.countdownRemaining || 0,
    players: Array.from(room.players.entries()).map(([sid, p]) => ({
      id: sid,
      name: p.name,
      ready: p.ready,
      inRound: p.inRound
    }))
  };
}

function ensureRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      players: new Map(),
      hostId: null,
      phase: 'lobby',
      roundPlayers: new Set(),
      countdownRemaining: 0,
      countdownTimer: null,
      revealTimer: null
    };
    rooms.set(roomId, room);
  }
  return room;
}

function clearTimers(room) {
  if (room.countdownTimer) clearInterval(room.countdownTimer);
  room.countdownTimer = null;
  if (room.revealTimer) clearTimeout(room.revealTimer);
  room.revealTimer = null;
}

function broadcastRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  io.to(roomId).emit('roomState', getPublicRoomState(room));
}

function decideWinners(room) {
  // Only among round participants
  const entries = Array.from(room.players.entries()).filter(([sid, p]) => p.inRound);
  const choices = entries.map(([sid, p]) => p.choice).filter(Boolean);
  const distinct = Array.from(new Set(choices));

  if (distinct.length !== 2) {
    // 0, 1, or 3 distinct choices -> tie
    return { winnerChoice: null, winners: [] };
  }
  const [a, b] = distinct;
  const winnerChoice = BEATS[a] === b ? a : b;
  const winners = entries.filter(([sid, p]) => p.choice === winnerChoice).map(([sid]) => sid);
  return { winnerChoice, winners };
}

function resetToLobby(room) {
  clearTimers(room);
  room.phase = 'lobby';
  room.countdownRemaining = 0;
  room.roundPlayers.clear();
  for (const [, p] of room.players) {
    p.ready = false;
    p.inRound = false;
    p.choice = null;
  }
}

function startGame(roomId, countdownSeconds = 5, revealSeconds = 5) {
  const room = rooms.get(roomId);
  if (!room) return;
  clearTimers(room);

  // Snapshot current ready players as participants
  room.roundPlayers = new Set(
    Array.from(room.players.entries())
      .filter(([sid, p]) => p.ready)
      .map(([sid]) => sid)
  );

  // If fewer than 2 ready, abort
  if (room.roundPlayers.size < 2) {
    resetToLobby(room);
    broadcastRoom(roomId);
    return;
  }

  for (const [sid, p] of room.players) {
    p.inRound = room.roundPlayers.has(sid);
    p.choice = null;
  }

  room.phase = 'countdown';
  room.countdownRemaining = countdownSeconds;
  io.to(roomId).emit('gameStarting', { seconds: room.countdownRemaining });
  broadcastRoom(roomId);

  room.countdownTimer = setInterval(() => {
    const r = rooms.get(roomId);
    if (!r) return clearInterval(room.countdownTimer);

    r.countdownRemaining -= 1;
    if (r.countdownRemaining > 0) {
      io.to(roomId).emit('tick', { seconds: r.countdownRemaining });
    } else {
      clearInterval(r.countdownTimer);
      r.countdownTimer = null;

      // End round and reveal
      const result = decideWinners(r);
      const resultsPayload = Array.from(r.players.entries()).filter(([sid, p]) => p.inRound).map(([sid, p]) => ({
        id: sid,
        name: p.name,
        choice: p.choice, // may be null if not chosen in time
      }));

      r.phase = 'reveal';
      io.to(roomId).emit('results', {
        winnerChoice: result.winnerChoice,
        winnerIds: result.winners,
        players: resultsPayload
      });

      // After reveal -> back to lobby
      r.revealTimer = setTimeout(() => {
        const rr = rooms.get(roomId);
        if (!rr) return;
        resetToLobby(rr);
        broadcastRoom(roomId);
      }, revealSeconds * 1000);
    }
  }, 1000);
}

io.on('connection', (socket) => {
  // Joining a room
  socket.on('joinRoom', ({ roomId, name }) => {
    roomId = String(roomId || '').toLowerCase();
    if (!roomId) return;

    const room = ensureRoom(roomId);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.name = String(name || '').trim().slice(0, 24) || `Игрок-${Math.random().toString(36).slice(2, 6)}`;

    room.players.set(socket.id, {
      id: socket.id,
      name: socket.data.name,
      ready: false,
      inRound: false,
      choice: null
    });

    if (!room.hostId) room.hostId = socket.id;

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
    broadcastRoom(roomId);

    // If everyone ready and at least 2 players -> start
    const players = Array.from(room.players.values());
    const readyCount = players.filter(pl => pl.ready).length;
    if (readyCount >= 2 && readyCount === players.length) {
      startGame(roomId);
    }
  });

  socket.on('choose', (choice) => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room || room.phase !== 'countdown') return;
    const p = room.players.get(socket.id);
    if (!p || !p.inRound) return; // only participants can submit
    if (!['rock', 'paper', 'scissors'].includes(choice)) return;
    // Only accept while timer > 0
    if (room.countdownRemaining > 0) {
      p.choice = choice;
    }
  });

  socket.on('disconnect', () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;

    room.players.delete(socket.id);
    if (room.hostId === socket.id) {
      // Reassign host to first remaining player
      const first = room.players.keys().next();
      room.hostId = first.done ? null : first.value;
    }

    if (room.players.size === 0) {
      // Clean up room when empty
      clearTimers(room);
      rooms.delete(roomId);
    } else {
      broadcastRoom(roomId);
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Rock–Paper–Scissors running at http://localhost:${PORT}`);
});
