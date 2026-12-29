import { createServer, type Server as HttpServer } from 'http';
import type { AddressInfo } from 'net';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ClientToServerEvents, InterServerEvents, RoomOptions, SeatAck, ServerToClientEvents, SocketData,
} from '@poker/shared';
import { handleConnection, MAX_MESSAGE_BYTES, MESSAGE_BURST } from '../connection';
import { RoomManager } from '../RoomManager';

const OPTS: RoomOptions = {
  maxPlayers: 6, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

let http: HttpServer;
let server: Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
let manager: RoomManager;
let sockets: Socket[];

/** Untyped on purpose: these tests send what the app never would */
async function connect(): Promise<Socket> {
  const { port } = http.address() as AddressInfo;
  const socket = io(`http://localhost:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(socket);
  await new Promise<void>(resolve => { socket.on('connect', resolve); });
  return socket;
}

const createRoom = (socket: Socket): Promise<SeatAck> =>
  socket.emitWithAck('create_room', { playerName: 'Host', options: OPTS });

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  sockets = [];
  manager = new RoomManager();
  http = createServer();
  server = new Server(http, { maxHttpBufferSize: MAX_MESSAGE_BYTES });
  server.on('connection', socket => handleConnection(socket, manager));
  await new Promise<void>(resolve => { http.listen(0, resolve); });
});

afterEach(async () => {
  sockets.forEach(s => s.close());
  await server.close();
  vi.restoreAllMocks();
});

describe('messages the app never sends', () => {
  // An error thrown in a handler would stop the server; here it fails the test run
  it.each([
    ['start_game'], ['rematch'], ['create_room'], ['join_room'], ['rejoin_room'],
    ['create_room', { playerName: 'A', options: OPTS }], ['create_room', {}, 'not a function'],
    ['player_action', null], ['add_bot', null], ['rename_bot', 7], ['set_preferences', []],
  ])('%s %j leaves the server running', async (event, ...args) => {
    const socket = await connect();
    socket.emit(event, ...args);
    expect((await createRoom(socket)).success).toBe(true);
  });

  it('closes the connection on a message far too large', async () => {
    const socket = await connect();
    const closed = new Promise(resolve => { socket.on('disconnect', resolve); });
    socket.emit('set_preferences', 'x'.repeat(MAX_MESSAGE_BYTES + 1));
    await closed;
  });

  it('closes a connection that sends too many messages, and no other', async () => {
    const flooder = await connect();
    const player = await connect();
    const closed = new Promise(resolve => { flooder.on('disconnect', resolve); });
    for (let i = 0; i < MESSAGE_BURST * 5; i++) flooder.emit('create_room', { playerName: 'A', options: OPTS });
    await closed;
    expect(manager.roomCount).toBeLessThanOrEqual(MESSAGE_BURST + 5);
    expect((await createRoom(player)).success).toBe(true);
  });
});

describe('seats', () => {
  it("can't be taken over without the token", async () => {
    const host = await connect();
    const thief = await connect();
    const { roomCode, playerId } = await createRoom(host);
    const result = await thief.emitWithAck('rejoin_room', { roomCode, playerId, token: 'guess' });
    expect(result).toEqual({ success: false, error: 'Could not rejoin that seat' });
  });
});
