import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData,
} from '@poker/shared';
import { RoomManager } from './RoomManager';
import {
  errorMessage, parseAction, parseAddBot, parseDifficulty, parseId, parsePersonalityChoice, parsePlayerName,
  parsePreferences, parseRoomCode, parseRoomOptions, parseSeatCredentials,
} from './validation';

const app = express();
app.use(cors());
app.use(express.json());

// Serve the built React client in production
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
app.use(express.static(clientDist));

app.get('/health', (_req, res) => res.json({ ok: true }));

const httpServer = createServer(app);
const isProd = process.env.NODE_ENV === 'production';
const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(
  httpServer,
  {
    cors: {
      origin: isProd ? '*' : (process.env.CLIENT_URL ?? 'http://localhost:5173'),
      methods: ['GET', 'POST'],
    },
  },
);

// Rooms report every state change (player actions, bot turns, timers) through this callback
const manager = new RoomManager({ onRoomChange: broadcastState });

function broadcastState(roomCode: string): void {
  const room = manager.getRoom(roomCode);
  if (!room) return;
  room.getPlayerIds().forEach(playerId => {
    const socketId = room.getSocketId(playerId);
    if (socketId) {
      io.to(socketId).emit('game_state', room.getStateForPlayer(playerId));
    }
  });
}

io.on('connection', socket => {
  console.log('connected:', socket.id);

  /** Run a handler for a seated player; report failures to that player */
  function seated(handler: (seat: ReturnType<typeof manager.seatOf>) => void): void {
    try {
      handler(manager.seatOf(socket.id));
    } catch (err) {
      socket.emit('error', errorMessage(err));
    }
  }

  socket.on('create_room', (data, callback) => {
    try {
      const playerName = parsePlayerName(data?.playerName);
      const options = parseRoomOptions(data?.options);
      const seat = manager.createRoom(socket.id, playerName, options);
      callback({ success: true, ...seat });
    } catch (err) {
      callback({ success: false, error: errorMessage(err) });
    }
  });

  socket.on('join_room', (data, callback) => {
    try {
      const roomCode = parseRoomCode(data?.roomCode);
      const playerName = parsePlayerName(data?.playerName);
      const seat = manager.joinRoom(roomCode, socket.id, playerName);
      callback({ success: true, ...seat });
    } catch (err) {
      callback({ success: false, error: errorMessage(err) });
    }
  });

  socket.on('rejoin_room', (data, callback) => {
    try {
      manager.rejoinRoom(parseSeatCredentials(data), socket.id);
      callback({ success: true });
    } catch (err) {
      callback({ success: false, error: errorMessage(err) });
    }
  });

  socket.on('leave_room', () => {
    manager.leaveRoom(socket.id);
  });

  socket.on('start_game', callback => {
    try {
      const { room, playerId } = manager.seatOf(socket.id);
      room.startGame(playerId);
      callback({ success: true });
    } catch (err) {
      callback({ success: false, error: errorMessage(err) });
    }
  });

  socket.on('rematch', callback => {
    try {
      const { room, playerId } = manager.seatOf(socket.id);
      room.rematch(playerId);
      callback({ success: true });
    } catch (err) {
      callback({ success: false, error: errorMessage(err) });
    }
  });

  socket.on('player_action', action => seated(({ room, playerId }) => {
    room.handleAction(playerId, parseAction(action));
  }));

  socket.on('set_preferences', prefs => seated(({ room, playerId }) => {
    room.setPreferences(playerId, parsePreferences(prefs));
  }));

  socket.on('add_bot', bot => seated(({ room, playerId }) => {
    const { difficulty, name, personality } = parseAddBot(bot);
    room.addBot(playerId, difficulty, name, personality);
  }));

  socket.on('remove_bot', botId => seated(({ room, playerId }) => {
    room.removeBot(playerId, parseId(botId, 'bot id'));
  }));

  socket.on('rename_bot', data => seated(({ room, playerId }) => {
    room.renameBot(playerId, parseId(data?.botId, 'bot id'), parsePlayerName(data?.name));
  }));

  socket.on('set_bot_personality', data => seated(({ room, playerId }) => {
    room.setBotPersonality(playerId, parseId(data?.botId, 'bot id'), parsePersonalityChoice(data?.personality));
  }));

  socket.on('set_bot_difficulty', data => seated(({ room, playerId }) => {
    room.setBotDifficulty(playerId, parseId(data?.botId, 'bot id'), parseDifficulty(data?.difficulty));
  }));

  socket.on('disconnect', () => {
    console.log('disconnected:', socket.id);
    manager.handleDisconnect(socket.id);
  });
});

// SPA fallback — must be registered after all API routes
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', '..', 'client', 'dist', 'index.html'));
});

const PORT = process.env.PORT ?? 3001;
httpServer.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
