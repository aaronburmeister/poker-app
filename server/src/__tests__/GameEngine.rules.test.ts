import { describe, it, expect } from 'vitest';
import type { Card, RoomOptions } from '@poker/shared';
import { GameEngine } from '../GameEngine';
import { Deck } from '../Deck';

// Regression tests for betting-rule and showdown fixes. Decks are stacked so hands are exact.

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

const c = (s: string): Card => {
  const suit = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }[s[1]] as Card['suit'];
  return { rank: s[0] as Card['rank'], suit };
};

/**
 * Engine with players p1..pN holding `chips`. On the first hand the button moves to
 * p2 (index 1), so cards are dealt starting with p3 (index 2) — `holes` is given in
 * player order and rearranged into deal order here.
 */
function makeEngine(chips: number[], holes?: string[][], board?: string[], opts: Partial<RoomOptions> = {}, pauseRunout = false) {
  const n = chips.length;
  const players = chips.map((ch, i) => ({
    id: `p${i + 1}`, name: `P${i + 1}`, chips: ch, isBot: false, seatIndex: i, isConnected: true,
  }));
  let createDeck: (() => Deck) | undefined;
  if (holes && board) {
    const order = Array.from({ length: n }, (_, i) => (2 + i) % n);
    const top = [
      ...order.map(i => c(holes[i][0])),
      ...order.map(i => c(holes[i][1])),
      ...board.map(c),
    ];
    createDeck = () => Deck.withTopCards(top);
  }
  return new GameEngine(players, { ...OPTS, ...opts }, { createDeck, pauseRunout });
}

const view = (e: GameEngine, id = 'spectator', revealAllHands = false) =>
  e.getStateForPlayer(id, { revealAllHands });
const current = (e: GameEngine) => { const s = view(e); return s.players[s.currentPlayerIndex].id; };
const player = (e: GameEngine, id: string) => view(e).players.find(p => p.id === id)!;
/** Stacks plus the pot — at showdown the pot has already been paid out into stacks */
const totalChips = (e: GameEngine) => {
  const s = view(e);
  const stacks = s.players.reduce((sum, p) => sum + p.chips, 0);
  return s.phase === 'showdown' ? stacks : stacks + s.pots.reduce((sum, p) => sum + p.amount, 0);
};
function checkDown(e: GameEngine) {
  while (view(e).phase !== 'showdown') e.handleAction(current(e), { type: 'CHECK' });
}

describe('blinds that leave nobody able to bet', () => {
  it('heads-up: button all-in from the small blind runs the board out instead of freezing', () => {
    const e = makeEngine([1000, 5]); // p2 = button/SB with 5 chips
    e.startHand();
    const s = view(e);
    expect(s.phase).toBe('showdown');
    expect(s.communityCards).toHaveLength(5);
    expect(totalChips(e)).toBe(1005);
    // BB's 15 chips nobody could match are returned, not "won"
    expect(s.handLog.some(l => l.playerName === 'P1' && l.actionText === 'gets uncalled bet back' && l.amount === 15)).toBe(true);
  });

  it('heads-up: both players all-in from the blinds goes straight to showdown', () => {
    const e = makeEngine([15, 5]);
    e.startHand();
    expect(view(e).phase).toBe('showdown');
    expect(totalChips(e)).toBe(20);
  });

  it('3-handed: both blinds all-in, UTG still has to decide', () => {
    const e = makeEngine([15, 1000, 5]); // p2 button (acts first 3-handed), p3 SB, p1 BB
    e.startHand();
    expect(view(e).phase).toBe('preflop');
    expect(current(e)).toBe('p2');
    e.handleAction('p2', { type: 'CALL' });
    expect(view(e).phase).toBe('showdown');
    expect(totalChips(e)).toBe(1020);
  });

  it('heads-up: big blind all-in for less than the small blind needs no action', () => {
    const e = makeEngine([5, 1000]); // p1 BB with 5 chips, p2 button/SB
    e.startHand();
    expect(view(e).phase).toBe('showdown');
    expect(totalChips(e)).toBe(1005);
  });
});

describe('incomplete all-in raises', () => {
  // 4-handed: p2 button, p3 SB (130 chips), p4 BB, p1 UTG
  function setup() {
    const e = makeEngine([1000, 1000, 130, 1000]);
    e.startHand();
    e.handleAction('p1', { type: 'RAISE', amount: 100 }); // raise of 80
    e.handleAction('p2', { type: 'FOLD' });
    return e;
  }

  it('a short all-in sent as RAISE does not lower the minimum raise', () => {
    const e = setup();
    e.handleAction('p3', { type: 'RAISE', amount: 130 }); // all-in, only +30
    expect(view(e).minRaise).toBe(210);
  });

  it('a short all-in sent as ALL_IN does not lower the minimum raise', () => {
    const e = setup();
    e.handleAction('p3', { type: 'ALL_IN' });
    expect(view(e).minRaise).toBe(210);
  });

  it('does not reopen the betting for a player who already acted', () => {
    const e = setup();
    e.handleAction('p3', { type: 'ALL_IN' });
    // BB hasn't acted voluntarily yet: full options
    expect(view(e, 'p4').canRaise).toBe(true);
    e.handleAction('p4', { type: 'CALL' });
    // p1 raised to 100 and now faces only +30: call or fold
    expect(current(e)).toBe('p1');
    expect(view(e, 'p1').canRaise).toBe(false);
    expect(() => e.handleAction('p1', { type: 'RAISE', amount: 300 })).toThrow(/not reopened/);
    expect(() => e.handleAction('p1', { type: 'ALL_IN' })).toThrow(/not reopened/);
    e.handleAction('p1', { type: 'CALL' });
    expect(view(e).phase).toBe('flop');
  });

  it('incomplete raises that add up to a full raise do reopen the betting', () => {
    // 5-handed: p2 button (150), p3 SB (200), p4 BB, p5 UTG, p1
    const e = makeEngine([1000, 150, 200, 1000, 1000]);
    e.startHand();
    e.handleAction('p5', { type: 'RAISE', amount: 100 }); // full raise of 80
    e.handleAction('p1', { type: 'CALL' });
    e.handleAction('p2', { type: 'ALL_IN' }); // 150: +50, incomplete
    e.handleAction('p3', { type: 'ALL_IN' }); // 200: +50 more — +100 since p5/p1 acted
    e.handleAction('p4', { type: 'CALL' });
    expect(current(e)).toBe('p5');
    expect(view(e, 'p5').canRaise).toBe(true);
    expect(() => e.handleAction('p5', { type: 'RAISE', amount: 400 })).not.toThrow();
  });
});

describe('raise validation', () => {
  it('rejects NaN and fractional amounts without touching chips', () => {
    const e = makeEngine([1000, 1000, 1000]);
    e.startHand();
    const id = current(e);
    expect(() => e.handleAction(id, { type: 'RAISE', amount: NaN })).toThrow(/whole number/);
    expect(() => e.handleAction(id, { type: 'RAISE', amount: 40.5 })).toThrow(/whole number/);
    expect(player(e, id).chips).toBe(1000);
    expect(current(e)).toBe(id);
  });

  it('the minimum bet after the flop is one big blind, and state says so', () => {
    const e = makeEngine([1000, 1000]);
    e.startHand();
    e.handleAction(current(e), { type: 'CALL' });
    e.handleAction(current(e), { type: 'CHECK' });
    expect(view(e).phase).toBe('flop');
    expect(view(e).minRaise).toBe(20);
    e.handleAction(current(e), { type: 'RAISE', amount: 20 });
    expect(view(e).currentBet).toBe(20);
    expect(view(e).lastAction?.actionText).toBe('bets');
  });

  it('the minimum preflop raise is to two big blinds', () => {
    const e = makeEngine([1000, 1000, 1000]);
    e.startHand();
    expect(view(e).minRaise).toBe(40);
  });
});

describe('uncalled bets', () => {
  it('are returned when everyone folds, and not counted as winnings', () => {
    const e = makeEngine([1000, 1000, 1000]); // p2 button acts first, p3 SB, p1 BB
    e.startHand();
    e.handleAction('p2', { type: 'RAISE', amount: 100 });
    e.handleAction('p3', { type: 'FOLD' });
    e.handleAction('p1', { type: 'FOLD' });
    const s = view(e);
    expect(s.winners).toEqual([{ playerId: 'p2', playerName: 'P2', amount: 50 }]);
    expect(player(e, 'p2').chips).toBe(1030);
    expect(s.handLog.some(l => l.actionText === 'gets uncalled bet back' && l.amount === 80)).toBe(true);
  });
});

describe('split pots', () => {
  it('give the odd chip to the first winner left of the button', () => {
    // Royal flush on board: everyone splits. SB 5 / BB 10 makes an odd 25 pot.
    const e = makeEngine(
      [1000, 1000, 1000],
      [['2c', '3d'], ['4c', '5d'], ['6c', '7d']],
      ['As', 'Ks', 'Qs', 'Js', 'Ts'],
      { smallBlind: 5, bigBlind: 10, blindLevels: [{ small: 5, big: 10 }] },
    );
    e.startHand(); // p2 button, p3 SB, p1 BB
    e.handleAction('p2', { type: 'CALL' });
    e.handleAction('p3', { type: 'FOLD' });
    e.handleAction('p1', { type: 'CHECK' });
    checkDown(e);
    // p1 is first left of the button among the winners (p3 folded)
    expect(player(e, 'p1').chips).toBe(1003);
    expect(player(e, 'p2').chips).toBe(1002);
  });
});

describe('which hands are revealed when the hand ends', () => {
  const holes = [['Ah', 'Ad'], ['Kh', 'Kd'], ['Qh', 'Qd']];
  const board = ['2c', '7s', '9d', 'Jc', '3h'];

  function foldedOut() {
    const e = makeEngine([1000, 1000, 1000], holes, board);
    e.startHand(); // p2 button acts first
    e.handleAction('p2', { type: 'FOLD' });
    e.handleAction('p3', { type: 'FOLD' }); // p1 (BB) wins uncontested
    return e;
  }

  function contested() {
    const e = makeEngine([1000, 1000, 1000], holes, board);
    e.startHand();
    e.handleAction('p2', { type: 'FOLD' });
    e.handleAction('p3', { type: 'CALL' });
    e.handleAction('p1', { type: 'CHECK' });
    checkDown(e);
    return e;
  }

  const visible = (e: GameEngine, viewer: string, revealAll: boolean) =>
    view(e, viewer, revealAll).players.filter(p => p.cards.every(c => c !== null)).map(p => p.id).sort();

  it('standard: an uncontested winner and folded hands stay hidden', () => {
    const e = foldedOut();
    expect(visible(e, 'p2', false)).toEqual(['p2']); // only your own cards
    expect(view(e, 'p2').showdownHands).toEqual({});
  });

  it('standard: a contested showdown reveals the live hands only', () => {
    const e = contested();
    expect(visible(e, 'p3', false)).toEqual(['p1', 'p3']);
    expect(visible(e, 'spectator', false)).toEqual(['p1', 'p3']);
    expect(Object.keys(view(e, 'p3').showdownHands!).sort()).toEqual(['p1', 'p3']);
  });

  it('reveal-all: every hand is shown, folded ones flagged', () => {
    const e = contested();
    expect(visible(e, 'p3', true)).toEqual(['p1', 'p2', 'p3']);
    const hands = view(e, 'p3', true).showdownHands!;
    expect(hands.p2).toMatchObject({ playerName: 'P2', folded: true, handDescription: 'Pair of Kings' });
    expect(hands.p1.folded).toBe(false);
  });

  it('reveal-all: hands folded before the flop have no description', () => {
    const e = foldedOut();
    const hands = view(e, 'p2', true).showdownHands!;
    expect(Object.keys(hands).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(hands.p3.handDescription).toBeUndefined();
  });

  it('cards stay hidden during the hand even with reveal-all', () => {
    const e = makeEngine([1000, 1000, 1000], holes, board);
    e.startHand();
    e.handleAction('p2', { type: 'FOLD' });
    expect(visible(e, 'p3', true)).toEqual(['p3']);
  });
});

describe('positions', () => {
  it('names every seat relative to the button', () => {
    const e = makeEngine([1000, 1000, 1000, 1000, 1000, 1000]); // button = p2 on the first hand
    e.startHand();
    const positions = Object.fromEntries(view(e).players.map(p => [p.id, p.position]));
    expect(positions).toEqual({ p2: 'BTN', p3: 'SB', p4: 'BB', p5: 'UTG', p6: 'HJ', p1: 'CO' });
  });

  it('heads-up: the button (who is also the small blind) is BTN', () => {
    const e = makeEngine([1000, 1000]);
    e.startHand();
    const s = view(e);
    const btn = s.players.find(p => p.position === 'BTN')!;
    expect(btn.isDealer && btn.isSmallBlind).toBe(true);
    expect(s.players.find(p => p.position === 'BB')!.isBigBlind).toBe(true);
  });

  it('players with no chips are not given a position', () => {
    const e = makeEngine([1000, 1000, 0, 1000]);
    e.startHand();
    // Button moves to p2; p3 is skipped, so p4 posts the small blind
    expect(view(e).players.map(p => p.position)).toEqual(['BB', 'BTN', undefined, 'SB']);
  });
});

describe('paced all-in runout', () => {
  const HOLES = [['As', 'Ad'], ['Ks', 'Kd'], ['7c', '2h']];
  const BOARD = ['3c', '8d', 'Jh', '4s', '9c'];
  const visible = (e: GameEngine, id: string, viewer: string, revealAll = false) =>
    view(e, viewer, revealAll).players.find(p => p.id === id)!.cards.every(x => x !== null);

  /** p2 (button) shoves 300, p3 folds, p1 calls with chips behind */
  function shoved(pause: boolean) {
    const e = makeEngine([1000, 300, 1000], HOLES, BOARD, {}, pause);
    e.startHand();
    e.handleAction('p2', { type: 'ALL_IN' });
    e.handleAction('p3', { type: 'FOLD' });
    e.handleAction('p1', { type: 'CALL' });
    return e;
  }

  it('turns live hands face up, and keeps folded ones hidden until the end', () => {
    const e = shoved(true);
    expect(visible(e, 'p1', 'p3')).toBe(true);
    expect(visible(e, 'p2', 'p3')).toBe(true);
    expect(visible(e, 'p3', 'p1', true)).toBe(false);
    while (e.isRunningOut()) e.continueRunout();
    expect(visible(e, 'p3', 'p1', true)).toBe(true);
    expect(visible(e, 'p3', 'p1', false)).toBe(false);
  });

  it('lets nobody act, even a player with chips left', () => {
    const e = shoved(true);
    for (let street = 0; street < 3; street++) {
      expect(e.getCurrentPlayerId()).toBeNull();
      for (const id of ['p1', 'p2', 'p3']) {
        expect(view(e, id).isMyTurn).toBe(false);
        expect(() => e.handleAction(id, { type: 'CHECK' })).toThrow();
      }
      e.continueRunout();
    }
  });

  it('ends exactly like an instant runout: result, chips and log', () => {
    const paced = shoved(true), instant = shoved(false);
    expect(instant.isRunningOut()).toBe(false);
    let steps = 0;
    while (paced.isRunningOut()) { paced.continueRunout(); steps++; }
    expect(steps).toBe(4);
    expect(view(paced)).toEqual(view(instant));
    expect(paced.getHandLog()).toEqual(instant.getHandLog());
    expect(totalChips(paced)).toBe(2300);
  });

  it('picks up from the street the all-in happened on', () => {
    const e = makeEngine([1000, 1000], [['As', 'Ad'], ['Ks', 'Kd']], BOARD, {}, true);
    e.startHand();
    e.handleAction(current(e), { type: 'CALL' });
    e.handleAction(current(e), { type: 'CHECK' });
    e.handleAction(current(e), { type: 'ALL_IN' });
    expect(e.isRunningOut()).toBe(false); // the other player still decides
    expect(visible(e, 'p1', 'spectator')).toBe(false);
    e.handleAction(current(e), { type: 'CALL' });
    expect(e.isRunningOut()).toBe(true);
    expect(view(e).communityCards).toHaveLength(3);
    e.continueRunout();
    expect(view(e).communityCards).toHaveLength(4);
    expect(view(e).handLog.filter(l => l.isStreetMarker).map(l => l.street)).toEqual(['turn']);
  });

  it('skips the runout when the all-in comes on the river', () => {
    const e = makeEngine([1000, 1000], [['As', 'Ad'], ['Ks', 'Kd']], BOARD, {}, true);
    e.startHand();
    e.handleAction(current(e), { type: 'CALL' });
    e.handleAction(current(e), { type: 'CHECK' });
    for (let i = 0; i < 4; i++) e.handleAction(current(e), { type: 'CHECK' });
    e.handleAction(current(e), { type: 'ALL_IN' });
    e.handleAction(current(e), { type: 'CALL' });
    expect(view(e).phase).toBe('showdown');
  });

  it('runs out when the blinds alone put someone all-in', () => {
    const e = makeEngine([1000, 5], undefined, undefined, {}, true);
    e.startHand();
    expect(e.isRunningOut()).toBe(true);
    while (e.isRunningOut()) e.continueRunout();
    expect(view(e).communityCards).toHaveLength(5);
    expect(totalChips(e)).toBe(1005);
  });
});
