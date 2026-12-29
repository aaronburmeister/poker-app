import { DEAL_MS, type GameEvent } from '@poker/shared';

/** One card flying from the dealer to a seat. Times are in milliseconds. */
export interface DealMove {
  playerId: string;
  /** Their first or second card */
  card: 0 | 1;
  delay: number;
  duration: number;
}

const FLIGHT_MS = 250;
/** The gap between cards at a small table; a full one deals faster, to finish within DEAL_MS */
const MAX_GAP_MS = 90;

/** The cards to fly out when a hand starts: one each in dealing order, then a second round */
export function dealMoves(events: GameEvent[]): { dealerId: string; cards: DealMove[] } | null {
  const start = events.find(e => e.type === 'HAND_STARTED');
  const deal = events.find(e => e.type === 'HOLE_CARDS_DEALT');
  if (start?.type !== 'HAND_STARTED' || deal?.type !== 'HOLE_CARDS_DEALT') return null;
  const order = ([0, 1] as const).flatMap(card => deal.playerIds.map(playerId => ({ playerId, card })));
  const gap = Math.min(MAX_GAP_MS, (DEAL_MS - FLIGHT_MS) / (order.length - 1));
  return {
    dealerId: start.dealerId,
    cards: order.map((c, i) => ({ ...c, delay: Math.round(i * gap), duration: FLIGHT_MS })),
  };
}
