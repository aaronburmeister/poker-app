import { describe, it, expect } from 'vitest';
import type { Card } from '../types';
import {
  expandRange, handKey, openingRangeFor, rangeFraction, REFERENCE_RANGES, type RangeId,
} from '../ranges';

const card = (s: string): Card => ({
  rank: s[0] as Card['rank'],
  suit: ({ s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' } as const)[s[1] as 's' | 'h' | 'd' | 'c'],
});

describe('handKey', () => {
  it('orders high card first and marks suitedness', () => {
    expect(handKey([card('Ts'), card('Ah')])).toBe('ATo');
    expect(handKey([card('5d'), card('6d')])).toBe('65s');
    expect(handKey([card('9c'), card('9h')])).toBe('99');
  });
});

describe('expandRange', () => {
  it('expands pair, suited and offsuit plus-notation', () => {
    expect([...expandRange('QQ+')]).toEqual(['AA', 'KK', 'QQ']);
    expect([...expandRange('KTs+')].sort()).toEqual(['KJs', 'KQs', 'KTs']);
    expect([...expandRange('A9o+')].sort()).toEqual(['A9o', 'AJo', 'AKo', 'AQo', 'ATo']);
    expect([...expandRange('T9s, 77')].sort()).toEqual(['77', 'T9s']);
  });

  it('rejects malformed tokens', () => {
    for (const bad of ['AK', 'KAs', 'XYs', 'AKx', '7']) {
      expect(() => expandRange(bad), bad).toThrow();
    }
  });

  it('the whole deck is 1,326 combos', () => {
    const all = expandRange(
      '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, ' +
      'A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o',
    );
    expect(all.size).toBe(169);
    expect(rangeFraction(all)).toBe(1);
  });
});

describe('reference ranges', () => {
  // Combo counts worked out by hand; the guide text quotes these percentages
  it.each<[RangeId, number]>([
    ['UTG', 212],       // ~16%
    ['HJ', 264],        // ~20%
    ['CO', 358],        // ~27%
    ['BTN', 578],       // ~44%
    ['SB', 486],        // ~37%
    ['BB_DEFEND', 782], // ~59%
    ['HU_BTN', 1026],   // ~77%
  ])('%s covers %i combos', (id, combos) => {
    expect(Math.round(rangeFraction(REFERENCE_RANGES[id].hands) * 1326)).toBe(combos);
  });

  it('each later position opens everything the earlier one does', () => {
    const order: RangeId[] = ['UTG', 'HJ', 'CO', 'BTN', 'HU_BTN'];
    for (let i = 1; i < order.length; i++) {
      const earlier = REFERENCE_RANGES[order[i - 1]].hands;
      const later = REFERENCE_RANGES[order[i]].hands;
      const missing = [...earlier].filter(h => !later.has(h));
      expect(missing, `${order[i]} should contain ${order[i - 1]}`).toEqual([]);
    }
  });

  it('maps positions to opening ranges', () => {
    expect(openingRangeFor('UTG+2', false)!.id).toBe('UTG');
    expect(openingRangeFor('LJ', false)!.id).toBe('HJ');
    expect(openingRangeFor('BTN', true)!.id).toBe('HU_BTN');
    expect(openingRangeFor('BB', false)).toBeNull();
  });
});
