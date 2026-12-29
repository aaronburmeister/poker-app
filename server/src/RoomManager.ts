import type { RoomOptions, SeatCredentials } from '@poker/shared';
import { GameRoom, type RoomTiming } from './GameRoom';
import { secureRandom } from './random';

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(secureRandom() * chars.length)];
  return code;
}

interface SeatEntry {
  playerId: string;
  roomCode: string;
}

export interface RoomManagerOptions {
  /** Called whenever a room's state changes so the server can broadcast it */
  onRoomChange?: (roomCode: string) => void;
  /** How long a room with no connected humans survives, paused, for someone to come back */
  emptyRoomTtlMs?: number;
  /** The most rooms at once, so nobody can fill the server's memory with them */
  maxRooms?: number;
  roomTiming?: Partial<RoomTiming>;
}

/**
 * Phones drop the connection when the screen locks or the browser is in the background, so
 * this is long enough to come back from that. It also matches how long the host (Render's
 * free plan) runs without traffic before stopping the server.
 */
export const DEFAULT_EMPTY_ROOM_TTL_MS = 15 * 60_000;

export const DEFAULT_MAX_ROOMS = 200;

export class RoomManager {
  private rooms = new Map<string, GameRoom>();
  /** socketId → the seat that socket occupies */
  private socketIndex = new Map<string, SeatEntry>();
  private cleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly onRoomChange: (roomCode: string) => void;
  private readonly emptyRoomTtlMs: number;
  private readonly maxRooms: number;
  private readonly roomTiming: Partial<RoomTiming>;

  constructor(opts: RoomManagerOptions = {}) {
    this.onRoomChange = opts.onRoomChange ?? (() => {});
    this.emptyRoomTtlMs = opts.emptyRoomTtlMs ?? DEFAULT_EMPTY_ROOM_TTL_MS;
    this.maxRooms = opts.maxRooms ?? DEFAULT_MAX_ROOMS;
    this.roomTiming = opts.roomTiming ?? {};
  }

  createRoom(socketId: string, playerName: string, options: RoomOptions): SeatCredentials {
    this.leaveCurrentSeat(socketId);
    this.makeSpace();

    let roomCode: string;
    do { roomCode = generateRoomCode(); } while (this.rooms.has(roomCode));

    const room = new GameRoom(roomCode, socketId, playerName, options, this.roomTiming);
    room.onStateChange = () => this.onRoomChange(roomCode);
    this.rooms.set(roomCode, room);

    const seat = { roomCode, playerId: room.hostId, token: room.hostToken };
    this.socketIndex.set(socketId, { roomCode, playerId: seat.playerId });
    this.onRoomChange(roomCode);
    return seat;
  }

  joinRoom(roomCode: string, socketId: string, playerName: string): SeatCredentials {
    const room = this.requireRoom(roomCode);
    this.leaveCurrentSeat(socketId);
    const { playerId, token } = room.addPlayer(socketId, playerName);
    this.socketIndex.set(socketId, { playerId, roomCode: room.roomCode });
    this.cancelCleanup(room.roomCode);
    return { roomCode: room.roomCode, playerId, token };
  }

  rejoinRoom(seat: SeatCredentials, socketId: string): void {
    const room = this.requireRoom(seat.roomCode);
    const current = this.socketIndex.get(socketId);
    if (current && (current.roomCode !== room.roomCode || current.playerId !== seat.playerId)) {
      this.leaveCurrentSeat(socketId);
    }
    room.handleReconnect(seat.playerId, seat.token, socketId);
    this.socketIndex.set(socketId, { playerId: seat.playerId, roomCode: room.roomCode });
    this.cancelCleanup(room.roomCode);
  }

  /** The socket's player chose to leave their room */
  leaveRoom(socketId: string): SeatEntry | null {
    return this.leaveCurrentSeat(socketId);
  }

  handleDisconnect(socketId: string): SeatEntry | null {
    const entry = this.socketIndex.get(socketId);
    if (!entry) return null;
    this.socketIndex.delete(socketId);
    const room = this.rooms.get(entry.roomCode);
    if (room) {
      room.handleDisconnect(entry.playerId, socketId);
      this.scheduleCleanupIfEmpty(room);
    }
    return entry;
  }

  /** The room and player behind a socket, or an error if the socket hasn't taken a seat */
  seatOf(socketId: string): { room: GameRoom; playerId: string } {
    const entry = this.socketIndex.get(socketId);
    const room = entry && this.rooms.get(entry.roomCode);
    if (!entry || !room) throw new Error('You are not in a room');
    return { room, playerId: entry.playerId };
  }

  getRoom(roomCode: string): GameRoom | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  // ─── Internal ─────────────────────────────────────────────────────────────

  private requireRoom(roomCode: string): GameRoom {
    const room = this.getRoom(roomCode);
    if (!room) throw new Error('Room not found');
    return room;
  }

  private leaveCurrentSeat(socketId: string): SeatEntry | null {
    const entry = this.socketIndex.get(socketId);
    if (!entry) return null;
    this.socketIndex.delete(socketId);
    const room = this.rooms.get(entry.roomCode);
    if (room) {
      room.leave(entry.playerId);
      this.scheduleCleanupIfEmpty(room);
    }
    return entry;
  }

  /** Rooms with no connected humans are deleted after a grace period */
  private scheduleCleanupIfEmpty(room: GameRoom): void {
    const code = room.roomCode;
    if (room.hasConnectedHumans() || this.cleanupTimers.has(code)) return;
    this.cleanupTimers.set(code, setTimeout(() => {
      if (!room.hasConnectedHumans()) this.deleteRoom(room);
      else this.cleanupTimers.delete(code);
    }, this.emptyRoomTtlMs));
  }

  /**
   * With the server full, the oldest room that everyone has left makes way. Rooms someone
   * could still come back to are never dropped for a new one.
   */
  private makeSpace(): void {
    if (this.rooms.size < this.maxRooms) return;
    const abandoned = [...this.rooms.values()].find(room => !room.hasHumans());
    if (!abandoned) throw new Error('The server is full right now. Please try again in a few minutes.');
    this.deleteRoom(abandoned);
  }

  private deleteRoom(room: GameRoom): void {
    this.cancelCleanup(room.roomCode);
    room.destroy();
    this.rooms.delete(room.roomCode);
  }

  /** Someone is back: the next time the room empties, it gets the full grace period again */
  private cancelCleanup(roomCode: string): void {
    clearTimeout(this.cleanupTimers.get(roomCode));
    this.cleanupTimers.delete(roomCode);
  }
}
