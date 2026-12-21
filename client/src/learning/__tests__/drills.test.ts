import { describe, it, expect } from 'vitest';
import type { Card } from '@poker/shared';
import { handKey, REFERENCE_RANGES, openingRangeFor } from '@poker/shared';
import {
  EMPTY_SCORE, generateDrill, scoreAnswer, straightAndFlushOuts, type Drill, type DrillType,
} from '../drills';

/** Seedable PRNG so every run sees the same drills */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const card = (s: string): Card => ({
  rank: s[0] as Card['rank'],
  suit: ({ s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' } as const)[s[1] as 's' | 'h' | 'd' | 'c'],
});

function many(type: DrillType, n = 300): Drill[] {
  const rng = mulberry32(42);
  return Array.from({ length: n }, () => generateDrill(type, rng));
}

const distinctCards = (cards: Card[]) => new Set(cards.map(c => `${c.rank}${c.suit}`)).size === cards.length;

function expectBalanced(drills: Drill[]) {
  const answers = new Set(drills.map(d => d.correct));
  for (const a of answers) {
    const share = drills.filter(d => d.correct === a).length / drills.length;
    expect(share, a).toBeGreaterThan(0.25);
  }
  expect(answers.size).toBe(2);
}

describe('open or fold drills', () => {
  const drills = many('open');

  it('answers match the seat’s opening chart', () => {
    for (const d of drills) {
      expect(handKey(d.heroCards)).toBe(d.handKey);
      const inRange = openingRangeFor(d.position!, false)!.hands.has(d.handKey);
      expect(d.correct).toBe(inRange ? 'RAISE' : 'FOLD');
      expect(d.options).toContain(d.correct);
      expect(d.explanation).toContain(d.handKey);
    }
  });

  it('mixes raises and folds, mostly near the edge of the chart', () => {
    expectBalanced(drills);
    // Folds are mostly hands a slightly later seat would open, not obvious trash
    const folds = drills.filter(d => d.correct === 'FOLD');
    const nearMisses = folds.filter(d => REFERENCE_RANGES.HU_BTN.hands.has(d.handKey));
    expect(nearMisses.length / folds.length).toBeGreaterThan(0.6);
  });
});

describe('big blind defence drills', () => {
  const drills = many('bbDefend');

  it('answers match the defending chart, and never ask about hands that should re-raise', () => {
    for (const d of drills) {
      expect(handKey(d.heroCards)).toBe(d.handKey);
      expect(d.correct).toBe(REFERENCE_RANGES.BB_DEFEND.hands.has(d.handKey) ? 'CALL' : 'FOLD');
      expect(['AA', 'KK', 'QQ', 'AKs', 'AKo']).not.toContain(d.handKey);
      expect(d.facts.find(f => f.label === 'Equity needed')!.value).toBe('27%');
    }
    expectBalanced(drills);
  });
});

describe('pot odds drills', () => {
  const drills = many('potOdds', 150);

  it('deals a pure draw on the turn with a clear right answer', () => {
    for (const d of drills) {
      expect(d.heroCards).toHaveLength(2);
      expect(d.board).toHaveLength(4);
      expect(distinctCards([...d.heroCards, ...d.board])).toBe(true);

      const outs = straightAndFlushOuts(d.heroCards, d.board).outs.length;
      expect(outs).toBeGreaterThanOrEqual(4);
      const pot = Number(d.facts.find(f => f.label === 'Pot')!.value);
      const bet = Number(d.facts.find(f => f.label === 'To call')!.value);
      const equity = outs / 46;
      const potOdds = bet / (pot + 2 * bet);
      expect(Math.abs(equity - potOdds)).toBeGreaterThanOrEqual(0.03);
      expect(d.correct).toBe(equity > potOdds ? 'CALL' : 'FOLD');
      expect(d.explanation).toContain(`${outs} outs`);
    }
    expectBalanced(drills);
  });

  it('counts a combo draw correctly', () => {
    // 9♠8♠ on 7♠ 6♦ 2♠ K♣: 9 spades for a flush, plus the 4 tens and 4 fives
    // for a straight minus the T♠ and 5♠ already counted
    const d = straightAndFlushOuts([card('9s'), card('8s')], [card('7s'), card('6d'), card('2s'), card('Kc')]);
    expect(d.flushOuts).toBe(9);
    expect(d.straightOuts).toBe(6);
    expect(d.outs).toHaveLength(15);
  });

  it('ignores cards that make a straight on the board by themselves', () => {
    // Board 9-8-7-6: any ten or five straightens the board, so only the hero's
    // higher straight (with the jack) would matter — and there's none here
    const d = straightAndFlushOuts([card('2c'), card('3d')], [card('9h'), card('8s'), card('7d'), card('6c')]);
    expect(d.outs).toHaveLength(0);
  });
});

describe('scoring', () => {
  it('tracks accuracy and streaks', () => {
    let s = EMPTY_SCORE;
    for (const ok of [true, true, false, true]) s = scoreAnswer(s, ok);
    expect(s).toEqual({ answered: 4, correct: 3, streak: 1, bestStreak: 2 });
  });
});
