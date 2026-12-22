import { describe, expect, it } from 'vitest';
import type { Card, Rank, Suit, WinnerInfo } from '@poker/shared';
import { glowFor, showdownWinnerIds, winningCardKeys } from '../winningCards';

const c = (rank: Rank, suit: Suit): Card => ({ rank, suit });
const win = (playerId: string, cards?: Card[]): WinnerInfo =>
  ({ playerId, playerName: playerId, amount: 100, cards });

describe('winning-card highlight', () => {
  const board = [c('A', 'spades'), c('K', 'hearts'), c('7', 'clubs'), c('2', 'diamonds'), c('9', 'spades')];
  // Hero holds A♥ Q♣: pair of aces with K, Q, 9 kickers. The 7♣ and 2♦ don't play.
  const heroFive = [c('A', 'hearts'), c('A', 'spades'), c('K', 'hearts'), c('Q', 'clubs'), c('9', 'spades')];

  it('lights the winning five and dims the board cards that do not play', () => {
    const keys = winningCardKeys([win('hero', heroFive)]);
    expect(board.map(card => glowFor(card, keys, true))).toEqual(['win', 'win', 'dim', 'dim', 'win']);
  });

  it('lights the hole cards that play and dims the one that does not', () => {
    const five = [c('A', 'hearts'), c('A', 'spades'), c('K', 'hearts'), c('9', 'spades'), c('7', 'clubs')];
    const keys = winningCardKeys([win('hero', five)]);
    expect([c('A', 'hearts'), c('3', 'clubs')].map(card => glowFor(card, keys, true))).toEqual(['win', 'dim']);
  });

  it("leaves a loser's hand alone", () => {
    const keys = winningCardKeys([win('hero', heroFive)]);
    expect([c('K', 'clubs'), c('J', 'clubs')].map(card => glowFor(card, keys, false))).toEqual([undefined, undefined]);
  });

  it('combines split pots and side pots', () => {
    const other = [c('7', 'hearts'), c('7', 'clubs'), c('A', 'spades'), c('K', 'hearts'), c('9', 'spades')];
    const keys = winningCardKeys([win('hero', heroFive), win('villain', other)]);
    expect(glowFor(c('7', 'clubs'), keys, true)).toBe('win');
    expect(glowFor(c('2', 'diamonds'), keys, true)).toBe('dim');
    expect(showdownWinnerIds([win('hero', heroFive), win('villain', other)])).toEqual(new Set(['hero', 'villain']));
  });

  it('highlights nothing when everyone else folded', () => {
    const keys = winningCardKeys([win('hero')]);
    expect(keys).toBeNull();
    expect(glowFor(board[0], keys, true)).toBeUndefined();
    expect(showdownWinnerIds([win('hero')]).size).toBe(0);
    expect(winningCardKeys(undefined)).toBeNull();
  });

  it('ignores face-down cards', () => {
    expect(glowFor(null, winningCardKeys([win('hero', heroFive)]), true)).toBeUndefined();
  });
});
