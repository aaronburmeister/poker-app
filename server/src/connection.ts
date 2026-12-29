import type { Socket } from 'socket.io';
import type {
  Ack, ClientToServerEvents, InterServerEvents, SeatAck, SeatCredentials, ServerToClientEvents, SocketData,
} from '@poker/shared';
import { RateLimiter } from './RateLimiter';
import type { RoomManager } from './RoomManager';
import {
  errorMessage, parseAction, parseAddBot, parseDifficulty, parseId, parsePersonalityChoice, parsePlayerName,
  parsePreferences, parseRoomCode, parseRoomOptions, parseSeatCredentials,
} from './validation';

/** Far more than the largest real message (a room with 50 blind levels is about 2 kB) */
export const MAX_MESSAGE_BYTES = 10_000;

/** Well above what anyone can click. Going over it closes the connection. */
export const MESSAGE_BURST = 60;
const MESSAGES_PER_SECOND = 10;

type PokerSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

/**
 * Handle one browser's messages. Anyone can send anything, so nothing here may throw: an
 * error outside a try would stop the server and end every game.
 */
export function handleConnection(socket: PokerSocket, manager: RoomManager): void {
  console.log('connected:', socket.id);

  const limiter = new RateLimiter(MESSAGE_BURST, MESSAGES_PER_SECOND);
  socket.use((_message, next) => {
    if (limiter.take()) return next();
    console.warn('too many messages, disconnecting:', socket.id);
    socket.disconnect(true);
  });

  /** Run a handler and send back how it went. `callback` may be missing or not a function. */
  function answer(callback: ((result: Ack & SeatAck) => void) | undefined, handler: () => SeatCredentials | void): void {
    let result: Ack & SeatAck;
    try {
      result = { success: true, ...handler() };
    } catch (err) {
      result = { success: false, error: errorMessage(err) };
    }
    if (typeof callback === 'function') callback(result);
  }

  /** Run a handler for a seated player; report failures to that player */
  function seated(handler: (seat: ReturnType<RoomManager['seatOf']>) => void): void {
    try {
      handler(manager.seatOf(socket.id));
    } catch (err) {
      socket.emit('error', errorMessage(err));
    }
  }

  socket.on('create_room', (data, callback) => answer(callback, () =>
    manager.createRoom(socket.id, parsePlayerName(data?.playerName), parseRoomOptions(data?.options))));

  socket.on('join_room', (data, callback) => answer(callback, () =>
    manager.joinRoom(parseRoomCode(data?.roomCode), socket.id, parsePlayerName(data?.playerName))));

  socket.on('rejoin_room', (data, callback) => answer(callback, () =>
    manager.rejoinRoom(parseSeatCredentials(data), socket.id)));

  socket.on('leave_room', () => {
    manager.leaveRoom(socket.id);
  });

  socket.on('start_game', callback => answer(callback, () => {
    const { room, playerId } = manager.seatOf(socket.id);
    room.startGame(playerId);
  }));

  socket.on('rematch', callback => answer(callback, () => {
    const { room, playerId } = manager.seatOf(socket.id);
    room.rematch(playerId);
  }));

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
}
