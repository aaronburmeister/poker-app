import { describe, it, expect } from 'vitest';
import { parseAction, parseAddBot, parseDifficulty, parsePlayerName, parseRoomOptions, parsePreferences } from '../validation';

const goodOptions = {
  maxPlayers: 6, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

describe('validation', () => {
  it('accepts the three bot difficulties and nothing else', () => {
    for (const d of ['easy', 'medium', 'hard']) expect(parseDifficulty(d)).toBe(d);
    expect(() => parseDifficulty('insane')).toThrow(/difficulty/);
    expect(() => parseDifficulty(undefined)).toThrow(/difficulty/);
  });

  it('add_bot takes a difficulty, or a difficulty with a name', () => {
    expect(parseAddBot('hard')).toEqual({ difficulty: 'hard', personality: 'random' });
    expect(parseAddBot({ difficulty: 'easy', name: '  Felix ' })).toEqual({ difficulty: 'easy', name: 'Felix', personality: 'random' });
    expect(parseAddBot({ difficulty: 'easy', personality: 'nit' })).toEqual({ difficulty: 'easy', name: undefined, personality: 'nit' });
    expect(parseAddBot({ difficulty: 'easy', personality: 'random' }).personality).toBe('random');
    expect(() => parseAddBot({ difficulty: 'easy', personality: 'wizard' })).toThrow(/personality/);
    expect(() => parseAddBot({ difficulty: 'insane', name: 'Felix' })).toThrow(/difficulty/);
    expect(() => parseAddBot({ difficulty: 'easy', name: 'x'.repeat(40) })).toThrow(/Name/);
    expect(() => parseAddBot(null)).toThrow(/difficulty/);
  });

  it('parseAction accepts well-formed actions and strips extra fields', () => {
    expect(parseAction({ type: 'FOLD', amount: 5 })).toEqual({ type: 'FOLD' });
    expect(parseAction({ type: 'RAISE', amount: 60 })).toEqual({ type: 'RAISE', amount: 60 });
  });

  it.each([
    null, 'FOLD', { type: 'BET' }, { type: 'RAISE' }, { type: 'RAISE', amount: NaN },
    { type: 'RAISE', amount: 40.5 }, { type: 'RAISE', amount: -5 }, { type: 'RAISE', amount: '60' },
  ])('parseAction rejects %j', bad => {
    expect(() => parseAction(bad)).toThrow();
  });

  it('parsePlayerName trims and bounds names', () => {
    expect(parsePlayerName('  Ann  ')).toBe('Ann');
    expect(() => parsePlayerName('   ')).toThrow();
    expect(() => parsePlayerName('x'.repeat(21))).toThrow();
    expect(() => parsePlayerName(42)).toThrow();
  });

  it('parseRoomOptions accepts the client defaults and derives blinds from the first level', () => {
    expect(parseRoomOptions({ ...goodOptions, smallBlind: 999 })).toEqual(goodOptions);
  });

  it.each([
    { maxPlayers: 100 },
    { maxPlayers: 1 },
    { startingChips: -5 },
    { startingChips: 10 }, // less than a big blind
    { blindLevels: [] },
    { blindLevels: [{ small: 30, big: 20 }] },
    { blindIncreaseInterval: 1.5 },
  ])('parseRoomOptions rejects %j', override => {
    expect(() => parseRoomOptions({ ...goodOptions, ...override })).toThrow();
  });

  it('parsePreferences requires a boolean', () => {
    expect(parsePreferences({ revealAllHands: true })).toEqual({ revealAllHands: true });
    expect(() => parsePreferences({ revealAllHands: 'yes' })).toThrow();
  });
});
