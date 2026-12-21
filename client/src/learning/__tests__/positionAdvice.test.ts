import { describe, it, expect } from 'vitest';
import { preflopPositionAdvice, type PositionAdviceInput } from '../positionAdvice';

/** Folded to the hero in a 6-handed game, facing only the blinds */
const unopened = (over: Partial<PositionAdviceInput>): PositionAdviceInput => ({
  position: 'CO',
  headsUp: false,
  handKey: 'AKo',
  facingBet: true,
  betLevel: 0,
  numLimpers: 0,
  facingSingleSmallRaise: false,
  isPremium: false,
  potOddsPct: 30,
  ...over,
});

/** Hero in the big blind facing one 2.5 BB open */
const bbVsOpen = (over: Partial<PositionAdviceInput>): PositionAdviceInput => unopened({
  position: 'BB', betLevel: 1, facingSingleSmallRaise: true, potOddsPct: 27, ...over,
});

describe('preflopPositionAdvice — folded to you', () => {
  it('raises a hand in the seat’s opening range', () => {
    expect(preflopPositionAdvice(unopened({ position: 'CO', handKey: 'K9s' }))).toMatchObject({ action: 'RAISE', chart: 'open' });
  });

  it('folds a hand outside it', () => {
    const advice = preflopPositionAdvice(unopened({ position: 'CO', handKey: '97o' }));
    expect(advice).toMatchObject({ action: 'FOLD', chart: 'open' });
    expect(advice!.reason).toContain('cutoff opening range');
  });

  it('the same hand is a fold early and a raise on the button', () => {
    expect(preflopPositionAdvice(unopened({ position: 'UTG', handKey: 'K9s' }))!.action).toBe('FOLD');
    expect(preflopPositionAdvice(unopened({ position: 'BTN', handKey: 'K9s' }))!.action).toBe('RAISE');
  });

  it('explains why early folds are tight, and raise-or-fold in the small blind', () => {
    expect(preflopPositionAdvice(unopened({ position: 'UTG+1', handKey: 'Q9o' }))!.reason).toMatch(/act behind you/);
    expect(preflopPositionAdvice(unopened({ position: 'SB', handKey: '72o' }))!.reason).toMatch(/raise-or-fold/);
  });

  it('heads-up, the button raises most hands', () => {
    expect(preflopPositionAdvice(unopened({ position: 'BTN', headsUp: true, handKey: 'K2o' }))!.action).toBe('RAISE');
    expect(preflopPositionAdvice(unopened({ position: 'BTN', headsUp: true, handKey: '72o' }))!.action).toBe('FOLD');
  });

  it('does not apply once someone has limped or raised', () => {
    expect(preflopPositionAdvice(unopened({ numLimpers: 1 }))).toBeNull();
    expect(preflopPositionAdvice(unopened({ betLevel: 1 }))).toBeNull();
  });

  it('does not apply to the big blind with the option to check', () => {
    expect(preflopPositionAdvice(unopened({ position: 'BB', facingBet: false }))).toBeNull();
  });
});

describe('preflopPositionAdvice — big blind against one small raise', () => {
  it('defends a hand in the defending range', () => {
    const advice = preflopPositionAdvice(bbVsOpen({ handKey: '97o' }));
    expect(advice).toMatchObject({ action: 'CALL', chart: 'defend' });
    expect(advice!.reason).toContain('27%');
  });

  it('folds a hand outside it', () => {
    expect(preflopPositionAdvice(bbVsOpen({ handKey: '72o' }))).toMatchObject({ action: 'FOLD', chart: 'defend' });
  });

  it('leaves premium hands, bigger raises and multiway pots to the general advice', () => {
    expect(preflopPositionAdvice(bbVsOpen({ handKey: 'AA', isPremium: true }))).toBeNull();
    expect(preflopPositionAdvice(bbVsOpen({ facingSingleSmallRaise: false }))).toBeNull();
  });
});
