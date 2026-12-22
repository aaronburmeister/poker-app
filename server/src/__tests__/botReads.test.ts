import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BotPersonalityId, Card, GameState, PlayerStats, Rank, RoomOptions, Suit } from '@poker/shared';
import { comboCount } from '@poker/shared';
import { GameEngine } from '../GameEngine';
import { Deck } from '../Deck';
import { BotPlayer } from '../BotPlayer';
import { combosOfRange } from '../bot/equity';
import { HANDS_BY_STRENGTH, topRange } from '../bot/handRanking';
import { modelOf, NEUTRAL } from '../bot/opponentModel';
import { narrow } from '../bot/reads';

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

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(mulberry32(5)); });
afterEach(() => { vi.restoreAllMocks(); });

const SUIT: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (s: string): Card[] => s.split(' ').map(t => ({ rank: t[0] as Rank, suit: SUIT[t[1]] }));

/** Session stats at a 6-handed table (a solid player's VPIP there is 23%) */
function stats(hands: number, vpip: number, pfr: number, af: number, wtsd: number): PlayerStats {
  const postflop = Math.round(hands * vpip * 1.5);
  const calls = Math.round(postflop / (af + 1));
  const sawFlop = Math.round(hands * vpip * 0.8);
  return {
    hands, vpip: Math.round(hands * vpip), vpipBaseline: hands * 0.23, pfr: Math.round(hands * pfr),
    postflopAggressive: postflop - calls, postflopCalls: calls, sawFlop, showdowns: Math.round(sawFlop * wtsd),
  };
}
const NIT = stats(200, 0.09, 0.02, 0.7, 0.25);
const STATION = stats(200, 0.44, 0.03, 0.4, 0.5);
const MANIAC = stats(200, 0.62, 0.47, 9, 0.3);

describe('opponent model', () => {
  it('is neutral with no stats', () => {
    expect(modelOf(undefined)).toEqual(NEUTRAL);
  });

  it('reads each style in the right direction', () => {
    const nit = modelOf(NIT), station = modelOf(STATION), maniac = modelOf(MANIAC);
    expect(nit.loose).toBeLessThan(0.6);
    expect(nit.aggression).toBeLessThan(0.5);
    expect(station.loose).toBeGreaterThan(1.5);
    expect(station.callsDown).toBeGreaterThan(1.6);
    expect(station.raises).toBeLessThan(0.5);
    expect(maniac.loose).toBeGreaterThan(2);
    expect(maniac.aggression).toBeGreaterThan(2);
  });

  it('only loose, passive players count as calling down, however often others reach showdown', () => {
    // Nits and TAGs can reach showdown often because they only continue with good hands
    expect(modelOf(stats(200, 0.09, 0.02, 0.7, 0.6)).callsDown).toBeLessThan(1.6);
    expect(modelOf(stats(200, 0.2, 0.15, 2.5, 0.5)).callsDown).toBeLessThan(1.3);
    expect(modelOf(MANIAC).callsDown).toBeLessThan(1.3);
  });

  it('trusts a small sample less', () => {
    const few = modelOf(stats(5, 0.62, 0.47, 9, 0.3));
    const many = modelOf(MANIAC);
    expect(few.loose).toBeGreaterThan(1);
    expect(few.loose).toBeLessThan(many.loose);
    expect(Math.abs(Math.log(few.aggression))).toBeLessThan(Math.abs(Math.log(many.aggression)));
  });

  it('stays finite for a player who has never called after the flop', () => {
    const m = modelOf({ ...MANIAC, postflopCalls: 0 });
    expect(Number.isFinite(m.aggression)).toBe(true);
  });
});

describe('reading bets by who makes them', () => {
  it("a Maniac's bet holds more weak hands than a Nit's", () => {
    const board = cards('Kh 7h 2c');
    const range = combosOfRange(topRange(0.4));
    const bet = { street: 'flop' as const, kind: 'bet' as const, sizeOfPot: 0.75 };
    const weak = (cs: typeof range) => cs.filter(c => !c.some(x => ['K', '7', '2'].includes(x.rank))
      && c[0].rank !== c[1].rank && c[0].suit !== 'hearts' && c[1].suit !== 'hearts').length;
    const fromNit = narrow(range, board, bet, modelOf(NIT));
    const fromManiac = narrow(range, board, bet, modelOf(MANIAC));
    expect(weak(fromManiac)).toBeGreaterThan(weak(fromNit) * 3);
  });

  it("a sticky player's call keeps more of their range", () => {
    const board = cards('Kh 7h 2c');
    const range = combosOfRange(topRange(0.4));
    const call = { street: 'flop' as const, kind: 'call' as const, sizeOfPot: 0.5 };
    expect(narrow(range, board, call, modelOf(STATION)).length)
      .toBeGreaterThan(narrow(range, board, call, NEUTRAL).length);
  });
});

type Act = 'check' | 'call' | number;

/** Heads-up stacked hand; p2 is the button. Returns the state for whoever acts next. */
function play(holes: [string, string], board: string, script: [string, Act][], opponentStats?: PlayerStats) {
  const [h1, h2] = holes.map(cards);
  const top = [h1[0], h2[0], h1[1], h2[1], ...cards(board)];
  const engine = new GameEngine(
    ['p1', 'p2'].map((id, i) => ({ id, name: id, chips: 1000, isBot: true, seatIndex: i, isConnected: true })),
    OPTS, { createDeck: () => Deck.withTopCards(top) },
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

const RIVER_BET: [string, Act][] = [
  ['p2', 60], ['p1', 'call'], ['p1', 'check'], ['p2', 'check'], ['p1', 'check'], ['p2', 'check'], ['p1', 120],
];

describe('adjusting to opponents', () => {
  it('calls a Maniac down lighter than a Nit', () => {
    for (const hero of ['9h 8h', 'Kd 4c']) {
      const vsNit = play(['Qs Jd', hero], 'Ah Kc 9d 7s 2h', RIVER_BET, NIT);
      const vsManiac = play(['Qs Jd', hero], 'Ah Kc 9d 7s 2h', RIVER_BET, MANIAC);
      expect(new BotPlayer().decide(vsNit.state, vsNit.id, 'tag').type, hero).toBe('FOLD');
      expect(new BotPlayer().decide(vsManiac.state, vsManiac.id, 'tag').type, hero).toBe('CALL');
    }
  });

  it('still folds a hand that beats no bluff', () => {
    // 4-3 high loses even to a Maniac's bluffs
    for (const p of ['tag', 'calling_station'] as BotPersonalityId[]) {
      const s = play(['Qs Jd', '4c 3d'], 'Ah Kc 9d 7s 2h', RIVER_BET, MANIAC);
      expect(new BotPlayer().decide(s.state, s.id, p).type, p).toBe('FOLD');
    }
  });

  it('never bluffs with nothing into a Calling Station', () => {
    for (const p of ['tag', 'lag', 'maniac'] as BotPersonalityId[]) {
      let bluffsVsNeutral = 0;
      for (let k = 0; k < 40; k++) {
        // Checked to the button on the flop with seven-high and no draw. (Ace-high can be a
        // thin value bet against a Station's very wide range, so it isn't used here.)
        const vsStation = play(['Qs Jd', '7c 4d'], 'Kh 8s 3c 2d 9h', [['p2', 60], ['p1', 'call'], ['p1', 'check']], STATION);
        expect(new BotPlayer().decide(vsStation.state, vsStation.id, p).type, p).toBe('CHECK');
        const vsUnknown = play(['Qs Jd', '7c 4d'], 'Kh 8s 3c 2d 9h', [['p2', 60], ['p1', 'call'], ['p1', 'check']]);
        if (new BotPlayer().decide(vsUnknown.state, vsUnknown.id, p).type === 'RAISE') bluffsVsNeutral++;
      }
      expect(bluffsVsNeutral, p).toBeGreaterThan(0);
    }
  });

  it('still bluffs a Nit who reaches showdown a lot', () => {
    const stickyNit = stats(200, 0.09, 0.02, 0.7, 0.6);
    let bluffs = 0;
    for (let k = 0; k < 40; k++) {
      const s = play(['Qs Jd', '7c 4d'], 'Kh 8s 3c 2d 9h', [['p2', 60], ['p1', 'call'], ['p1', 'check']], stickyNit);
      if (new BotPlayer().decide(s.state, s.id, 'tag').type === 'RAISE') bluffs++;
    }
    expect(bluffs).toBeGreaterThan(0);
  });

  it('steals more when the players left to act are Nits', () => {
    const shareRaised = (blinds?: PlayerStats) => {
      let raised = 0;
      for (const key of HANDS_BY_STRENGTH) {
        const ids = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
        const engine = new GameEngine(
          ids.map((id, i) => ({ id, name: id, chips: 1000, isBot: true, seatIndex: i, isConnected: true })), OPTS,
        );
        engine.startHand();
        let state: GameState;
        for (;;) {
          const id = engine.getCurrentPlayerId()!;
          state = engine.getStateForPlayer(id);
          if (state.players.find(p => p.id === id)!.position === 'BTN') break;
          engine.handleAction(id, { type: 'FOLD' });
        }
        const me = state.players.find(p => p.id === state.myPlayerId)!;
        me.cards = key.length === 2 || key[2] === 'o'
          ? [{ rank: key[0] as Rank, suit: 'spades' }, { rank: key[1] as Rank, suit: 'hearts' }]
          : [{ rank: key[0] as Rank, suit: 'spades' }, { rank: key[1] as Rank, suit: 'spades' }];
        if (blinds) {
          state.playerStats = Object.fromEntries(state.players.filter(p => p.position === 'SB' || p.position === 'BB')
            .map(p => [p.id, blinds]));
        }
        if (new BotPlayer().decide(state, me.id, 'tag').type === 'RAISE') raised += comboCount(key);
      }
      return raised / 1326;
    };
    const unknown = shareRaised();
    expect(shareRaised(NIT)).toBeGreaterThan(unknown * 1.2);
    expect(shareRaised(STATION)).toBeLessThan(unknown);
  });
});
