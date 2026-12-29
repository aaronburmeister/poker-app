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
import { handleConnection, MAX_MESSAGE_BYTES } from './connection';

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
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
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

io.on('connection', socket => handleConnection(socket, manager));

// SPA fallback — must be registered after all API routes
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', '..', 'client', 'dist', 'index.html'));
});

const PORT = process.env.PORT ?? 3001;
httpServer.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
