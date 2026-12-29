import { describe, it, expect } from 'vitest';
import { DEAL_MS, type GameEvent } from '@poker/shared';
import { dealMoves } from '../dealMoves';

const hand = (playerIds: string[]): GameEvent[] => [
  { seq: 1, type: 'HAND_STARTED', handNumber: 1, dealerId: playerIds.at(-1)! },
  { seq: 2, type: 'BLIND_POSTED', playerId: playerIds[0], blind: 'small', amount: 10 },
  { seq: 3, type: 'HOLE_CARDS_DEALT', playerIds },
];

describe('dealing the cards out', () => {
  it('gives everyone one card in dealing order, then a second', () => {
    const { dealerId, cards } = dealMoves(hand(['a', 'b', 'c']))!;
    expect(dealerId).toBe('c');
    expect(cards.map(c => `${c.playerId}${c.card}`)).toEqual(['a0', 'b0', 'c0', 'a1', 'b1', 'c1']);
    const delays = cards.map(c => c.delay);
    expect(delays).toEqual([...new Set(delays)].sort((x, y) => x - y)); // one after another
  });

  it.each([2, 6, 9])('is over before the first bot may act (%i players)', n => {
    const { cards } = dealMoves(hand(Array.from({ length: n }, (_, i) => `p${i}`)))!;
    expect(Math.max(...cards.map(c => c.delay + c.duration))).toBeLessThanOrEqual(DEAL_MS);
  });

  it('does nothing in the middle of a hand', () => {
    expect(dealMoves([{ seq: 9, type: 'PLAYER_ACTED', playerId: 'a', action: 'fold', amount: 0, bet: 0, allIn: false }])).toBeNull();
  });
});
