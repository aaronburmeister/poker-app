import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import type { BotDifficulty, BotPersonalityId, RoomOptions } from '@poker/shared';
import { addStats, EMPTY_STATS, readStyle, tallyHand, type PlayerStats } from '@poker/shared';
import { GameEngine } from '../GameEngine';
import { BotPlayer } from '../BotPlayer';
import { Deck } from '../Deck';

/**
 * Bot style harness: let the bots play each other, then check that the opponent HUD
 * reads each personality as the style it's named after. Seeded, so it's deterministic.
 * 6-handed at 50 big blinds the bots play roughly (VPIP / PFR / AF): Nit 9/2/0.7,
 * Calling Station 40/3/0.4, TAG 19/14/3, LAG 36/29/2.3, Maniac 60/46/10.
 */

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const HANDS = 600;
const LINEUP: BotPersonalityId[] = ['nit', 'calling_station', 'tag', 'lag', 'maniac', 'tag'];

/** Small, fast, seedable PRNG */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Play `hands` hands, resetting stacks each hand (cash-game style), and total the stats.
 * As in a real room, bots see everyone's stats so far and adjust to them.
 */
function simulate(
  lineup: BotPersonalityId[], hands: number, difficulty: BotDifficulty,
): Map<BotPersonalityId, PlayerStats> {
  const bot = new BotPlayer();
  const ids = lineup.map((p, i) => `${p}#${i}`);
  const totals = new Map(ids.map(id => [id, { ...EMPTY_STATS }]));
  let dealer: string | undefined;

  for (let h = 0; h < hands; h++) {
    const engine = new GameEngine(
      ids.map((id, i) => ({ id, name: id, chips: 1000, isBot: true, seatIndex: i, isConnected: true })),
      OPTS,
      { startingDealerPlayerId: dealer, createDeck: () => new Deck(Math.random) },
    );
    engine.startHand();
    for (let guard = 0; guard < 200 && engine.getCurrentPlayerId(); guard++) {
      const id = engine.getCurrentPlayerId()!;
      const personality = id.split('#')[0] as BotPersonalityId;
      const state = engine.getStateForPlayer(id);
      state.playerStats = Object.fromEntries(totals);
      engine.handleAction(id, bot.decide(state, id, personality, difficulty));
    }
    const tally = tallyHand(engine.getHandLog(), engine.getDealtInIds());
    for (const [id, s] of Object.entries(tally)) totals.set(id, addStats(totals.get(id)!, s));
    dealer = engine.getDealerId() ?? undefined;
  }

  // Merge seats that share a personality
  const byPersonality = new Map<BotPersonalityId, PlayerStats>();
  for (const [id, s] of totals) {
    const p = id.split('#')[0] as BotPersonalityId;
    byPersonality.set(p, addStats(byPersonality.get(p) ?? EMPTY_STATS, s));
  }
  return byPersonality;
}

// Personality is what a bot plays and difficulty is how well, so every personality should
// read as itself at every difficulty
describe.each<BotDifficulty>(['easy', 'medium', 'hard'])('bot personalities at %s, as read by the opponent HUD (6-handed)', difficulty => {
  let stats: Map<BotPersonalityId, PlayerStats>;

  beforeAll(() => {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(20261221));
    stats = simulate(LINEUP, HANDS, difficulty);
  });
  afterAll(() => { vi.restoreAllMocks(); });

  it.each<BotPersonalityId>(['nit', 'calling_station', 'tag', 'lag', 'maniac'])('%s plays like a %s', p => {
    expect(readStyle(stats.get(p)!)).toBe(p);
  });
});
