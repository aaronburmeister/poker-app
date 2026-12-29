import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BotPersonalityId, Card, GameState, PlayerAction, Position, Rank, RoomOptions, Suit } from '@poker/shared';
import { comboCount, HANDS_BY_STRENGTH } from '@poker/shared';
import { Deck } from '../Deck';
import { GameEngine } from '../GameEngine';
import { BotPlayer } from '../BotPlayer';
import { readPreflop } from '../bot/preflop';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const BB = 20;

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(mulberry32(7)); });
afterEach(() => { vi.restoreAllMocks(); });

const SUIT: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };

/** "As Kh" → cards, or a hand key like "AKs" / "72o" / "QQ" → one combo of it */
function holeCards(s: string): Card[] {
  if (s.includes(' ')) return s.split(' ').map(t => ({ rank: t[0] as Rank, suit: SUIT[t[1]] }));
  const second: Suit = s[2] === 's' ? 'spades' : 'hearts';
  return [{ rank: s[0] as Rank, suit: 'spades' }, { rank: s[1] as Rank, suit: second }];
}

/** 'call', 'shove', or a raise to this many big blinds */
type Act = 'call' | 'shove' | number;

/**
 * Play a real 6-handed hand up to the hero's turn. `script` lists the actions to take in
 * order, by position; anyone else whose turn comes up folds. The hero is dealt `cards`.
 */
function spot(
  hero: Position, cards: string, script: [Position, Act][] = [],
  opts: { chips?: number; players?: number } = {},
): { state: GameState; id: string } {
  const n = opts.players ?? 6;
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const engine = new GameEngine(
    ids.map((id, i) => ({ id, name: id, chips: opts.chips ?? 1000, isBot: true, seatIndex: i, isConnected: true })),
    OPTS,
  );
  engine.startHand();
  const queue = [...script];
  for (let guard = 0; guard < 50; guard++) {
    const id = engine.getCurrentPlayerId();
    if (!id) throw new Error('Hand ended before the hero acted');
    const state = engine.getStateForPlayer(id);
    const me = state.players.find(p => p.id === id)!;
    const next = queue[0];
    if (next && next[0] === me.position) {
      queue.shift();
      const act = next[1];
      engine.handleAction(id,
        act === 'call' ? { type: 'CALL' }
        : act === 'shove' ? { type: 'ALL_IN' }
        : { type: 'RAISE', amount: act * BB });
    } else if (me.position === hero && queue.length === 0) {
      me.cards = holeCards(cards);
      return { state, id };
    } else {
      engine.handleAction(id, { type: 'FOLD' });
    }
  }
  throw new Error('Script never reached the hero');
}

const bot = new BotPlayer();
const decide = (personality: BotPersonalityId, s: { state: GameState; id: string }): PlayerAction =>
  bot.decide(s.state, s.id, personality);

/** Share of all starting combos (0–1) for which `pred` holds in the spot */
function shareOfHands(
  personality: BotPersonalityId,
  make: (key: string) => { state: GameState; id: string },
  pred: (a: PlayerAction) => boolean,
): number {
  let hit = 0;
  for (const key of HANDS_BY_STRENGTH) if (pred(decide(personality, make(key)))) hit += comboCount(key);
  return hit / 1326;
}

const continues = (a: PlayerAction) => a.type !== 'FOLD';
const raises = (a: PlayerAction) => a.type === 'RAISE';

describe('reading the preflop action', () => {
  it('counts limpers, raises and callers', () => {
    const { state } = spot('SB', 'AA', [['UTG', 'call'], ['HJ', 4], ['CO', 'call'], ['BTN', 12]]);
    const s = readPreflop(state);
    expect(s.limpers).toBe(1);
    expect(s.raises).toBe(2);
    expect(state.players.find(p => p.id === s.lastRaiserId)!.position).toBe('BTN');
    expect(s.lastRaiseTo).toBe(240);
    expect(s.callersSinceRaise).toEqual([]);
    expect(s.potBeforeLastRaise).toBe(10 + 20 + 20 + 80 + 80);
    expect(s.pot).toBe(10 + 20 + 20 + 80 + 80 + 240);
  });
});

describe('opening the pot', () => {
  it('a TAG opens the Position Guide chart for its seat', () => {
    expect(decide('tag', spot('UTG', 'K9s')).type).toBe('FOLD');
    expect(decide('tag', spot('BTN', 'K9s')).type).toBe('RAISE');
  });

  it('opens to 3 BB early and 2.5 BB late, plus 1 BB for each limper', () => {
    expect(decide('tag', spot('UTG', 'AA'))).toEqual({ type: 'RAISE', amount: 3 * BB });
    expect(decide('tag', spot('BTN', 'AA'))).toEqual({ type: 'RAISE', amount: 2.5 * BB });
    expect(decide('tag', spot('BTN', 'AA', [['UTG', 'call']]))).toEqual({ type: 'RAISE', amount: 3.5 * BB });
  });

  it('a Nit limps most of its hands and raises only premiums', () => {
    expect(decide('nit', spot('UTG', 'AQo')).type).toBe('CALL');
    expect(decide('nit', spot('UTG', 'AA')).type).toBe('RAISE');
    expect(decide('nit', spot('UTG', 'K9s')).type).toBe('FOLD');
  });

  it('a Calling Station limps wide but rarely raises', () => {
    expect(decide('calling_station', spot('UTG', 'K9o')).type).toBe('CALL');
    expect(decide('calling_station', spot('UTG', 'Q8o')).type).toBe('FOLD');
    expect(shareOfHands('calling_station', k => spot('UTG', k), raises)).toBeLessThan(0.05);
  });

  it('a Maniac raises most of what it plays', () => {
    const played = shareOfHands('maniac', k => spot('UTG', k), continues);
    const raised = shareOfHands('maniac', k => spot('UTG', k), raises);
    expect(raised).toBeGreaterThan(0.35);
    expect(raised / played).toBeGreaterThan(0.6);
  });

  it('opens wider from later seats', () => {
    for (const p of ['tag', 'lag', 'maniac'] as BotPersonalityId[]) {
      const utg = shareOfHands(p, k => spot('UTG', k), raises);
      const btn = shareOfHands(p, k => spot('BTN', k), raises);
      expect(btn, p).toBeGreaterThan(utg * 1.8);
    }
  });
});

describe('short stacks', () => {
  it('at 10 big blinds, first in, a bot shoves or folds', () => {
    for (const p of ['nit', 'tag', 'lag', 'maniac'] as BotPersonalityId[]) {
      let shoves = 0;
      for (const key of HANDS_BY_STRENGTH) {
        const a = decide(p, spot('CO', key, [], { chips: 200 }));
        if (a.type === 'RAISE') {
          expect(a.amount, `${p} ${key}`).toBe(200);
          shoves++;
        } else {
          expect(a.type, `${p} ${key}`).toBe('FOLD');
        }
      }
      expect(shoves, p).toBeGreaterThan(0);
    }
  });
});

describe('facing raises', () => {
  it('continues and re-raises less at each level, even as a Maniac', () => {
    for (const p of ['tag', 'lag', 'maniac'] as BotPersonalityId[]) {
      const vsOpen = (k: string) => spot('CO', k, [['UTG', 3]], { chips: 2000 });
      const vs3bet = (k: string) => spot('UTG', k, [['UTG', 3], ['CO', 9]], { chips: 2000 });
      const vs4bet = (k: string) => spot('CO', k, [['UTG', 3], ['CO', 9], ['UTG', 21]], { chips: 2000 });
      const shares = [vsOpen, vs3bet, vs4bet].map(make => ({
        cont: shareOfHands(p, make, continues),
        raise: shareOfHands(p, make, raises),
      }));
      expect(shares[1].cont, p).toBeLessThan(shares[0].cont);
      expect(shares[2].cont, p).toBeLessThan(shares[1].cont);
      expect(shares[1].raise, p).toBeLessThan(shares[0].raise);
      expect(shares[2].raise, p).toBeLessThan(shares[1].raise);
    }
  });

  it('defends the big blind wider against a button min-raise than an early-position raise', () => {
    const vsBtn = shareOfHands('tag', k => spot('BB', k, [['BTN', 2]]), continues);
    const vsUtg = shareOfHands('tag', k => spot('BB', k, [['UTG', 3]]), continues);
    expect(vsBtn).toBeGreaterThan(vsUtg);
  });
});

describe('calling all-ins (50 BB deep, in the big blind)', () => {
  const PERSONALITIES: BotPersonalityId[] = ['nit', 'tag', 'lag', 'calling_station', 'maniac'];
  const rates = new Map<BotPersonalityId, { one: number; two: number; minRaise: number }>();
  const rate = (p: BotPersonalityId) => {
    if (!rates.has(p)) {
      rates.set(p, {
        one: shareOfHands(p, k => spot('BB', k, [['BTN', 'shove']]), continues),
        two: shareOfHands(p, k => spot('BB', k, [['CO', 'shove'], ['BTN', 'shove']]), continues),
        minRaise: shareOfHands(p, k => spot('BB', k, [['BTN', 2]]), continues),
      });
    }
    return rates.get(p)!;
  };

  it.each(PERSONALITIES)('%s calls two all-ins less often than one, and a min-raise far more often', p => {
    const r = rate(p);
    expect(r.two).toBeLessThan(r.one);
    expect(r.minRaise).toBeGreaterThan(r.one * 2);
    // A 50 BB shove is never called by more than a quarter of hands
    expect(r.one).toBeLessThan(0.25);
  });

  it('looser personalities call shoves more often', () => {
    expect(rate('nit').one).toBeLessThan(rate('tag').one);
    expect(rate('tag').one).toBeLessThan(rate('lag').one);
    expect(rate('lag').one).toBeLessThan(rate('calling_station').one);
    expect(rate('lag').one).toBeLessThan(rate('maniac').one);
  });

  it('nobody calls a shove with 7-2 offsuit; everybody calls with aces', () => {
    for (const p of PERSONALITIES) {
      expect(decide(p, spot('BB', '72o', [['BTN', 'shove']])).type, p).toBe('FOLD');
      expect(decide(p, spot('BB', 'AA', [['BTN', 'shove']])).type, p).not.toBe('FOLD');
    }
  });
});

describe('legal moves', () => {
  it('bots only make legal moves, whatever the stack sizes', () => {
    const all: BotPersonalityId[] = ['nit', 'calling_station', 'tag', 'lag', 'maniac'];
    for (let h = 0; h < 300; h++) {
      const n = 2 + (h % 8);
      const players = Array.from({ length: n }, (_, i) => ({
        id: `${all[(h + i) % 5]}#${i}`, name: `b${i}`,
        chips: BB * (1 + Math.floor(Math.random() * 150)),
        isBot: true, seatIndex: i, isConnected: true,
      }));
      const engine = new GameEngine(players, OPTS, { createDeck: () => new Deck(Math.random) });
      engine.startHand();
      for (let guard = 0; guard < 300 && engine.getCurrentPlayerId(); guard++) {
        const id = engine.getCurrentPlayerId()!;
        const action = bot.decide(engine.getStateForPlayer(id), id, id.split('#')[0] as BotPersonalityId);
        expect(() => engine.handleAction(id, action), `${id} ${JSON.stringify(action)}`).not.toThrow();
      }
    }
  });
});
