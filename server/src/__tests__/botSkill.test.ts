import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BotDifficulty, Card, GameState, PlayerStats, Position, Rank, RoomOptions, Suit } from '@poker/shared';
import { GameEngine } from '../GameEngine';
import { Deck } from '../Deck';
import { BotPlayer } from '../BotPlayer';
import { decidePostflop, rollPlan } from '../bot/postflop';
import { POSTFLOP_PROFILES } from '../bot/profiles';
import { SKILLS } from '../bot/skill';
import { MAX_THINK_MS, MIN_THINK_MS, thinkTime } from '../bot/timing';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(mulberry32(3)); });
afterEach(() => { vi.restoreAllMocks(); });

const SUIT: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (s: string): Card[] => s.split(' ').map(t => ({ rank: t[0] as Rank, suit: SUIT[t[1]] }));

/** 6-handed, everyone folds to `hero`, who holds `hole` */
function firstIn(hero: Position, hole: string): { state: GameState; id: string } {
  const ids = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
  const engine = new GameEngine(
    ids.map((id, i) => ({ id, name: id, chips: 1000, isBot: true, seatIndex: i, isConnected: true })), OPTS,
  );
  engine.startHand();
  for (;;) {
    const id = engine.getCurrentPlayerId()!;
    const state = engine.getStateForPlayer(id);
    const me = state.players.find(p => p.id === id)!;
    if (me.position === hero) {
      me.cards = cards(hole);
      return { state, id };
    }
    engine.handleAction(id, { type: 'FOLD' });
  }
}

type Act = 'check' | 'call' | number;

/** Heads-up stacked hand, p2 on the button; the state for whoever acts next */
function headsUp(holes: [string, string], board: string, script: [string, Act][], opponentStats?: PlayerStats) {
  const [h1, h2] = holes.map(cards);
  const engine = new GameEngine(
    ['p1', 'p2'].map((id, i) => ({ id, name: id, chips: 1000, isBot: true, seatIndex: i, isConnected: true })),
    OPTS, { createDeck: () => Deck.withTopCards([h1[0], h2[0], h1[1], h2[1], ...cards(board)]) },
  );
  engine.startHand();
  for (const [id, act] of script) {
    engine.handleAction(id, act === 'check' ? { type: 'CHECK' } : act === 'call' ? { type: 'CALL' } : { type: 'RAISE', amount: act });
  }
  const id = engine.getCurrentPlayerId()!;
  const state = engine.getStateForPlayer(id);
  if (opponentStats) state.playerStats = { p1: opponentStats };
  return { state, id };
}

const decide = (s: { state: GameState; id: string }, d: BotDifficulty) => new BotPlayer().decide(s.state, s.id, 'tag', d).type;

describe('skills by difficulty', () => {
  it('only Intermediate and Expert bots play by position', () => {
    // K9s is in the cutoff's chart but not under the gun's; K9o is in the button's only
    expect(decide(firstIn('UTG', 'Ks 9s'), 'hard')).toBe('FOLD');
    expect(decide(firstIn('UTG', 'Ks 9s'), 'easy')).toBe('RAISE');
    expect(decide(firstIn('BTN', 'Ks 9d'), 'hard')).toBe('RAISE');
    expect(decide(firstIn('BTN', 'Ks 9d'), 'easy')).toBe('FOLD');
  });

  it('a Beginner chases a draw that the price says to fold', () => {
    // Turn, a low flush draw, facing a pot-sized bet: under 20% to win, needing 33%
    const s = () => headsUp(['Qs Jd', '6h 5h'], 'Kh 9h 2c Td 7s',
      [['p2', 60], ['p1', 'call'], ['p1', 'check'], ['p2', 'check'], ['p1', 120]]);
    expect(decide(s(), 'medium')).toBe('FOLD');
    expect(decide(s(), 'easy')).toBe('CALL');
  });

  it('a Beginner reads a min-bet and an overbet the same way', () => {
    const river = (bet: number) => headsUp(['Qs Jd', '9h 8h'], 'Ah Kc 9d 7s 2h',
      [['p2', 60], ['p1', 'call'], ['p1', 'check'], ['p2', 'check'], ['p1', 'check'], ['p2', 'check'], ['p1', bet]]);
    const equity = (bet: number, d: BotDifficulty) => {
      const { state, id } = river(bet);
      const me = state.players.find(p => p.id === id)!;
      return decidePostflop(state, me, me.cards as Card[], POSTFLOP_PROFILES.tag,
        rollPlan(POSTFLOP_PROFILES.tag), SKILLS[d]).equity;
    };
    // (Monte Carlo runs differ by a percent or so)
    expect(Math.abs(equity(20, 'easy') - equity(500, 'easy'))).toBeLessThan(0.025);
    expect(equity(20, 'medium')).toBeGreaterThan(equity(500, 'medium') + 0.05);
  });

  it('only a Beginner gives up on its bluffs at random', () => {
    const lines = (d: BotDifficulty) => {
      let gaveUp = 0;
      for (let hand = 1; hand <= 60; hand++) {
        const bot = new BotPlayer();
        const flop = headsUp(['Qs Jd', '7c 4d'], 'Kh 8s 3c 2d 9h', [['p2', 60], ['p1', 'call'], ['p1', 'check']]);
        flop.state.handNumber = hand;
        if (bot.decide(flop.state, flop.id, 'maniac', d).type !== 'RAISE') continue;
        const turn = headsUp(['Qs Jd', '7c 4d'], 'Kh 8s 3c 2d 9h',
          [['p2', 60], ['p1', 'call'], ['p1', 'check'], ['p2', 80], ['p1', 'call'], ['p1', 'check']]);
        turn.state.handNumber = hand;
        if (bot.decide(turn.state, turn.id, 'maniac', d).type !== 'RAISE') gaveUp++;
      }
      return gaveUp;
    };
    expect(lines('medium')).toBe(0);
    expect(lines('easy')).toBeGreaterThan(0);
  });

  it('only Experts read opponents from their stats', () => {
    const maniac: PlayerStats = {
      riverRescues: 0, badBeats: 0, hands: 200, vpip: 124, vpipBaseline: 46, pfr: 94, postflopAggressive: 168, postflopCalls: 18,
      sawFlop: 99, showdowns: 30,
    };
    const river = (stats?: PlayerStats) => headsUp(['Qs Jd', '9h 8h'], 'Ah Kc 9d 7s 2h',
      [['p2', 60], ['p1', 'call'], ['p1', 'check'], ['p2', 'check'], ['p1', 'check'], ['p2', 'check'], ['p1', 120]],
      stats);
    expect(decide(river(maniac), 'medium')).toBe(decide(river(), 'medium'));
    expect(decide(river(maniac), 'hard')).toBe('CALL');
    expect(decide(river(), 'hard')).toBe('FOLD');
  });
});

describe('thinking time', () => {
  const spot = () => headsUp(['Qs Jd', '9h 8h'], 'Ah Kc 9d 7s 2h', [['p2', 60], ['p1', 'call'], ['p1', 'check']]);
  const average = (fn: () => number, n = 200) => Array.from({ length: n }, fn).reduce((a, b) => a + b, 0) / n;
  const time = (action: Parameters<typeof thinkTime>[2], strength: number, tells: number) => {
    const { state, id } = spot();
    return average(() => thinkTime(state, state.players.find(p => p.id === id)!, action, strength, tells));
  };

  it('stays within bounds', () => {
    const { state, id } = spot();
    const me = state.players.find(p => p.id === id)!;
    for (let i = 0; i < 500; i++) {
      const t = thinkTime(state, me, { type: 'RAISE', amount: 1000 }, Math.random(), Math.random());
      expect(t).toBeGreaterThanOrEqual(MIN_THINK_MS);
      expect(t).toBeLessThanOrEqual(MAX_THINK_MS);
    }
  });

  it('every bot thinks longer when more is at stake', () => {
    expect(time({ type: 'RAISE', amount: 940 }, 0.5, 0)).toBeGreaterThan(time({ type: 'CHECK' }, 0.5, 0) * 2);
  });

  it("an Expert's timing doesn't depend on its hand", () => {
    const strong = time({ type: 'RAISE', amount: 80 }, 0.95, SKILLS.hard.tells);
    const weak = time({ type: 'RAISE', amount: 80 }, 0.05, SKILLS.hard.tells);
    expect(Math.abs(strong - weak) / weak).toBeLessThan(0.1);
  });

  it("a Beginner's timing is a tell: slow before betting a strong hand, quick to check a weak one", () => {
    const strongBet = time({ type: 'RAISE', amount: 80 }, 0.95, SKILLS.easy.tells);
    const weakBet = time({ type: 'RAISE', amount: 80 }, 0.05, SKILLS.easy.tells);
    const weakCheck = time({ type: 'CHECK' }, 0.05, SKILLS.easy.tells);
    expect(strongBet).toBeGreaterThan(weakBet * 2);
    expect(weakCheck).toBeLessThan(700);
  });
});
