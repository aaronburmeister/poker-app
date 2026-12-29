import { describe, it, expect } from 'vitest';
import type { Card, Suit } from '../types';
import { riverLuck } from '../strategy/luck';
import { showdownOdds } from '../strategy/showdownOdds';

const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (t: string): Card[] =>
  t ? t.split(' ').map(c => ({ rank: c[0] as Card['rank'], suit: SUITS[c[1]] })) : [];
const odds = (hands: Record<string, string>, board = '') =>
  showdownOdds(Object.fromEntries(Object.entries(hands).map(([id, h]) => [id, cards(h)])), cards(board));

describe('showdown odds', () => {
  it.each([
    // Published all-in odds, a split counting as half
    ['aces against kings', 'As Ah', 'Ks Kh', 0.826],
    ['a pair against two overcards', 'Qs Qh', 'Ad Kd', 0.538],
    ['ace-king against ace-queen', 'As Kh', 'Ad Qc', 0.740],
  ])('before the flop: %s', (_, a, b, expected) => {
    const r = odds({ a, b });
    expect(Math.abs(r.a - expected)).toBeLessThan(0.015);
    expect(r.a + r.b).toBeCloseTo(1);
  });

  it('gives everyone at the table the same numbers', () => {
    const hands = { a: '9s 8s', b: 'Ad Kc', c: '4h 4d' };
    expect(odds(hands)).toEqual(odds(hands));
  });

  it('is exact on the flop', () => {
    // A set of aces is only beaten by both remaining kings: 1 of 990 boards
    const r = odds({ aces: 'As Ah', kings: 'Ks Kh' }, 'Ad 7c 2s');
    expect(r.kings).toBeCloseTo(1 / 990);
  });

  it('matches the river luck odds on the turn, with three players', () => {
    const hands = { me: 'Ks Kd', aces: 'As Ad', queen: 'Qs 3c' };
    const r = odds(hands, 'Qh 7s 2d 9c');
    const luck = riverLuck({
      communityCards: cards('Qh 7s 2d 9c Kh'),
      pots: [],
      showdownHands: Object.fromEntries(Object.entries(hands).map(([id, h]) => [id, { playerName: id, cards: cards(h) }])),
    });
    for (const id of Object.keys(hands)) expect(r[id] * 100).toBeCloseTo(luck[id].equityPct);
  });

  it('settles on the river, sharing a split', () => {
    expect(odds({ a: 'As Ah', b: 'Ks Kh' }, 'Kd 7c 2s 9h 3d')).toEqual({ a: 0, b: 1 });
    expect(odds({ a: '2h 3h', b: '9d 9c' }, 'Ts Js Qd Kc Ah')).toEqual({ a: 0.5, b: 0.5 });
  });
});
