import { describe, expect, it } from 'vitest';
import { DEFAULT_LOBBY_SETUP, nextSavedBot, parseLobbySetup } from '../lobbyMemory';

const BLINDS = ['10/20', '25/50', '100/200'];

describe('remembered lobby setup', () => {
  it('reads back a saved setup', () => {
    const saved = {
      playerName: 'John', startingChips: 2000, maxPlayers: 4, startingBlinds: '25/50',
      blindIncreaseInterval: 5, tournamentSpeed: 'turbo',
      bots: [{ name: 'Felix', difficulty: 'hard', personality: 'maniac' }, { name: 'Joel', difficulty: 'easy', personality: 'random' }],
    };
    expect(parseLobbySetup(saved, BLINDS)).toEqual(saved);
  });

  it('starts from the defaults when nothing is stored', () => {
    expect(parseLobbySetup({}, BLINDS)).toEqual(DEFAULT_LOBBY_SETUP);
    expect(parseLobbySetup(null, BLINDS)).toEqual(DEFAULT_LOBBY_SETUP);
    expect(parseLobbySetup('junk', BLINDS)).toEqual(DEFAULT_LOBBY_SETUP);
  });

  it('drops invalid fields and keeps the valid ones', () => {
    const setup = parseLobbySetup({
      playerName: 'x'.repeat(30), startingChips: 50, maxPlayers: 12, startingBlinds: '1/2',
      blindIncreaseInterval: 5.5, tournamentSpeed: 'ludicrous',
      bots: [{ name: 'Felix', difficulty: 'insane' }, { name: '', difficulty: 'easy' }, { name: 'Joel', difficulty: 'medium' }, 'junk'],
    }, BLINDS);
    expect(setup).toEqual({ ...DEFAULT_LOBBY_SETUP, bots: [{ name: 'Joel', difficulty: 'medium', personality: 'random' }] });
  });

  it('treats a missing or unknown personality as Random', () => {
    const bots = [{ name: 'Felix', difficulty: 'hard' }, { name: 'Joel', difficulty: 'easy', personality: 'wizard' }];
    expect(parseLobbySetup({ bots }, BLINDS).bots.map(b => b.personality)).toEqual(['random', 'random']);
  });

  it('trims names', () => {
    expect(parseLobbySetup({ playerName: '  John ' }, BLINDS).playerName).toBe('John');
  });

  it('keeps at most eight bots', () => {
    const bots = Array.from({ length: 12 }, (_, i) => ({ name: `Bot${i}`, difficulty: 'easy' }));
    expect(parseLobbySetup({ bots }, BLINDS).bots).toHaveLength(8);
  });

  it('offers the saved bots in order, skipping names already at the table', () => {
    const saved = [
      { name: 'Felix', difficulty: 'hard' as const, personality: 'random' as const },
      { name: 'Joel', difficulty: 'easy' as const, personality: 'nit' as const },
    ];
    expect(nextSavedBot(saved, ['John'])?.name).toBe('Felix');
    expect(nextSavedBot(saved, ['John', 'felix'])?.name).toBe('Joel');
    expect(nextSavedBot(saved, ['John', 'Felix', 'Joel'])).toBeUndefined();
    expect(nextSavedBot([], ['John'])).toBeUndefined();
  });
});
