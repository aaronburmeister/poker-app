import { describe, it, expect } from 'vitest';
import type { GamePhase, HandLogEntry } from '../types';
import {
  addStats, baselineVpip, EMPTY_STATS, readStyle, statLine, tallyHand, type PlayerStats,
} from '../stats';

const act = (street: GamePhase, playerId: string, actionText: string, amount?: number): HandLogEntry =>
  ({ street, playerId, playerName: playerId, actionText, amount });
const marker = (street: GamePhase): HandLogEntry =>
  ({ street, playerName: '', actionText: '', isStreetMarker: true });

/** 3-handed: btn acts first preflop, sb, bb */
const blinds = [
  act('preflop', 'btn', 'is the Dealer'),
  act('preflop', 'sb', 'posts small blind', 10),
  act('preflop', 'bb', 'posts big blind', 20),
];
const players = ['btn', 'sb', 'bb'];

describe('tallyHand — preflop', () => {
  it('counts calls and raises as VPIP, raises as PFR, and ignores blinds and the BB check', () => {
    const t = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'raises to', 60),
      act('preflop', 'sb', 'calls', 50),
      act('preflop', 'bb', 'folds'),
    ], players);
    expect([t.btn.vpip, t.btn.pfr]).toEqual([1, 1]);
    expect([t.sb.vpip, t.sb.pfr]).toEqual([1, 0]);
    expect([t.bb.vpip, t.bb.pfr]).toEqual([0, 0]);
    expect(t.btn.hands + t.sb.hands + t.bb.hands).toBe(3);
  });

  it('a big blind who checks his option did not voluntarily play', () => {
    const t = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'folds'),
      act('preflop', 'sb', 'calls', 10),
      act('preflop', 'bb', 'checks'),
    ], players);
    expect(t.sb.vpip).toBe(1);
    expect(t.bb.vpip).toBe(0);
  });

  it('an all-in over the current bet is a raise; for less it is a call', () => {
    const t = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'goes all-in for', 15), // short: less than the 20 big blind
      act('preflop', 'sb', 'goes all-in for', 300),
      act('preflop', 'bb', 'folds'),
    ], players);
    expect([t.btn.vpip, t.btn.pfr]).toEqual([1, 0]);
    expect([t.sb.vpip, t.sb.pfr]).toEqual([1, 1]);
  });
});

describe('tallyHand — after the flop', () => {
  it('counts bets and raises against calls, resetting the bet level each street', () => {
    const t = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'calls', 20),
      act('preflop', 'sb', 'calls', 10),
      act('preflop', 'bb', 'checks'),
      act('flop', 'sb', 'bets', 20),
      act('flop', 'bb', 'raises to', 60),
      act('flop', 'btn', 'calls', 60),
      act('flop', 'sb', 'folds'),
      act('flop', 'bb', 'calls', 0),
      act('turn', 'bb', 'goes all-in for', 40), // new street: 40 > 0, a bet
      act('turn', 'btn', 'goes all-in for', 30), // less than 40: a call
      marker('river'),
    ], players);
    expect([t.sb.postflopAggressive, t.sb.postflopCalls]).toEqual([1, 0]);
    expect([t.bb.postflopAggressive, t.bb.postflopCalls]).toEqual([2, 1]);
    expect([t.btn.postflopAggressive, t.btn.postflopCalls]).toEqual([0, 2]);
  });

  it('tracks seeing the flop and going to showdown', () => {
    const contested = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'folds'),
      act('preflop', 'sb', 'calls', 10),
      act('preflop', 'bb', 'checks'),
      act('flop', 'sb', 'checks'),
      act('flop', 'bb', 'checks'),
      act('turn', 'sb', 'checks'),
      act('turn', 'bb', 'checks'),
      act('river', 'sb', 'checks'),
      act('river', 'bb', 'checks'),
    ], players);
    expect([contested.btn.sawFlop, contested.btn.showdowns]).toEqual([0, 0]);
    expect([contested.sb.sawFlop, contested.sb.showdowns]).toEqual([1, 1]);

    const foldedOnFlop = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'calls', 20),
      act('preflop', 'sb', 'folds'),
      act('preflop', 'bb', 'checks'),
      act('flop', 'bb', 'bets', 20),
      act('flop', 'btn', 'folds'),
    ], players);
    expect([foldedOnFlop.bb.sawFlop, foldedOnFlop.bb.showdowns]).toEqual([1, 0]);
    expect(foldedOnFlop.btn.sawFlop).toBe(1);
  });

  it('a preflop all-in run out to showdown counts as seeing the flop', () => {
    const t = tallyHand([
      ...blinds,
      act('preflop', 'btn', 'goes all-in for', 1000),
      act('preflop', 'sb', 'folds'),
      act('preflop', 'bb', 'goes all-in for', 980),
      marker('flop'), marker('turn'), marker('river'),
    ], players);
    expect([t.btn.sawFlop, t.btn.showdowns, t.bb.showdowns, t.sb.sawFlop]).toEqual([1, 1, 1, 0]);
  });
});

describe('derived numbers', () => {
  it('statLine turns counts into percentages and an aggression factor', () => {
    const s: PlayerStats = { ...EMPTY_STATS, hands: 20, vpip: 5, vpipBaseline: 4.6, pfr: 4, postflopAggressive: 6, postflopCalls: 3, sawFlop: 4, showdowns: 1 };
    expect(statLine(s)).toEqual({ hands: 20, vpipPct: 25, typicalVpipPct: 23, pfrPct: 20, af: 2, wtsdPct: 25 });
  });

  it('statLine handles empty samples', () => {
    expect(statLine(EMPTY_STATS)).toMatchObject({ vpipPct: null, af: null, wtsdPct: null });
    expect(statLine({ ...EMPTY_STATS, hands: 1, postflopAggressive: 2 }).af).toBe(Infinity);
  });

  it('a solid player plays more hands at shorter tables', () => {
    expect(baselineVpip(6)).toBeCloseTo(0.23);
    expect(baselineVpip(2)).toBeGreaterThan(baselineVpip(3));
    expect(baselineVpip(1)).toBe(baselineVpip(2));
    expect(baselineVpip(12)).toBe(baselineVpip(9));
  });

  it('addStats sums every field', () => {
    const one = tallyHand([...blinds, act('preflop', 'btn', 'raises to', 60), act('preflop', 'sb', 'folds'), act('preflop', 'bb', 'folds')], players).btn;
    expect(addStats(one, one)).toMatchObject({ hands: 2, vpip: 2, pfr: 2 });
  });
});

describe('readStyle', () => {
  /** 100 hands at a 6-handed table (a solid player's VPIP there is 23%) */
  const sixMax = (vpip: number, pfr: number, extra: Partial<PlayerStats> = {}): PlayerStats =>
    ({ ...EMPTY_STATS, hands: 100, vpipBaseline: 23, vpip, pfr, ...extra });

  it.each([
    ['nit', 12, 3],
    ['tag', 21, 17],
    ['lag', 38, 28],
    ['calling_station', 45, 6],
    ['maniac', 70, 45],
  ] as const)('reads %s from VPIP %i / PFR %i', (style, vpip, pfr) => {
    expect(readStyle(sixMax(vpip, pfr))).toBe(style);
  });

  it('post-flop aggression makes a passive preflop player aggressive', () => {
    const station = sixMax(70, 20);
    expect(readStyle(station)).toBe('calling_station');
    expect(readStyle({ ...station, postflopAggressive: 30, postflopCalls: 5 })).toBe('maniac');
    // …but not on a tiny post-flop sample
    expect(readStyle({ ...station, postflopAggressive: 4, postflopCalls: 1 })).toBe('calling_station');
  });

  it('hyper-aggression after the flop plus a little looseness reads as a maniac', () => {
    // Mostly short-handed (a solid player would play ~50%): 60% isn't "loose" on its own,
    // but betting or raising every time after the flop is a maniac's game
    const shortHanded = { ...EMPTY_STATS, hands: 20, vpipBaseline: 10, vpip: 12, pfr: 7 };
    expect(readStyle({ ...shortHanded, postflopAggressive: 3, postflopCalls: 1 })).toBe('tag');
    expect(readStyle({ ...shortHanded, postflopAggressive: 14, postflopCalls: 0 })).toBe('maniac');
    // A tight player who bets everything is still a TAG
    expect(readStyle({ ...shortHanded, vpip: 9, postflopAggressive: 14, postflopCalls: 0 })).toBe('tag');
  });

  it('judges looseness against the table size', () => {
    // 55% VPIP is loose 6-handed but normal heads-up (a solid player plays ~60%)
    expect(readStyle(sixMax(55, 40))).toBe('maniac');
    expect(readStyle({ ...sixMax(55, 40), vpipBaseline: 60 })).toBe('tag');
  });

  it('needs enough hands', () => {
    expect(readStyle({ ...sixMax(12, 3), hands: 14, vpipBaseline: 14 * 0.23 })).toBeNull();
  });
});
