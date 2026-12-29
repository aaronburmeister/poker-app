import { describe, it, expect } from 'vitest';
import type { Card, GameEvent, PlayerAction, RoomOptions } from '@poker/shared';
import { GameEngine } from '../GameEngine';
import { Deck } from '../Deck';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const cards = (t: string): Card[] => t.split(' ').map(s => ({
  rank: s[0] as Card['rank'],
  suit: ({ s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' } as const)[s[1] as 's' | 'h' | 'd' | 'c'],
}));

/** Players p1..pN. The first button is p2, so cards are dealt from p3 round; `deck` is in deal order. */
function start(chips: number[], deck?: string, pauseRunout = false) {
  const e = new GameEngine(
    chips.map((ch, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, chips: ch, isBot: false, seatIndex: i, isConnected: true })),
    OPTS,
    { createDeck: deck ? () => Deck.withTopCards(cards(deck)) : undefined, pauseRunout },
  );
  e.startHand();
  return e;
}
const events = (e: GameEngine): GameEvent[] => e.getStateForPlayer('nobody').events;
const bodies = (e: GameEngine) => events(e).map(({ seq: _, ...body }) => body);
const types = (e: GameEngine) => events(e).map(x => x.type);

/** Work out chips, bets, pot and board from the events alone */
function replay(startChips: Record<string, number>, list: GameEvent[]) {
  const chips = { ...startChips };
  const bets: Record<string, number> = {};
  const board: Card[] = [];
  let pot = 0;
  const bet = (id: string, n: number) => { chips[id] -= n; bets[id] = (bets[id] ?? 0) + n; };
  for (const e of list) {
    switch (e.type) {
      case 'BLIND_POSTED': bet(e.playerId, e.amount); break;
      case 'PLAYER_ACTED':
        bet(e.playerId, e.amount);
        expect(bets[e.playerId]).toBe(e.bet);
        expect(chips[e.playerId] === 0).toBe(e.allIn);
        break;
      case 'UNCALLED_BET_RETURNED': bet(e.playerId, -e.amount); break;
      case 'BETS_COLLECTED':
        for (const b of e.bets) { expect(bets[b.playerId]).toBe(b.amount); pot += b.amount; bets[b.playerId] = 0; }
        break;
      case 'STREET_DEALT': board.push(...e.cards); break;
      case 'POT_AWARDED':
        expect(e.winners.reduce((s, w) => s + w.amount, 0)).toBe(e.amount);
        for (const w of e.winners) chips[w.playerId] += w.amount;
        pot -= e.amount;
        break;
    }
  }
  return { chips, bets, pot, board };
}

describe('game events', () => {
  it('tells the story of a hand everyone folds', () => {
    const e = start([1000, 1000, 1000]);
    e.handleAction('p2', { type: 'RAISE', amount: 60 });
    e.handleAction('p3', { type: 'FOLD' });
    e.handleAction('p1', { type: 'FOLD' });
    expect(bodies(e)).toEqual([
      { type: 'HAND_STARTED', handNumber: 1, dealerId: 'p2' },
      { type: 'BLIND_POSTED', playerId: 'p3', blind: 'small', amount: 10 },
      { type: 'BLIND_POSTED', playerId: 'p1', blind: 'big', amount: 20 },
      { type: 'HOLE_CARDS_DEALT', playerIds: ['p3', 'p1', 'p2'] },
      { type: 'PLAYER_ACTED', playerId: 'p2', action: 'raise', amount: 60, bet: 60, allIn: false },
      { type: 'PLAYER_ACTED', playerId: 'p3', action: 'fold', amount: 0, bet: 10, allIn: false },
      { type: 'PLAYER_ACTED', playerId: 'p1', action: 'fold', amount: 0, bet: 20, allIn: false },
      { type: 'UNCALLED_BET_RETURNED', playerId: 'p2', amount: 40 },
      { type: 'BETS_COLLECTED', bets: [{ playerId: 'p1', amount: 20 }, { playerId: 'p2', amount: 20 }, { playerId: 'p3', amount: 10 }] },
      { type: 'POT_AWARDED', amount: 50, winners: [{ playerId: 'p2', amount: 50 }] },
    ]);
    expect(events(e).map(x => x.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('tells a call, a check, a bet and a raise apart, and shows hands at the showdown', () => {
    const e = start([1000, 1000]); // p2 button and small blind
    e.handleAction('p2', { type: 'CALL' });
    e.handleAction('p1', { type: 'CHECK' });
    e.handleAction('p1', { type: 'RAISE', amount: 40 });
    e.handleAction('p2', { type: 'RAISE', amount: 100 });
    e.handleAction('p1', { type: 'CALL' });
    while (e.getPhase() !== 'showdown') e.handleAction(e.getCurrentPlayerId()!, { type: 'CHECK' });
    const acts = events(e).flatMap(x => (x.type === 'PLAYER_ACTED' ? [[x.playerId, x.action, x.amount]] : []));
    expect(acts.slice(0, 5)).toEqual([
      ['p2', 'call', 10], ['p1', 'check', 0], ['p1', 'bet', 40], ['p2', 'raise', 100], ['p1', 'call', 60],
    ]);
    expect(types(e).slice(-2)).toEqual(['HANDS_REVEALED', 'POT_AWARDED']);
  });

  it('shows hands once when everyone is all-in, before the board runs out', () => {
    const e = start([1000, 600], undefined, true);
    e.handleAction('p2', { type: 'ALL_IN' });
    e.handleAction('p1', { type: 'CALL' });
    expect(types(e).slice(-2)).toEqual(['BETS_COLLECTED', 'HANDS_REVEALED']);
    while (e.isRunningOut()) e.continueRunout();
    expect(types(e).slice(-5)).toEqual(['HANDS_REVEALED', 'STREET_DEALT', 'STREET_DEALT', 'STREET_DEALT', 'POT_AWARDED']);
  });

  it('awards the main pot first, then side pots', () => {
    // Dealt p3, p1, p2: the short stack has aces, then kings beat queens for the side pot
    const e = start([300, 300, 100], 'As Kd Qd Ah Kc Qc 2s 7h 9d 3c 4s');
    e.handleAction('p2', { type: 'ALL_IN' });
    e.handleAction('p3', { type: 'ALL_IN' });
    e.handleAction('p1', { type: 'ALL_IN' });
    expect(bodies(e).filter(x => x.type === 'POT_AWARDED')).toEqual([
      { type: 'POT_AWARDED', amount: 300, winners: [{ playerId: 'p3', amount: 300 }] },
      { type: 'POT_AWARDED', amount: 400, winners: [{ playerId: 'p1', amount: 400 }] },
    ]);
  });

  it('gives every viewer the same events, with no hole cards in them', () => {
    const e = start([1000, 1000, 1000]);
    const hidden = ['p1', 'p2', 'p3'].flatMap(id =>
      e.getStateForPlayer(id).players.find(p => p.id === id)!.cards.map(c => JSON.stringify(c)));
    while (e.getPhase() !== 'showdown') {
      try { e.handleAction(e.getCurrentPlayerId()!, { type: 'CHECK' }); } catch { e.handleAction(e.getCurrentPlayerId()!, { type: 'CALL' }); }
    }
    const text = JSON.stringify(events(e));
    for (const card of hidden) expect(text).not.toContain(card);
    expect(e.getStateForPlayer('p1', { revealAllHands: true }).events).toEqual(events(e));
  });

  it('adds nothing for an illegal action', () => {
    const e = start([1000, 1000]);
    const before = events(e).length;
    expect(() => e.handleAction('p2', { type: 'CHECK' })).toThrow();
    expect(events(e)).toHaveLength(before);
  });

  it('accounts for every chip and card over random hands', () => {
    const rand = (n: number) => Math.floor(Math.random() * n);
    for (let hand = 0; hand < 400; hand++) {
      const stacks = Array.from({ length: 2 + rand(8) }, () => 1 + rand(rand(2) ? 60 : 1500));
      const startChips = Object.fromEntries(stacks.map((ch, i) => [`p${i + 1}`, ch]));
      const e = start(stacks, undefined, hand % 2 === 0);
      for (;;) {
        const s = e.getStateForPlayer('nobody');
        const r = replay(startChips, s.events);
        expect(r.board).toEqual(s.communityCards);
        expect(r.chips).toEqual(e.getChipCounts());
        for (const p of s.players) expect(r.bets[p.id] ?? 0).toBe(p.bet);
        if (s.phase === 'showdown') { expect(r.pot).toBe(0); break; }
        expect(r.pot + s.players.reduce((t, p) => t + p.bet, 0)).toBe(s.pots.reduce((t, p) => t + p.amount, 0));
        if (e.isRunningOut()) { e.continueRunout(); continue; }
        const id = e.getCurrentPlayerId()!;
        const tries: PlayerAction[] = [
          [{ type: 'ALL_IN' as const }], [{ type: 'RAISE' as const, amount: s.minRaise + rand(80) }], [], [], [], [{ type: 'FOLD' as const }],
        ][rand(6)];
        for (const a of [...tries, { type: 'CHECK' as const }, { type: 'CALL' as const }, { type: 'FOLD' as const }]) {
          try { e.handleAction(id, a); break; } catch { /* not legal here: try the next */ }
        }
      }
    }
  });
});
