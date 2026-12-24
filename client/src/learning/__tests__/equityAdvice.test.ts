import { describe, it, expect } from 'vitest';
import type { Card, PlayerAction, RoomOptions, Suit } from '@poker/shared';
import { getBestHand } from '@poker/shared';
import { GameEngine } from '../../../../server/src/GameEngine';
import { analyzeSpot, getHandDistribution } from '../advisor';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 2000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (t: string): Card[] => t.split(' ').map(c => ({ rank: c[0] as Card['rank'], suit: SUITS[c[1]] }));

type Act = 'call' | 'fold' | 'check' | 'shove' | number;
const toAction = (a: Act): PlayerAction =>
  a === 'call' ? { type: 'CALL' } : a === 'fold' ? { type: 'FOLD' } : a === 'check' ? { type: 'CHECK' }
  : a === 'shove' ? { type: 'ALL_IN' } : { type: 'RAISE', amount: a };

/** Play the script (blinds 10/20), then analyse the next player's spot with these cards */
function spot(hero: string, board: string, script: Act[], chips: number[] = [2000, 2000]) {
  const engine = new GameEngine(
    chips.map((c, i) => ({ id: `p${i}`, name: `P${i}`, chips: c, isBot: false, seatIndex: i, isConnected: true })),
    OPTS,
  );
  engine.startHand();
  for (const a of script) engine.handleAction(engine.getCurrentPlayerId()!, toAction(a));
  const id = engine.getCurrentPlayerId()!;
  const state = engine.getStateForPlayer(id);
  if (board) state.communityCards = cards(board).slice(0, state.communityCards.length);
  return { state, ...analyzeSpot(state, state.players.find(p => p.id === id)!, cards(hero)) };
}

/** Heads-up: the button opens to 50 and the big blind calls; the big blind is first to act */
const RAISED: Act[] = [50, 'call'];
const BOARD = 'Kh 7s 2s 5d Jc';

describe('simulated equity', () => {
  it('gives the same numbers every time for the same spot', () => {
    const run = () => spot('8d 8c', BOARD, [...RAISED, 'check']).equityPct;
    expect(run()).toBe(run());
  });

  it('matches known equities against any two cards', () => {
    // Heads-up, nobody has shown anything: AA wins about 85%, 72o about 35%
    const aces = spot('As Ad', '', []);
    expect(aces.opponents[0].share).toBeCloseTo(1, 1);
    expect(aces.equityPct).toBeGreaterThan(82);
    expect(aces.equityPct).toBeLessThan(88);
    const worst = spot('7s 2d', '', []).equityPct;
    expect(worst).toBeGreaterThan(31);
    expect(worst).toBeLessThan(38);
  });

  it('counts a middle pair as a real hand, not just its outs', () => {
    expect(spot('8d 8c', BOARD, [...RAISED, 'check']).equityPct).toBeGreaterThan(55);
  });

  it('drops as they keep betting', () => {
    const one = spot('Ks Qd', BOARD, [...RAISED, 60]);
    const three = spot('Ks Qd', BOARD, [...RAISED, 60, 'call', 140, 'call', 350]);
    expect(three.opponents[0].share).toBeLessThan(one.opponents[0].share);
    expect(three.equityPct).toBeLessThan(one.equityPct - 10);
    expect(three.opponents[0].story).toBe('called a raise, bet the flop, bet the turn, bet the river');
  });

  it('is an even split when the board plays', () => {
    const a = spot('3d 2c', 'As Ks Qs Js Ts', [...RAISED, 'check', 'check', 'check', 'check']);
    expect(a.equityPct).toBeCloseTo(50, 5);
  });
});

describe('who the equity is measured against', () => {
  const six = Array(6).fill(2000);

  it('leaves out players still to act once someone has raised', () => {
    const a = spot('As Kd', '', [60], six);
    expect(a.opponents.map(o => o.story)).toEqual(['raised']);
    expect(a.toAct).toBe(4);
  });

  it('counts everyone while nobody has raised', () => {
    const a = spot('As Kd', '', [], six);
    expect(a.opponents).toHaveLength(5);
    expect(a.toAct).toBe(0);
  });

  it('gives an early raise fewer hands than a button raise', () => {
    const utg = spot('As Kd', '', [60], six).opponents[0];
    const btn = spot('As Kd', '', ['fold', 'fold', 'fold', 60], six).opponents[0];
    expect(utg.share).toBeLessThan(btn.share * 0.6);
  });
});

describe('advice after the flop', () => {
  it.each([
    ['8d 8c', 'CALL'], ['7c 6c', 'CALL'], ['As 9s', 'CALL'], ['7d 7h', 'RAISE'], ['Jd Tc', 'FOLD'],
  ])('against a half-pot bet on K-7-2, %s: %s', (hand, action) => {
    expect(spot(hand, BOARD, [...RAISED, 50]).recommendation.action).toBe(action);
  });

  it('calls a third barrel with top pair rather than raising it', () => {
    const line: Act[] = [...RAISED, 60, 'call', 140, 'call', 350];
    expect(spot('Ks Qd', BOARD, line).recommendation.action).toBe('CALL');
    expect(spot('8d 8c', BOARD, line).recommendation.action).toBe('FOLD');
  });
});

describe('advice before the flop', () => {
  const six = Array(6).fill(1000);

  it('folds offsuit hands that barely have the price against an early raise', () => {
    expect(spot('Kd Jc', '', [60], six).recommendation.action).toBe('FOLD');
    expect(spot('Ah 9d', '', [60], six).recommendation.action).toBe('FOLD');
  });

  it('goes by the price when a call ends the betting', () => {
    const shove: Act[] = ['fold', 'fold', 'fold', 50, 'fold', 'shove']; // big blind shoves 50 BB over the button
    expect(spot('Ad Kc', '', shove, six).recommendation.action).toBe('CALL');
    expect(spot('Qd Qc', '', shove, six).recommendation.action).toBe('CALL');
    expect(spot('Ac Jc', '', shove, six).recommendation.action).toBe('FOLD');
  });
});

describe('pot odds when you cannot cover the bet', () => {
  it('prices only the chips you can win', () => {
    // The big blind has 200 behind against a 1,000 shove
    const a = spot('As Kd', '', ['shove'], [200, 1000]);
    expect(a.callAmount).toBe(180);
    expect(a.outOfReach).toBe(800);
    expect(a.potAfterCall).toBe(400);
    expect(a.potOddsPct).toBeCloseTo(45);
  });

  it('includes chips folded players left behind, up to your own total', () => {
    const a = spot('As Kd', '', [100, 'fold', 'shove', 'fold'], [2000, 2000, 2000, 300]);
    const me = a.state.players.find(p => p.id === a.state.myPlayerId)!;
    const mine = me.totalBetThisHand + a.callAmount;
    const winnable = a.state.players.reduce((s, p) => s + Math.min(p.totalBetThisHand, mine), 0) + a.callAmount;
    expect(a.potAfterCall).toBe(winnable);
  });

  it('leaves normal calls alone', () => {
    const a = spot('8d 8c', BOARD, [...RAISED, 50]);
    expect(a.outOfReach).toBe(0);
    expect(a.potOddsPct).toBeCloseTo(25);
  });
});

describe('possible hands by the river', () => {
  it('agrees with evaluating every runout in full', () => {
    const hole = cards('As 9s'), board = cards('Kh 7s 2s 5d');
    const known = new Set([...hole, ...board].map(c => c.rank + c.suit));
    let flushes = 0, total = 0;
    for (const rank of 'AKQJT98765432') for (const suit of Object.values(SUITS)) {
      if (known.has(rank + suit)) continue;
      total++;
      if (getBestHand([...hole, ...board, { rank: rank as Card['rank'], suit }]).description.startsWith('Flush')) flushes++;
    }
    const pct = getHandDistribution(hole, board).find(d => d.rank === 'Flush')!.pct;
    expect(pct).toBe(Math.round((flushes / total) * 100));
    expect(flushes).toBe(9);
  });
});
