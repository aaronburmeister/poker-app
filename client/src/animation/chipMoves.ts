import type { GameEvent } from '@poker/shared';

/** One pile of chips sliding across the table. Times are in milliseconds. */
export interface ChipMove {
  /** bet: seat → in front of it. collect: → pot. return: back to the seat. award: pot → seat. */
  kind: 'bet' | 'collect' | 'return' | 'award';
  playerId: string;
  /** Chips to show on the pile. A bet slides in as the player's whole bet, so it has none. */
  amount?: number;
  /** collect only: straight from the seat, for the call or bet that ended the street */
  fromSeat?: boolean;
  delay: number;
  duration: number;
}

const BET_MS = 250;
const COLLECT_MS = 450;
const AWARD_MS = 650;
/** At a showdown, a moment to see the hands turn over before the chips go */
const REVEAL_PAUSE_MS = 900;
/** Between the main pot and each side pot */
const POT_GAP_MS = 450;

/** What to slide for a batch of new events (usually one player's action and what it led to) */
export function chipMoves(events: GameEvent[]): ChipMove[] {
  const moves: ChipMove[] = [];
  /** Bets made in this batch and still in front of their seats */
  const justBet = new Set<string>();
  let awardAt = 0;

  for (const e of events) {
    switch (e.type) {
      case 'BLIND_POSTED':
      case 'PLAYER_ACTED':
        if (e.amount > 0) justBet.add(e.playerId);
        break;
      case 'UNCALLED_BET_RETURNED':
        moves.push({ kind: 'return', playerId: e.playerId, amount: e.amount, delay: 0, duration: COLLECT_MS });
        break;
      case 'BETS_COLLECTED':
        for (const { playerId, amount } of e.bets) {
          moves.push({ kind: 'collect', playerId, amount, fromSeat: justBet.has(playerId), delay: 0, duration: COLLECT_MS });
        }
        justBet.clear();
        awardAt = Math.max(awardAt, COLLECT_MS);
        break;
      case 'HANDS_REVEALED':
        awardAt = Math.max(awardAt, REVEAL_PAUSE_MS);
        break;
      case 'POT_AWARDED':
        for (const { playerId, amount } of e.winners) {
          moves.push({ kind: 'award', playerId, amount, delay: awardAt, duration: AWARD_MS });
        }
        awardAt += POT_GAP_MS;
        break;
    }
  }
  for (const playerId of justBet) moves.push({ kind: 'bet', playerId, delay: 0, duration: BET_MS });
  return moves;
}
