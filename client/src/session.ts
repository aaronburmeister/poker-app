import type { SeatCredentials } from '@poker/shared';

// The seat this tab occupies, so a refresh or dropped connection can reclaim it.
// sessionStorage: survives a refresh, but each tab is its own player.

const KEY = 'poker.seat';

export function saveSeat(seat: SeatCredentials): void {
  sessionStorage.setItem(KEY, JSON.stringify(seat));
}

export function loadSeat(): SeatCredentials | null {
  try {
    const seat = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (
      typeof seat?.roomCode === 'string' &&
      typeof seat?.playerId === 'string' &&
      typeof seat?.token === 'string'
    ) return seat;
  } catch {
    // corrupt entry — treat as no seat
  }
  return null;
}

export function clearSeat(): void {
  sessionStorage.removeItem(KEY);
}
