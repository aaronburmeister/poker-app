import { describe, it, expect } from 'vitest';
import type { Card, PlayerAction, PlayerState, RoomOptions, Suit } from '@poker/shared';
import { GameEngine } from '../../../../server/src/GameEngine';
import { analyzeSpot } from '../advisor';
import { boardTexture, drawNames, impliedOdds, postflopPosition, secondBestRisk, sprBand, stackToPot } from '../spotContext';

const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (t: string): Card[] => t.split(' ').map(c => ({ rank: c[0] as Card['rank'], suit: SUITS[c[1]] }));
const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 2000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

type Act = 'call' | 'check' | 'shove' | number;
const toAction = (a: Act): PlayerAction =>
  a === 'call' ? { type: 'CALL' } : a === 'check' ? { type: 'CHECK' } : a === 'shove' ? { type: 'ALL_IN' }
  : { type: 'RAISE', amount: a };

/** Heads-up, blinds 10/20: play the script, then analyse the next player's spot */
function spot(hero: string, board: string, script: Act[], chips = 2000) {
  const engine = new GameEngine(
    [0, 1].map(i => ({ id: `p${i}`, name: `P${i}`, chips, isBot: false, seatIndex: i, isConnected: true })), OPTS,
  );
  engine.startHand();
  for (const a of script) engine.handleAction(engine.getCurrentPlayerId()!, toAction(a));
  const id = engine.getCurrentPlayerId()!;
  const state = engine.getStateForPlayer(id);
  if (board) state.communityCards = cards(board).slice(0, state.communityCards.length);
  return analyzeSpot(state, state.players.find(p => p.id === id)!, cards(hero));
}
const concepts = (a: ReturnType<typeof spot>) => a.recommendation.why!.map(w => w.concept);
const why = (a: ReturnType<typeof spot>, id: string) => a.recommendation.why!.find(w => w.concept === id)?.text;

const FLOP: Act[] = [50, 'call'];                    // pot 100
const TURN: Act[] = [50, 'call', 'check', 'check'];

describe('board texture', () => {
  it.each([
    ['Kh 7s 2c', 'dry'], ['Kh 7h 2c', 'medium'], ['Jd Ts 4c', 'medium'], ['9h 8h 3c', 'wet'],
    ['Kh 9h 4h', 'wet'], ['9h 8d 7c', 'wet'], ['Ah 2d 3c', 'wet'], ['Kh Kd 4c', 'dry'],
  ])('%s is %s', (board, kind) => {
    expect(boardTexture(cards(board))!.kind).toBe(kind);
  });

  it('ignores draws that missed by the river', () => {
    expect(boardTexture(cards('Kh 9h 2c 3d 7s'))!.kind).toBe('dry');
    expect(boardTexture(cards('Kh 9h 2h 3d 7s'))!.kind).toBe('wet');
  });

  it('describes what it sees', () => {
    expect(boardTexture(cards('9h 8h 8c'))!.features).toBe('two hearts, cards close together, paired');
  });
});

describe('stack-to-pot ratio', () => {
  const p = (chips: number, bet = 0) => ({ chips, bet }) as PlayerState;

  it('uses the smaller stack, and does not move while the street is bet', () => {
    expect(stackToPot(p(900), [p(300)], 100)).toBe(3);
    expect(stackToPot(p(900), [p(240, 60)], 160)).toBe(3);
  });

  it('uses the deepest opponent when there are several', () => {
    expect(stackToPot(p(900), [p(100), p(500)], 100)).toBe(5);
  });

  it('is measured from the real game', () => {
    expect(spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 60]).spr).toBeCloseTo(19.5);
    expect(sprBand(19.5)).toBe('high');
  });
});

describe('implied odds', () => {
  it('finds how much more you must win to break even', () => {
    // 25% to win, call 100 for a 300 pot: 100 / 0.25 - 300 = 100 more
    const i = impliedOdds(25, 100, 300, 900, false);
    expect(i.needMore).toBe(100);
    // Check: 25% of the time win 200 + 100, 75% lose 100
    expect(0.25 * (200 + i.needMore) - 0.75 * 100).toBeCloseTo(0);
    expect(i.realistic).toBe(true);
  });

  it('needs enough chips behind', () => {
    expect(impliedOdds(25, 100, 300, 150, false).realistic).toBe(false);
  });

  it('counts on less when the draw can hit and lose', () => {
    expect(impliedOdds(25, 100, 300, 900, true).realistic).toBe(false);
  });

  it('is zero when the price is already right', () => {
    expect(impliedOdds(40, 100, 300, 900, false).needMore).toBe(0);
  });

  it('knows a low flush draw from a high one', () => {
    expect(secondBestRisk(cards('7h 6h'), cards('Kh 9h 2c'))).toContain('5 higher hearts');
    expect(secondBestRisk(cards('Ah 6h'), cards('Kh 9h 2c'))).toBeNull();
    expect(secondBestRisk(cards('Qh 6h'), cards('Kh 9h 2c'))).toBeNull(); // only the ace is higher
    expect(secondBestRisk(cards('9s 8d'), cards('7h 6h 2h'))).toContain('flush');
  });

  it('only applies while there is betting to come', () => {
    expect(spot('7h 6h', 'Kh 9h 2c 3d', [...TURN, 120]).implied!.needMore).toBeGreaterThan(0);
    expect(spot('7h 6h', 'Kh 9h 2c 3d', [...TURN, 'shove']).implied).toBeNull();
  });
});

describe('how they shape the advice', () => {
  it('folds a low flush draw that needs too much, and says so', () => {
    const a = spot('7h 6h', 'Kh 9h 2c 3d', [...TURN, 120]);
    expect(a.recommendation.action).toBe('FOLD');
    expect(a.recommendation.reason).toContain('5 higher hearts');
  });

  it('calls one pair when deep but raises it when the stacks are short', () => {
    expect(spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 60]).recommendation.action).toBe('CALL');
    expect(spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 60], 300).recommendation.action).toBe('RAISE');
    expect(spot('7d 7h', 'Kh 7s 2c', [...FLOP, 60]).recommendation.action).toBe('RAISE'); // a set raises anyway
  });

  it('bets bigger on a wet board', () => {
    const dry = spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 'check']).recommendation.raiseSuggestion!;
    const wet = spot('Ks Qd', 'Kh Jh Tc', [...FLOP, 'check']).recommendation.raiseSuggestion!;
    expect(dry).toMatchObject({ min: 50, max: 67 });
    expect(wet).toMatchObject({ min: 67, max: 100 });
  });

  it('defends the big blind when it has far more than the price', () => {
    expect(spot('Kd 7c', '', [70]).recommendation.action).toBe('CALL');
    expect(spot('7d 2c', '', [70]).recommendation.action).toBe('FOLD');
  });
});

describe('Why?', () => {
  it('works through the numbers of this hand', () => {
    const a = spot('7h 6h', 'Kh 9h 2c 3d', [...TURN, 120]);
    expect(concepts(a)).toEqual(['position', 'range', 'potOdds', 'implied', 'reverse', 'spr', 'texture']);
    expect(why(a, 'potOdds')).toContain('120 ÷ 340 = 35%');
  });

  it('links to the Position Guide before the flop', () => {
    const a = spot('As Kd', '', []);
    expect(a.recommendation.why![0]).toMatchObject({ concept: 'position', guide: 'HU' });
    expect(concepts(a)).not.toContain('spr');
  });

  it('does not talk about the price of a call when the choice is raise or fold', () => {
    const open = spot('9s 8s', '', []);
    expect(open.recommendation.action).toBe('RAISE');
    expect(concepts(open)).toEqual(['position', 'equity']);
    expect(concepts(spot('7d 2c', '', []))).not.toContain('potOdds');
  });

  it('fits the stack advice to the hand', () => {
    expect(why(spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 'check']), 'spr')).toContain('one pair');
    expect(why(spot('7d 7h', 'Kh 7s 2c', [...FLOP, 'check']), 'spr')).toContain('building the pot');
    expect(why(spot('Ah 5h', 'Kh 9h 2c', [...FLOP, 'check']), 'spr')).toContain('draw');
  });
});

describe('position after the flop', () => {
  /** Six-handed: UTG folds, HJ raises, everyone folds but the BB (and the button, if `btn`) */
  function flop(btn: Act | 'fold') {
    const engine = new GameEngine(
      [0, 1, 2, 3, 4, 5].map(i => ({ id: `p${i}`, name: `P${i}`, chips: 1000, isBot: false, seatIndex: i, isConnected: true })), OPTS,
    );
    engine.startHand();
    const act = (a: Act | 'fold') =>
      engine.handleAction(engine.getCurrentPlayerId()!, a === 'fold' ? { type: 'FOLD' } : toAction(a));
    for (const a of ['fold', 60, 'fold', btn, 'fold', 'call'] as const) act(a);
    const state = engine.getStateForPlayer(engine.getCurrentPlayerId()!);
    const kind = (position: string) => postflopPosition(state, state.players.find(p => p.position === position)!)?.kind;
    return { state, kind };
  }

  it('is in position against the big blind once the button folds', () => {
    const { kind } = flop('fold');
    expect(kind('HJ')).toBe('in');
    expect(kind('BB')).toBe('out');
  });

  it('is in between when the button is still in', () => {
    const { kind } = flop('call');
    expect([kind('BB'), kind('HJ'), kind('BTN')]).toEqual(['out', 'middle', 'in']);
  });

  it('ignores all-in players, who never act again', () => {
    const { state } = flop('call');
    state.players.find(p => p.position === 'BTN')!.status = 'all-in';
    const hj = state.players.find(p => p.position === 'HJ')!;
    expect(postflopPosition(state, hj)?.kind).toBe('in');
    state.players.find(p => p.position === 'BB')!.status = 'all-in';
    expect(postflopPosition(state, hj)).toBeNull();
  });

  it('has the heads-up button acting last', () => {
    expect(spot('Ks Qd', 'Kh 7s 2c', FLOP).postflopPosition!.kind).toBe('out');
    expect(spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 'check']).postflopPosition!.kind).toBe('in');
  });

  it('replaces the opening advice after the flop', () => {
    expect(spot('Ks Qd', '', []).postflopPosition).toBeNull();
    expect(why(spot('Ks Qd', 'Kh 7s 2c', [...FLOP, 'check']), 'position')).toMatch(/^In position/);
  });
});

describe('naming your hand', () => {
  const name = (hero: string, board: string) => spot(hero, board, FLOP).postflopInfo!;

  it('names the draw and your own high card, not the board’s ace', () => {
    const h = name('Ts Qs', '6d Jd Ac');
    expect(h.handName).toBe('Gutshot straight draw, Queen high');
    expect(h.handNote).toBe('The Ace is on the board, so it counts for everyone');
  });

  it('has no note when the high card is yours', () => {
    expect(name('As 4d', 'Kh 9s 7c')).toMatchObject({ handName: 'Ace high', handNote: null });
  });

  it('adds draws to a made hand', () => {
    expect(name('Kh 8h', 'Ks 7h 2h').handName).toMatch(/^Pair of Kings \+ flush draw$/);
  });

  it.each([
    ['9s 8d', '7h 6c 2d', ['open-ended straight draw']],
    ['9s 7d', 'Jh 8c 5d', ['double gutshot straight draw']],
    ['Ah 4h', '2h 3c Kh', ['flush draw', 'gutshot straight draw']],
    ['Ks 2d', '9h 8c 7d', []],
    ['As Kd', '9h 8c 7d 6s', []], // the board's own draw: a five or ten helps everyone
    ['9s 8d', '7h 6c Td', []],    // already a straight
  ])('%s on %s: %j', (hole, board, draws) => {
    expect(drawNames(cards(hole), cards(board))).toEqual(draws);
  });
});
