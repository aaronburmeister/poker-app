import { afterEach, describe, it, expect, vi } from 'vitest';
import type { Card, GameState, PlayerAction, RoomOptions, Suit } from '@poker/shared';
import { GameEngine } from '../../../../server/src/GameEngine';
import { Deck } from '../../../../server/src/Deck';
import { analyzeSpot } from '../advisor';
import { readPreflopAction, strengthLevel } from '../preflopAction';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (t: string): Card[] => t.split(' ').map(c => ({ rank: c[0] as Card['rank'], suit: SUITS[c[1]] }));

type Act = 'call' | 'fold' | 'check' | 'shove' | number;
const toAction = (a: Act): PlayerAction =>
  a === 'call' ? { type: 'CALL' } : a === 'fold' ? { type: 'FOLD' } : a === 'check' ? { type: 'CHECK' }
  : a === 'shove' ? { type: 'ALL_IN' } : { type: 'RAISE', amount: a };

function analyze(engine: GameEngine, iterations?: number) {
  const id = engine.getCurrentPlayerId()!;
  const state: GameState = engine.getStateForPlayer(id);
  const me = state.players.find(p => p.id === id)!;
  return analyzeSpot(state, me, me.cards as Card[], iterations);
}

/**
 * Play the script in turn order at a table of `n` (blinds 10/20), then give the next
 * player to act the hero's cards and return the advice they'd see. Six-handed, the order
 * is UTG, HJ, CO, BTN, SB, BB.
 */
function spot(hero: string, script: Act[], opts: { n?: number; chips?: number } = {}) {
  const n = opts.n ?? 6;
  const engine = new GameEngine(
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, chips: opts.chips ?? 1000, isBot: false, seatIndex: i, isConnected: true })),
    OPTS,
  );
  engine.startHand();
  for (const a of script) engine.handleAction(engine.getCurrentPlayerId()!, toAction(a));
  const id = engine.getCurrentPlayerId()!;
  const state = engine.getStateForPlayer(id);
  return analyzeSpot(state, state.players.find(p => p.id === id)!, cards(hero));
}

/** The CO opens to 50, the button 3-bets to 150, and it's back on the CO */
const THREE_BET: Act[] = ['fold', 'fold', 50, 150, 'fold', 'fold'];

afterEach(() => { vi.restoreAllMocks(); });

describe('counting raises', () => {
  it('a standard 3-bet is a 3-bet, not an open raise', () => {
    const a = spot('Qs Jd', THREE_BET);
    expect(a.betLevel).toBe(2);
    expect(a.facing).toBe('a 3-bet');
  });

  it('counts 4-bets whatever their size', () => {
    const a = spot('Qs Jd', ['fold', 'fold', 50, 100, 'fold', 'fold', 160]);
    expect(a.facing).toBe('a 4-bet');
  });

  it('a large open over limpers is still one raise', () => {
    const a = spot('Qs Jd', ['call', 'call', 120]);
    expect(a.betLevel).toBe(1);
    expect(a.facing).toBe('a raise');
  });

  it('an all-in short of a full raise does not count as another', () => {
    const log = (actionText: string, amount: number, playerId: string) =>
      ({ street: 'preflop' as const, playerId, playerName: playerId, actionText, amount });
    expect(readPreflopAction([log('raises to', 60, 'a'), log('goes all-in for', 80, 'b')], 20, 'me').raises).toBe(1);
    expect(readPreflopAction([log('raises to', 60, 'a'), log('goes all-in for', 60, 'b')], 20, 'me').raises).toBe(1);
    expect(readPreflopAction([log('raises to', 60, 'a'), log('goes all-in for', 100, 'b')], 20, 'me').raises).toBe(2);
  });

  it('a very big single raise is treated as a stronger range', () => {
    expect(strengthLevel(1, 60, 20)).toBe(1);
    expect(strengthLevel(1, 1000, 20)).toBe(3);
    const a = spot('Js Ts', ['fold', 'fold', 'shove']);
    expect(a.facing).toBe('a very big raise');
    expect(a.recommendation.action).toBe('FOLD');
  });
});

describe('facing a 3-bet', () => {
  it.each([
    ['As Ad', 'RAISE'], ['Qs Qd', 'RAISE'], ['As Kd', 'RAISE'],
    ['Js Jd', 'CALL'], ['Ts Td', 'CALL'], ['As Qs', 'CALL'],
    ['Js Ts', 'FOLD'], ['8s 8d', 'FOLD'], ['Ks Jd', 'FOLD'], ['7s 2d', 'FOLD'],
  ])('%s: %s', (hand, action) => {
    expect(spot(hand, THREE_BET).recommendation.action).toBe(action);
  });

  it('names the hand you hold in the reason', () => {
    expect(spot('As Qs', THREE_BET).recommendation.reason).toContain('AQs');
    expect(spot('Ts Td', THREE_BET).recommendation.reason).toContain('TT');
  });

  it('suggests a 4-bet of 2.2–2.5× the 3-bet', () => {
    expect(spot('As Ad', THREE_BET).recommendation.raiseSuggestion).toMatchObject({ min: 330, max: 375 });
  });

  it('folds more when a raise and re-raise come before you', () => {
    const before: Act[] = ['fold', 'fold', 50, 150]; // small blind to act, nothing invested by choice
    expect(spot('Ts Td', before).recommendation.action).toBe('FOLD');
    expect(spot('Js Jd', before).recommendation.action).toBe('CALL');
    expect(spot('As Ad', before).recommendation.action).toBe('RAISE');
  });

  it('defends wider heads-up', () => {
    expect(spot('Ks Jd', [50, 150], { n: 2 }).recommendation.action).toBe('CALL');
  });

  it('calls a short stack’s wide shove with strong hands', () => {
    const shove: Act[] = ['fold', 'fold', 'fold', 'shove', 'fold'];
    expect(spot('As Jd', shove, { chips: 240 }).recommendation.action).toBe('CALL');
    expect(spot('9s 4d', shove, { chips: 240 }).recommendation.action).toBe('FOLD');
  });
});

describe('limpers', () => {
  it('raises strong hands to isolate, sized up for each limper', () => {
    const one = spot('As Js', ['fold', 'call']).recommendation;
    expect(one.action).toBe('RAISE');
    expect(one.reason).toContain('isolate');
    expect(one.raiseSuggestion).toMatchObject({ min: 70, max: 80 });
    expect(spot('As Js', ['call', 'call']).recommendation.raiseSuggestion).toMatchObject({ min: 90, max: 100 });
  });

  it('raises them from the big blind too', () => {
    const r = spot('As Js', ['call', 'fold', 'fold', 'fold', 'fold']).recommendation;
    expect(r.action).toBe('RAISE');
  });

  it('does not raise a middling hand just because someone limped', () => {
    expect(spot('9s 8s', ['fold', 'call']).recommendation.action).not.toBe('RAISE');
  });
});

describe('suggested sizes are always legal', () => {
  function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('a small pot’s half-pot bet is lifted to the minimum', () => {
    const engine = new GameEngine(
      ['a', 'b'].map((id, i) => ({ id, name: id, chips: 1000, isBot: false, seatIndex: i, isConnected: true })),
      { ...OPTS, smallBlind: 10 },
      { createDeck: () => Deck.withTopCards(cards('As Ks Ad Kd Ac 7h 2d 9s 4c')) },
    );
    engine.startHand();
    engine.handleAction(engine.getCurrentPlayerId()!, { type: 'CALL' });
    engine.handleAction(engine.getCurrentPlayerId()!, { type: 'CHECK' });
    for (let i = 0; i < 2; i++) {
      const s = analyze(engine).recommendation.raiseSuggestion;
      if (s) expect(s.min).toBeGreaterThanOrEqual(20);
      engine.handleAction(engine.getCurrentPlayerId()!, { type: 'CHECK' });
    }
  });

  it('the engine accepts both ends of every suggestion over random hands', () => {
    const rand = mulberry32(Number(process.env.SEED ?? 5));
    vi.spyOn(Math, 'random').mockImplementation(rand); // the deck shuffles with this
    let raises = 0;
    for (let h = 0; h < 400; h++) {
      const n = 2 + Math.floor(rand() * 5);
      const engine = new GameEngine(
        Array.from({ length: n }, (_, i) => ({
          id: `p${i}`, name: `P${i}`, chips: 15 + Math.floor(rand() ** 2 * 1500), isBot: false, seatIndex: i, isConnected: true,
        })),
        OPTS,
      );
      engine.startHand();
      for (let guard = 0; guard < 200 && engine.getCurrentPlayerId(); guard++) {
        const id = engine.getCurrentPlayerId()!;
        const state = engine.getStateForPlayer(id);
        const me = state.players.find(p => p.id === id)!;
        const { recommendation: r } = analyze(engine, 100); // sizes don't need accurate equity
        const owed = state.currentBet - me.bet;
        if (r.action === 'CHECK') expect(owed).toBe(0);
        if (r.raiseSuggestion) {
          const { min, max } = r.raiseSuggestion;
          raises++;
          expect(state.canRaise).toBe(true);
          expect(min).toBeLessThanOrEqual(max);
          expect(max).toBeLessThanOrEqual(me.bet + me.chips);
          if (min < me.bet + me.chips) expect(min).toBeGreaterThanOrEqual(state.minRaise);
          engine.handleAction(id, { type: 'RAISE', amount: rand() < 0.5 ? min : max });
        } else if (rand() < 0.35 && r.action === 'FOLD') {
          engine.handleAction(id, { type: 'CALL' }); // stray from the advice, to reach more spots
        } else {
          expect(r.action).not.toMatch(/RAISE|BET/);
          engine.handleAction(id, { type: r.action as 'FOLD' | 'CALL' | 'CHECK' });
        }
      }
    }
    expect(raises).toBeGreaterThan(200);
  });
});
