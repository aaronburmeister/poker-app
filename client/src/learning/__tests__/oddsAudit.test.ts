import { describe, it, expect } from 'vitest';
import type { Card, PlayerAction, RoomOptions, Suit } from '@poker/shared';
import { openEnded, riverShare, simulateShare } from '@poker/shared';
import { GameEngine } from '../../../../server/src/GameEngine';
import { analyzeSpot } from '../advisor';

/** Regression tests for the Odds Assistant audit: each one was wrong before */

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

function spot(hero: string, board: string, script: Act[], chips: number[] = [2000, 2000]) {
  const engine = new GameEngine(
    chips.map((c, i) => ({ id: `p${i}`, name: `P${i}`, chips: c, isBot: false, seatIndex: i, isConnected: true })), OPTS,
  );
  engine.startHand();
  for (const a of script) engine.handleAction(engine.getCurrentPlayerId()!, toAction(a));
  const id = engine.getCurrentPlayerId()!;
  const state = engine.getStateForPlayer(id);
  if (board) state.communityCards = cards(board).slice(0, state.communityCards.length);
  return analyzeSpot(state, state.players.find(p => p.id === id)!, cards(hero));
}

const SIX = Array(6).fill(2000);
const FLOP: Act[] = [50, 'call'];
const TURN: Act[] = [...FLOP, 'check', 'check'];

describe('side pots', () => {
  // Three-way: one player all-in for a little, another bets much more
  const script: Act[] = [60, 'call', 'call', 'shove', 400];

  it('counts the side pot you can win from the bigger bettor alone', () => {
    const a = spot('Ks Qd', 'Kh 7s 2s', script, [2000, 2000, 160]);
    expect(a.hasSidePots).toBe(true);
    // An independent payout simulation puts it at about 69%; as one pot it came out at 58%
    expect(a.equityPct).toBeGreaterThan(65);
    expect(a.equityPct).toBeLessThan(72);
  });

  it('weighs each layer by its size', () => {
    // Rival 0 always beats us, rival 1 never does: we win only the side pot
    const result = simulateShare(cards('Ks Kd'), cards('2h 5c 9d Jh 3s'), [[cards('As Ad') as [Card, Card]], [cards('Qs Qd') as [Card, Card]]],
      50, Math.random, [{ amount: 300, rivals: [0, 1] }, { amount: 700, rivals: [1] }]);
    expect(result.share).toBeCloseTo(0.7);
  });

  it('has none in an ordinary pot', () => {
    expect(spot('Ks Qd', 'Kh 7s 2s', [...FLOP, 60]).hasSidePots).toBe(false);
  });
});

describe('split pots', () => {
  it('says so when the board plays', () => {
    const a = spot('3d 2c', 'As Ks Qs Js Ts', [...TURN, 'check', 'check', 50]);
    expect(a.splitPct).toBe(100);
    expect(a.recommendation.reason).toContain('split pots');
  });

  it('counts river hands exactly', () => {
    const r = riverShare(cards('Ks Qd'), cards('Kh 7s 2s 5d Jc'),
      [cards('Ac Ad'), cards('Kc Qh'), cards('9c 9d'), cards('8c 8d')] as [Card, Card][]);
    expect(r).toEqual({ share: 2.5 / 4, split: 1 / 4 });
  });
});

describe('outs', () => {
  it.each([
    // hero, board, script, total, clean
    ['5s Kd', '5h 6c 7d 8s', TURN, 5, 5],    // a 4 or a 9 gives everyone the straight
    ['Ks Qs', 'Ah 9h 4h 2h', TURN, 4, 0],    // a fifth heart gives everyone the flush
    ['Ac Qd', 'Kh Ks Kd', FLOP, 6, 6],       // the last king is everyone's
    ['9s 8d', 'Kh Ks 4d', FLOP, 6, 0],       // kings and nines is still only a pair of nines
    ['7s 7d', '7h Ks 2d', FLOP, 7, 7],       // a set fills up when the board pairs
    ['Ah 5h', 'Kh 9h 2c', FLOP, 15, 12],     // nine hearts and three aces
    ['9s 8d', 'Th 7c 2s', FLOP, 14, 8],      // open-ended, plus pairs that are below the ten
  ] as [string, string, Act[], number, number][])('%s on %s', (hero, board, script, outs, clean) => {
    const a = spot(hero, board, script);
    expect([a.outs, a.cleanOuts]).toEqual([outs, clean]);
  });

  it('gives the exact chance beside the rule of 2 or 4', () => {
    const next = spot('Ah 5h', 'Kh 9h 2c', FLOP);
    expect(next.equityMultiplier).toBe(2);
    expect(next.hitPct).toBeCloseTo((12 / 47) * 100);
    const both = spot('Ah 5h', 'Kh 9h 2c', [...FLOP, 'shove']);
    expect(both.equityMultiplier).toBe(4);
    expect(both.hitPct).toBeCloseTo((1 - (35 * 34) / (47 * 46)) * 100);
  });

  it('uses the rule of 2 when someone is all-in but betting goes on', () => {
    const a = spot('Ah 5h', 'Kh 9h 2c', [60, 'call', 'call', 'shove', 'call'], [2000, 2000, 160]);
    expect(a.equityMultiplier).toBe(2);
  });

  it('does not call a straight draw on the board yours', () => {
    expect(openEnded(cards('5s Kd'), cards('5h 6c 7d 8s'))).toBe(false);
    expect(openEnded(cards('9s Kd'), cards('6c 7d 8s 2h'))).toBe(true);
  });
});

describe('hands that share a pair with the board', () => {
  it('treats 88 on K-K-2 as one pair', () => {
    expect(spot('8s 8d', 'Kh Ks 2d', FLOP).onePair).toBe(true);
    expect(spot('Ks 7d', 'Kh 7s 2d', FLOP).onePair).toBe(false);
  });
});

describe('preflop advice', () => {
  it('defends the big blind much tighter against an early raise', () => {
    const utg: Act[] = [50, 'fold', 'fold', 'fold', 'fold'];
    const btn: Act[] = ['fold', 'fold', 'fold', 50, 'fold'];
    expect(spot('6d 5c', '', btn, SIX).recommendation.action).toBe('CALL');
    expect(spot('6d 5c', '', utg, SIX).recommendation.action).toBe('FOLD');
    expect(spot('Kd 8d', '', utg, SIX).recommendation.action).toBe('CALL');
    expect(spot('6d 5c', '', utg, SIX).chartCheck).toBeNull();
  });

  it('knows the big blind acts last against the small blind', () => {
    const r = spot('9d 7c', '', ['fold', 'fold', 'fold', 'fold', 50], SIX).recommendation;
    expect(r.action).toBe('CALL');
    expect(r.reason).toContain('act last');
  });

  it('re-raises good hands from the small blind, as the Position Guide says', () => {
    expect(spot('Ad Jc', '', ['fold', 'fold', 'fold', 50], SIX).recommendation.action).toBe('RAISE');
    expect(spot('Jd Td', '', [50, 'fold', 'fold', 'fold'], SIX).recommendation.action).toBe('FOLD');
  });

  it('plays small pairs for a set only when the stacks are deep enough', () => {
    expect(spot('4d 4c', '', [50, 'fold', 'fold'], SIX).recommendation).toMatchObject({ action: 'CALL' });
    const short = spot('4d 4c', '', [50, 'fold', 'fold'], Array(6).fill(400)).recommendation;
    expect(short.action).toBe('FOLD');
    expect(short.reason).toContain('not enough chips');
  });

  it('completes the small blind when limpers make it cheap', () => {
    const limps: Act[] = ['call', 'call', 'call', 'fold'];
    expect(spot('Kd 8d', '', limps, SIX).recommendation.callName).toBe('COMPLETE');
    expect(spot('7d 2c', '', limps, SIX).recommendation.action).toBe('FOLD');
  });

  it('does not count a short all-in as a 3-bet', () => {
    // UTG raises to 60 and the next player is all-in for 80, less than a full raise
    const a = spot('Ad Jc', '', [60, 'shove'], [2000, 2000, 2000, 2000, 2000, 80]);
    const shover = a.opponents.find(o => o.story.includes('all-in'))!;
    expect(shover.story).toBe('went all-in for a little more than the raise');
    expect(shover.share).toBeGreaterThan(0.15);
    expect(a.betLevel).toBe(1);
  });

  it('describes a big heads-up raise by the hands it really holds', () => {
    const r = spot('Kd 9c', '', [200]).recommendation;
    expect(r.reason).not.toContain('only strong hands');
    expect(r.reason).toMatch(/best 4\d% of hands/);
  });

  it('replaces the opening tip once someone has raised', () => {
    const a = spot('Ad Qc', '', [50, 'fold', 'fold'], SIX);
    expect(a.preflopNote).toContain("doesn't apply");
    expect(a.recommendation.why![0].text).toContain('you act after them');
  });
});

describe('when the price of a call matters', () => {
  const why = (a: ReturnType<typeof spot>) => (a.recommendation.why ?? []).map(p => p.concept);

  it('is not shown as the test for a first raise from the button', () => {
    const a = spot('Ah 6c', '', [], [2000, 2000, 2000]);
    expect(a.position).toBe('BTN');
    expect(a.recommendation.action).toBe('RAISE');
    // About 37.9% against two random hands, by an independent simulation
    expect(a.equityPct).toBeGreaterThan(35);
    expect(a.equityPct).toBeLessThan(41);
    expect(a.equityPct).toBeLessThan(a.potOddsPct + 1);
    expect(a.priceRole).toBe('chart');
    expect(why(a)).not.toContain('potOdds');
    expect(a.recommendation.why!.find(p => p.concept === 'equity')!.text).toContain('more than an even share (33%)');
  });

  it('is not the reason for a first-in fold either', () => {
    const a = spot('7h 2c', '', [], [2000, 2000, 2000]);
    expect(a.recommendation.action).toBe('FOLD');
    expect(a.priceRole).toBe('chart');
  });

  it('decides when your stack is too short to raise', () => {
    const a = spot('Ah 6c', '', [], [2000, 15, 2000]);
    expect(a.recommendation.action).toBe('CALL');
    expect(a.priceRole).toBe('decides');
    expect(why(a)).toContain('potOdds');
  });

  it('decides against a raise, and is absent when you can check', () => {
    expect(spot('Ah 6c', '', [50], [2000, 2000]).priceRole).toBe('decides');
    expect(spot('Ks Qd', 'Kh 7s 2s', FLOP).priceRole).toBe('none');
  });
});
