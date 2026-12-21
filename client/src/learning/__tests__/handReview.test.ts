import { describe, it, expect } from 'vitest';
import type { Card, HandLogEntry, RoomOptions } from '@poker/shared';
import { GameEngine } from '../../../../server/src/GameEngine';
import { Deck } from '../../../../server/src/Deck';
import {
  captureDecision, classifyAction, describeAction, reviewDecisions, type DecisionSnapshot,
} from '../handReview';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

const card = (s: string): Card => ({
  rank: s[0] as Card['rank'],
  suit: ({ s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' } as const)[s[1] as 's' | 'h' | 'd' | 'c'],
});

/**
 * 3-handed with the hero (p2) on the button, first to act preflop.
 * Cards are dealt starting with p3, so stack: p3, p1, p2, p3, p1, p2, then the board.
 */
function threeHanded(heroCards: [string, string]) {
  const top = ['2c', '3d', heroCards[0], '4c', '5d', heroCards[1], '9s', '8h', '7c', '6d', 'Jh'].map(card);
  const engine = new GameEngine(
    ['p1', 'p2', 'p3'].map((id, i) => ({ id, name: id.toUpperCase(), chips: 1000, isBot: false, seatIndex: i, isConnected: true })),
    OPTS,
    { createDeck: () => Deck.withTopCards(top) },
  );
  engine.startHand();
  const snapshots: DecisionSnapshot[] = [];
  /** What the client does on every state broadcast */
  const observe = () => {
    const snap = captureDecision(engine.getStateForPlayer('p2'));
    if (snap) snapshots.push(snap);
  };
  return { engine, snapshots, observe };
}

describe('post-hand review against the real engine', () => {
  it('records advice at your turn and matches it with what you did', () => {
    const { engine, snapshots, observe } = threeHanded(['As', 'Ks']);
    observe(); // hero to act on the button, folded to
    engine.handleAction('p2', { type: 'RAISE', amount: 60 });
    observe(); // not our turn — no snapshot
    engine.handleAction('p3', { type: 'FOLD' });
    engine.handleAction('p1', { type: 'FOLD' });

    expect(snapshots).toHaveLength(1);
    const final = engine.getStateForPlayer('p2');
    const [d] = reviewDecisions(snapshots, final.handLog, 'p2');
    expect(d.street).toBe('preflop');
    expect(d.advice.action).toBe('RAISE'); // AKs is in the button opening range
    expect(d.actual).toEqual({ kind: 'RAISE', text: 'Raised to 60', amount: 60 });
    expect(d.verdict).toBe('matched');
    expect(d.sizingNote).toBe('Within the suggested 50–60.');
  });

  it('flags a decision that differs from the advice', () => {
    const { engine, snapshots, observe } = threeHanded(['7s', '2h']);
    observe();
    engine.handleAction('p2', { type: 'RAISE', amount: 60 }); // 72o is a fold even on the button
    engine.handleAction('p3', { type: 'FOLD' });
    engine.handleAction('p1', { type: 'FOLD' });

    const [d] = reviewDecisions(snapshots, engine.getStateForPlayer('p2').handLog, 'p2');
    expect(d.advice.action).toBe('FOLD');
    expect(d.verdict).toBe('differed');
    expect(d.sizingNote).toBeUndefined();
  });

  it('reviews every street you acted on, in order', () => {
    const { engine, snapshots, observe } = threeHanded(['As', 'Ks']);
    observe();
    engine.handleAction('p2', { type: 'CALL' });
    engine.handleAction('p3', { type: 'FOLD' });
    engine.handleAction('p1', { type: 'CHECK' });
    // Flop: p1 acts first, then the hero
    engine.handleAction('p1', { type: 'CHECK' });
    observe();
    engine.handleAction('p2', { type: 'CHECK' });
    // Turn
    engine.handleAction('p1', { type: 'RAISE', amount: 40 });
    observe();
    engine.handleAction('p2', { type: 'FOLD' });

    const review = reviewDecisions(snapshots, engine.getStateForPlayer('p2').handLog, 'p2');
    expect(review.map(d => [d.street, d.actual?.text])).toEqual([
      ['preflop', 'Called 20'],
      ['flop', 'Checked'],
      ['turn', 'Folded'],
    ]);
    expect(review[2].board).toHaveLength(4);
    expect(review[2].callAmount).toBe(40);
    // Calling the open instead of raising AKs differs from the advice
    expect(review[0].verdict).toBe('differed');
  });
});

describe('classifyAction', () => {
  const entry = (actionText: string, amount?: number): HandLogEntry =>
    ({ street: 'flop', playerId: 'me', playerName: 'Me', actionText, amount });

  it('treats an all-in above the current bet as a raise, otherwise a call', () => {
    expect(classifyAction(entry('goes all-in for', 500), 100)).toBe('RAISE');
    expect(classifyAction(entry('goes all-in for', 80), 100)).toBe('CALL');
  });

  it('ignores entries that are not decisions', () => {
    expect(classifyAction(entry('posts big blind', 20), 20)).toBeNull();
    expect(classifyAction(entry('gets uncalled bet back', 40), 0)).toBeNull();
  });

  it('describes actions in plain words', () => {
    expect(describeAction(entry('bets', 1500))).toBe('Bet 1,500');
    expect(describeAction(entry('goes all-in for', 900))).toBe('Went all-in for 900');
  });
});

describe('reviewDecisions', () => {
  const snap: DecisionSnapshot = {
    handNumber: 1, logIndex: 3, street: 'preflop', board: [], pot: 30, callAmount: 20, currentBet: 20,
    advice: { action: 'CALL', reason: 'test' },
  };

  it('only counts your own actions, even if another player shares your name', () => {
    const log: HandLogEntry[] = [
      { street: 'preflop', playerName: 'x', actionText: 'is the Dealer' },
      { street: 'preflop', playerName: 'x', actionText: 'posts small blind', amount: 10 },
      { street: 'preflop', playerName: 'x', actionText: 'posts big blind', amount: 20 },
      { street: 'preflop', playerId: 'bot', playerName: 'Me', actionText: 'folds' },
      { street: 'preflop', playerId: 'me', playerName: 'Me', actionText: 'calls', amount: 20 },
    ];
    const [d] = reviewDecisions([snap], log, 'me');
    expect(d.actual?.text).toBe('Called 20');
    expect(d.verdict).toBe('matched');
  });

  it('notes when a matching bet was sized outside the suggestion', () => {
    const betSnap: DecisionSnapshot = {
      ...snap, street: 'river', callAmount: 0, currentBet: 0, logIndex: 0,
      advice: { action: 'BET', reason: 'value', raiseSuggestion: { min: 260, max: 260, label: 'all-in' } },
    };
    const log: HandLogEntry[] = [{ street: 'river', playerId: 'me', playerName: 'Me', actionText: 'bets', amount: 20 }];
    const [d] = reviewDecisions([betSnap], log, 'me');
    expect(d.verdict).toBe('matched');
    expect(d.sizingNote).toBe('Smaller than the suggested 260.');
  });

  it('marks a decision with no logged action as unknown', () => {
    expect(reviewDecisions([snap], [], 'me')[0].verdict).toBe('unknown');
  });
});
