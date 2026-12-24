import { describe, expect, it } from 'vitest';
import { clampTyped, defaultSize, middleOf, sizeOptions, suggestedIds, type SizingSpot } from '../betSizing';

const spot = (s: Partial<SizingSpot>): SizingSpot => ({
  preflop: true, currentBet: 20, minRaise: 40, myBet: 0, allInTotal: 1000,
  pot: 30, bigBlind: 20, smallBlind: 10, limpers: 0, ...s,
});
const amounts = (s: SizingSpot) => sizeOptions(s).map(o => [o.label, o.amount]);

describe('bet sizing', () => {
  it('opens to 2.5, 3 and 4 big blinds', () => {
    expect(amounts(spot({}))).toEqual([['2.5×', 50], ['3×', 60], ['4×', 80]]);
  });

  it('adds a big blind per limper', () => {
    expect(amounts(spot({ limpers: 2, pot: 70 }))).toEqual([['2.5×', 90], ['3×', 100], ['4×', 120]]);
  });

  it('re-raises in multiples of the raise', () => {
    expect(amounts(spot({ currentBet: 60, minRaise: 100, pot: 90 }))).toEqual([['2.5×', 150], ['3×', 180], ['4×', 240]]);
  });

  it('bets fractions of the pot after the flop', () => {
    expect(amounts(spot({ preflop: false, currentBet: 0, minRaise: 20, pot: 120 })))
      .toEqual([['⅓', 40], ['½', 60], ['⅔', 80], ['Pot', 120]]);
  });

  it('raises a bet by a fraction of the pot after calling', () => {
    // Pot 100 plus a 50 bet = 150 in the middle. Calling makes 200, so a pot raise is to 50 + 200.
    const s = spot({ preflop: false, currentBet: 50, minRaise: 100, pot: 150 });
    expect(sizeOptions(s).find(o => o.id === 'pot')!.amount).toBe(250);
    expect(sizeOptions(s).find(o => o.id === 'half')!.amount).toBe(150);
  });

  it('counts what you already put in when raising', () => {
    // You bet 50 and were raised to 150; the pot is 100 + 50 + 150 = 300. Calling 100 makes 400.
    const s = spot({ preflop: false, currentBet: 150, myBet: 50, minRaise: 250, pot: 300 });
    expect(sizeOptions(s).find(o => o.id === 'pot')!.amount).toBe(550);
  });

  it('rounds to the small blind', () => {
    expect(amounts(spot({ preflop: false, currentBet: 0, minRaise: 20, pot: 100 }))[0]).toEqual(['⅓', 30]);
  });

  it('turns sizes below the minimum into one "Min" button', () => {
    expect(amounts(spot({ preflop: false, currentBet: 0, minRaise: 20, pot: 40 })))
      .toEqual([['Min', 20], ['⅔', 30], ['Pot', 40]]);
  });

  it('leaves sizes that reach your stack to the All-in button', () => {
    expect(amounts(spot({ allInTotal: 70 }))).toEqual([['2.5×', 50], ['3×', 60]]);
    expect(amounts(spot({ allInTotal: 45 }))).toEqual([]);
  });

  it('starts at 3× preflop and two-thirds pot after the flop', () => {
    const pre = spot({});
    expect(defaultSize(pre, sizeOptions(pre))?.amount).toBe(60);
    const post = spot({ preflop: false, currentBet: 0, minRaise: 20, pot: 120 });
    expect(defaultSize(post, sizeOptions(post))?.amount).toBe(80);
  });

  it('falls back to a smaller size when the usual one is out of reach', () => {
    const s = spot({ allInTotal: 55 });
    expect(defaultSize(s, sizeOptions(s))?.amount).toBe(50);
  });

  it('keeps a typed amount between the minimum and all-in', () => {
    const s = spot({});
    expect(clampTyped('75', s)).toBe(75);
    expect(clampTyped('1,200', s)).toBe(1000);
    expect(clampTyped('5', s)).toBe(40);
    expect(clampTyped('', s)).toBeNull();
    expect(clampTyped('abc', s)).toBeNull();
  });
});

describe('marking the suggested sizes', () => {
  const s = spot({ preflop: false, currentBet: 0, minRaise: 20, pot: 110 }); // sizes 40, 60, 70, 110

  it('marks every size inside the range, allowing for rounding', () => {
    expect([...suggestedIds(sizeOptions(s), { min: 74, max: 110 }, 10)]).toEqual(['twothirds', 'pot']);
  });

  it('marks nothing when the range falls between two sizes', () => {
    expect(suggestedIds(sizeOptions(s), { min: 85, max: 95 }, 10).size).toBe(0);
  });

  it('starts a custom amount in the middle of the range', () => {
    expect(middleOf({ min: 50, max: 67 }, 10)).toBe(60);
    expect(middleOf({ min: 333, max: 333 }, 10)).toBe(333);
  });
});
