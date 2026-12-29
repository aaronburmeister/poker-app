import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { RoomOptions } from '@poker/shared';
import { RoomManager } from '../RoomManager';

const OPTS: RoomOptions = {
  maxPlayers: 6, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('RoomManager', () => {
  it('deletes a room once no humans have been connected for the TTL', () => {
    const manager = new RoomManager({ emptyRoomTtlMs: 1000 });
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.handleDisconnect('s1');
    vi.advanceTimersByTime(999);
    expect(manager.getRoom(seat.roomCode)).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(manager.getRoom(seat.roomCode)).toBeUndefined();
  });

  it('keeps the room if the player reconnects within the TTL', () => {
    const manager = new RoomManager({ emptyRoomTtlMs: 1000 });
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.handleDisconnect('s1');
    vi.advanceTimersByTime(500);
    manager.rejoinRoom(seat, 's2');
    vi.advanceTimersByTime(5000);
    expect(manager.getRoom(seat.roomCode)).toBeDefined();
    expect(manager.seatOf('s2').playerId).toBe(seat.playerId);
  });

  it('keeps an empty room for 15 minutes by default', () => {
    const manager = new RoomManager();
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.handleDisconnect('s1');
    vi.advanceTimersByTime(15 * 60_000 - 1);
    expect(manager.getRoom(seat.roomCode)).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(manager.getRoom(seat.roomCode)).toBeUndefined();
  });

  it('a second disconnect gets the full TTL again', () => {
    const manager = new RoomManager({ emptyRoomTtlMs: 1000 });
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.handleDisconnect('s1');
    vi.advanceTimersByTime(100);
    manager.rejoinRoom(seat, 's2');
    vi.advanceTimersByTime(800);
    manager.handleDisconnect('s2');
    vi.advanceTimersByTime(999);
    expect(manager.getRoom(seat.roomCode)).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(manager.getRoom(seat.roomCode)).toBeUndefined();
  });

  it('broadcasts room changes through the callback', () => {
    const onRoomChange = vi.fn();
    const manager = new RoomManager({ onRoomChange });
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.joinRoom(seat.roomCode, 's2', 'Guest');
    expect(onRoomChange).toHaveBeenCalledWith(seat.roomCode);
    expect(onRoomChange.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('a socket that is not seated cannot act', () => {
    const manager = new RoomManager();
    expect(() => manager.seatOf('nobody')).toThrow(/not in a room/);
  });

  it('leaving the lobby frees the seat', () => {
    const manager = new RoomManager();
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.joinRoom(seat.roomCode, 's2', 'Guest');
    manager.leaveRoom('s2');
    expect(manager.getRoom(seat.roomCode)!.getPlayerIds()).toEqual([seat.playerId]);
  });

  it('when full, a room everyone has left makes way for a new one', () => {
    const manager = new RoomManager({ maxRooms: 2 });
    const playing = manager.createRoom('s1', 'Host', OPTS);
    const left = manager.createRoom('s2', 'Host', OPTS);
    manager.leaveRoom('s2');
    manager.createRoom('s3', 'Host', OPTS);
    expect(manager.roomCount).toBe(2);
    expect(manager.getRoom(left.roomCode)).toBeUndefined();
    expect(manager.getRoom(playing.roomCode)).toBeDefined();
  });

  it('when full, never drops a room someone could come back to', () => {
    const manager = new RoomManager({ maxRooms: 1 });
    const seat = manager.createRoom('s1', 'Host', OPTS);
    manager.handleDisconnect('s1');
    expect(() => manager.createRoom('s2', 'Other', OPTS)).toThrow(/server is full/);
    manager.rejoinRoom(seat, 's3');
    expect(manager.seatOf('s3').playerId).toBe(seat.playerId);
  });
});
