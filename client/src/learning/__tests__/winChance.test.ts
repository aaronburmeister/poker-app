import { describe, it, expect } from 'vitest';
import type { Card, PlayerState, PlayerStatus, Suit } from '@poker/shared';
import { runoutHands, winLabels } from '../winChance';

const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (t: string): Card[] => t.split(' ').map(c => ({ rank: c[0] as Card['rank'], suit: SUITS[c[1]] }));
const seat = (id: string, status: PlayerStatus, hand: (Card | null)[]) => ({ id, status, cards: hand }) as PlayerState;

describe('win chances during an all-in', () => {
  // `b` covers `a`, so gets chips back and counts as active rather than all-in
  const players = [
    seat('a', 'all-in', cards('As Ah')),
    seat('b', 'active', cards('Ks Kh')),
    seat('me', 'folded', cards('Kd 2c')),
    seat('other', 'folded', [null, null]),
    seat('out', 'sitting-out', []),
  ];

  it('covers the live hands only, even when you can see your own folded cards', () => {
    expect(Object.keys(runoutHands({ runout: true, players })!)).toEqual(['a', 'b']);
  });

  it('shows nothing outside a runout', () => {
    expect(runoutHands({ runout: false, players })).toBeNull();
    expect(runoutHands({ players })).toBeNull();
  });

  it('keeps 0% and 100% for certainties', () => {
    const hands = { a: cards('As Ah'), b: cards('Ks Kh') };
    expect(winLabels(hands, cards('Ad 7c 2s'))).toEqual({ a: 'Win >99%', b: 'Win <1%' });
    expect(winLabels(hands, cards('Ad Ac 2s 7c'))).toEqual({ a: 'Win 100%', b: 'Win 0%' });
    expect(winLabels(hands, cards('4d 7c 2s 9c'))).toEqual({ a: 'Win 95%', b: 'Win 5%' });
  });

  it('calls a finished board a split when the best hands tie', () => {
    const hands = { a: cards('2h 3h'), b: cards('9d 9c') };
    expect(winLabels(hands, cards('Ts Js Qd Kc Ah'))).toEqual({ a: 'Split', b: 'Split' });
  });
});
