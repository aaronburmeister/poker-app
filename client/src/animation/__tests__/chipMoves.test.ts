import { describe, it, expect } from 'vitest';
import type { GameEventBody, GameEvent } from '@poker/shared';
import { chipMoves } from '../chipMoves';

const moves = (...events: GameEventBody[]) =>
  chipMoves(events.map((e, i): GameEvent => ({ seq: i + 1, ...e })))
    .map(({ duration: _, ...m }) => m);
const act = (playerId: string, action: 'fold' | 'check' | 'call' | 'raise', amount: number): GameEventBody =>
  ({ type: 'PLAYER_ACTED', playerId, action, amount, bet: amount, allIn: false });

describe('chip moves', () => {
  it('slides a bet out from its seat, and nothing for a check or fold', () => {
    expect(moves(act('a', 'raise', 60))).toEqual([{ kind: 'bet', playerId: 'a', delay: 0 }]);
    expect(moves(act('a', 'check', 0))).toEqual([]);
    expect(moves(act('a', 'fold', 0))).toEqual([]);
  });

  it('slides the blinds out as a hand starts', () => {
    expect(moves(
      { type: 'HAND_STARTED', handNumber: 1, dealerId: 'c' },
      { type: 'BLIND_POSTED', playerId: 'a', blind: 'small', amount: 10 },
      { type: 'BLIND_POSTED', playerId: 'b', blind: 'big', amount: 20 },
      { type: 'HOLE_CARDS_DEALT', playerIds: ['a', 'b', 'c'] },
    )).toEqual([{ kind: 'bet', playerId: 'a', delay: 0 }, { kind: 'bet', playerId: 'b', delay: 0 }]);
  });

  it('gathers the bets when a street ends, the last call straight from its seat', () => {
    expect(moves(
      act('a', 'call', 60),
      { type: 'BETS_COLLECTED', bets: [{ playerId: 'a', amount: 60 }, { playerId: 'b', amount: 60 }] },
      { type: 'STREET_DEALT', street: 'turn', cards: [{ rank: 'A', suit: 'spades' }] },
    )).toEqual([
      { kind: 'collect', playerId: 'a', amount: 60, fromSeat: true, delay: 0 },
      { kind: 'collect', playerId: 'b', amount: 60, fromSeat: false, delay: 0 },
    ]);
  });

  it('when everyone folds, gathers the bets before the pot goes to the winner', () => {
    const [back, collect, award] = moves(
      act('b', 'fold', 0),
      { type: 'UNCALLED_BET_RETURNED', playerId: 'a', amount: 40 },
      { type: 'BETS_COLLECTED', bets: [{ playerId: 'a', amount: 20 }] },
      { type: 'POT_AWARDED', amount: 50, winners: [{ playerId: 'a', amount: 50 }] },
    );
    expect(back).toMatchObject({ kind: 'return', amount: 40, delay: 0 });
    expect(collect).toMatchObject({ kind: 'collect', amount: 20, delay: 0 });
    expect(award).toMatchObject({ kind: 'award', playerId: 'a', amount: 50 });
    expect(award.delay).toBeGreaterThan(0);
  });

  it('waits for the hands at a showdown, splits a pot at once, and pays side pots in turn', () => {
    const [x, y, side] = moves(
      { type: 'HANDS_REVEALED', playerIds: ['a', 'b', 'c'] },
      { type: 'POT_AWARDED', amount: 300, winners: [{ playerId: 'a', amount: 150 }, { playerId: 'b', amount: 150 }] },
      { type: 'POT_AWARDED', amount: 80, winners: [{ playerId: 'c', amount: 80 }] },
    );
    expect(x.delay).toBeGreaterThan(0);
    expect(y.delay).toBe(x.delay);
    expect(side).toMatchObject({ playerId: 'c', amount: 80 });
    expect(side.delay).toBeGreaterThan(x.delay);
  });
});
