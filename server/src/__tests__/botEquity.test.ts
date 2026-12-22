import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Card, Rank, Suit } from '@poker/shared';
import { compareHands, getBestHand, REFERENCE_RANGES, rangeFraction, type RangeId } from '@poker/shared';
import { scoreHand } from '../bot/fastEval';
import { estimateEquity, preflopEquity } from '../bot/equity';
import { HANDS_BY_STRENGTH, handPercentile, inTop, topRange } from '../bot/handRanking';

const SUIT: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
/** "As Kh Td" → cards */
const cards = (s: string): Card[] => s.split(' ').map(t => ({ rank: t[0] as Rank, suit: SUIT[t[1]] }));

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(mulberry32(42)); });
afterEach(() => { vi.restoreAllMocks(); });

describe('fast hand scorer', () => {
  const beats = (a: string, b: string) => expect(scoreHand(cards(a))).toBeGreaterThan(scoreHand(cards(b)));
  const ties = (a: string, b: string) => expect(scoreHand(cards(a))).toBe(scoreHand(cards(b)));

  it('ranks the categories', () => {
    beats('5s 4s 3s 2s As Kd Kh', 'Kc Kd Kh Ks 2d 3c 9h'); // steel wheel beats quads
    beats('Kc Kd Kh Ks 2d', 'Ac Ad Ah Kc Kd');           // quads beat a full house
    beats('2c 2d 2h 3c 3d', 'As Ks Qs Js 9s');           // full house beats a flush
    beats('As 3s 5s 7s 9s', 'Ts Jd Qh Kc Ad');           // flush beats a straight
    beats('6d 5c 4h 3s 2d', 'Ac Ad Ah Kc Qd');           // straight beats trips
  });

  it('handles straights, the wheel and extra cards', () => {
    beats('6d 5c 4h 3s 2d', '5d 4c 3h 2s Ad');           // a six-high straight beats the wheel
    ties('5d 4c 3h 2s Ad Kc Qh', '5h 4d 3c 2c Ah 9d 8h');
    beats('9h 8d 7c 6s 5h 4d 3c', '8h 7d 6c 5s 4h Kd Kc'); // best five of seven
  });

  it('counts the flush when the same seven cards also make a straight', () => {
    beats('9s 8s 7d 6s 5s 2s Kc', 'Ts 9d 8c 7h 6d 2c 3d');
  });

  it('two sets of trips make a full house; three pairs play the best two', () => {
    beats('9s 9d 9h 4c 4d 4h 2s', '9c 9h 9d 3c 3d Ah Kd');
    ties('Ks Kd 7s 7d 3c 3d Ah', 'Kc Kh 7c 7h 2c 2d As');
  });

  it('uses kickers', () => {
    beats('As Ad Kc 7h 3d', 'Ah Ac Qc Jh Td');
    ties('As Ad Kc 7h 3d 2c', 'Ah Ac Kd 7s 3h 2d');
  });

  it('agrees with the shared evaluator on random hands', () => {
    const deck = cards('2s 3s 4s 5s 6s 7s 8s 9s Ts Js Qs Ks As 2h 3h 4h 5h 6h 7h 8h 9h Th Jh Qh Kh Ah '
      + '2d 3d 4d 5d 6d 7d 8d 9d Td Jd Qd Kd Ad 2c 3c 4c 5c 6c 7c 8c 9c Tc Jc Qc Kc Ac');
    const draw = (n: number) => {
      const d = [...deck];
      for (let i = 0; i < n; i++) {
        const j = i + Math.floor(Math.random() * (52 - i));
        [d[i], d[j]] = [d[j], d[i]];
      }
      return d.slice(0, n);
    };
    for (let i = 0; i < 20000; i++) {
      const n = 5 + (i % 3);
      const a = draw(n), b = draw(n);
      const slow = Math.sign(compareHands(getBestHand(a), getBestHand(b)));
      expect(Math.sign(scoreHand(a) - scoreHand(b))).toBe(slow);
    }
  });
});

describe('starting-hand ranking', () => {
  it('ranks all 169 hands once, best first', () => {
    expect(new Set(HANDS_BY_STRENGTH).size).toBe(169);
    expect(HANDS_BY_STRENGTH.slice(0, 3)).toEqual(['AA', 'KK', 'QQ']);
    expect(handPercentile('AA')).toBeCloseTo(6 / 1326);
    expect(handPercentile(HANDS_BY_STRENGTH[168])).toBe(1);
  });

  it.each<RangeId>(['UTG', 'HJ', 'CO', 'SB', 'BTN', 'BB_DEFEND', 'HU_BTN'])(
    'the top %s-chart share of hands is exactly that chart',
    id => {
      const chart = REFERENCE_RANGES[id];
      const top = HANDS_BY_STRENGTH.filter(k => inTop(k, rangeFraction(chart.hands)));
      expect(new Set(top)).toEqual(chart.hands);
    },
  );

  it('topRange always holds at least aces', () => {
    expect([...topRange(0)]).toEqual(['AA']);
    expect(topRange(1).size).toBe(169);
  });
});

describe('Monte Carlo equity', () => {
  it('aces win about 85% against a random hand', () => {
    expect(estimateEquity(cards('As Ah'), [], [topRange(1)], 3000)).toBeCloseTo(0.85, 1);
  });

  it('equity falls with each extra opponent', () => {
    const one = estimateEquity(cards('Ks Qs'), [], [topRange(1)], 2000);
    const two = estimateEquity(cards('Ks Qs'), [], [topRange(1), topRange(1)], 2000);
    expect(two).toBeLessThan(one - 0.15);
  });

  it('a made hand on the board is counted', () => {
    // Quad aces on the board with a king kicker: only another king or better can tie
    expect(estimateEquity(cards('Kh 2c'), cards('As Ad Ah Ac 3d'), [topRange(1)], 500)).toBeGreaterThan(0.9);
  });

  it('caches preflop results by hand, whatever the suits', () => {
    const a = preflopEquity(cards('Ts 9s'), [0.1], topRange);
    const b = preflopEquity(cards('Th 9h'), [0.1], topRange);
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(0.3);
    expect(a).toBeLessThan(0.45);
  });
});
