import { describe, it, expect } from 'vitest';
import type { Card, PotInfo, ShowdownHandInfo, Suit } from '../types';
import { riverLuck } from '../strategy/luck';

const SUITS: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (t: string): Card[] => t.split(' ').map(c => ({ rank: c[0] as Card['rank'], suit: SUITS[c[1]] }));

function luck(board: string, hands: Record<string, string>, pots?: PotInfo[], folded: string[] = []) {
  const showdownHands = Object.fromEntries(Object.entries(hands).map(([id, h]): [string, ShowdownHandInfo] =>
    [id, { playerName: id, cards: cards(h), folded: folded.includes(id) }]));
  const live = Object.keys(hands).filter(id => !folded.includes(id));
  return riverLuck({
    communityCards: cards(board), showdownHands, pots: pots ?? [{ amount: 440, eligiblePlayerIds: live }],
  });
}

describe('river luck', () => {
  it('counts a two-outer on the river as a rescue and a bad beat', () => {
    // Kings against aces: only the two other kings help, out of 44 unseen cards
    const r = luck('Qh 7s 2d 9c Kh', { me: 'Ks Kd', them: 'As Ad' });
    expect(r.me).toMatchObject({ outs: 2, outcome: 'rescue' });
    expect(r.me.equityPct).toBeCloseTo((2 / 44) * 100);
    expect(r.them.outcome).toBe('badBeat');
    // Entitled to 20 of 440, won it all
    expect(r.me.chips).toBeCloseTo(420);
    expect(r.them.chips).toBeCloseTo(-420);
  });

  it('is not luck when the favourite holds up, though the last bit counts in the score', () => {
    const r = luck('Qh 7s 2d 9c 3h', { me: 'Ks Kd', them: 'As Ad' });
    expect(r.them.outcome).toBeNull();
    expect(r.me.outcome).toBeNull();
    expect(r.them.chips).toBeCloseTo(20);
    expect(r.me.chips).toBeCloseTo(-20);
  });

  it('is zero when the hand was already decided', () => {
    const r = luck('Ah Ac 2d 9c Kh', { me: 'Ks Qd', them: 'As Ad' });
    expect(r.them).toMatchObject({ equityPct: 100, outcome: null, chips: 0 });
    expect(r.me).toMatchObject({ equityPct: 0, outs: 0, outcome: null });
  });

  it('calls a split neither a rescue nor a bad beat', () => {
    // Aces lead until the river puts a straight on the board
    const r = luck('Ts Js Qd Kc Ah', { me: '2h 3h', them: '9d 9c' });
    expect(r.me.outcome).toBeNull();
    expect(r.them.outcome).toBeNull();
  });

  it('with three players, compares you with the favourite', () => {
    const r = luck('Qh 7s 2d 9c Kh', { me: 'Ks Kd', aces: 'As Ad', queen: 'Qs 3c' });
    expect(r.me.outcome).toBe('rescue');
    expect(r.aces.outcome).toBe('badBeat');
    expect(r.queen.outcome).toBeNull(); // lost, but was never the favourite
    expect(r.me.equityPct + r.aces.equityPct + r.queen.equityPct).toBeCloseTo(100);
  });

  it('gives side pots their own odds', () => {
    const r = luck('Qh 7s 2d 9c Kh', { short: 'Ks Kd', aces: 'As Ad', queen: 'Qs 3c' }, [
      { amount: 300, eligiblePlayerIds: ['short', 'aces', 'queen'] },
      { amount: 200, eligiblePlayerIds: ['aces', 'queen'] },
    ]);
    // 42 unseen cards. Main pot: kings had 2 outs, queens 5 (two queens, three threes), aces 35.
    // Aces lost that but won the side pot, where queens had the same 5 outs.
    expect(r.short.chips).toBeCloseTo(300 - 300 * (2 / 42));
    expect(r.aces.chips).toBeCloseTo(-300 * (35 / 42) + 200 - 200 * (37 / 42));
    expect(r.short.chips + r.aces.chips + r.queen.chips).toBeCloseTo(0);
  });

  it('leaves out folded hands and hands without a river showdown', () => {
    const r = luck('Qh 7s 2d 9c Kh', { me: 'Ks Kd', them: 'As Ad', gone: 'Kc 4c' }, undefined, ['gone']);
    expect(Object.keys(r)).toEqual(['me', 'them']);
    expect(r.me.outs).toBe(2);
    expect(luck('Qh 7s 2d', { me: 'Ks Kd', them: 'As Ad' })).toEqual({});
    expect(luck('Qh 7s 2d 9c Kh', { me: 'Ks Kd' })).toEqual({});
  });

  it('averages out to nothing over many hands', () => {
    let seed = 7;
    const rand = () => { // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const deck = [...'23456789TJQKA'].flatMap(r => [...'shdc'].map(s => r + s));
    let total = 0, rescues = 0, beats = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < 9; k++) {
        const j = k + Math.floor(rand() * (52 - k));
        [deck[k], deck[j]] = [deck[j], deck[k]];
      }
      const r = luck(deck.slice(0, 5).join(' '), { a: deck.slice(5, 7).join(' '), b: deck.slice(7, 9).join(' ') });
      total += r.a.chips / 440;
      if (r.a.outcome === 'rescue') rescues++;
      if (r.a.outcome === 'badBeat') beats++;
    }
    expect(Math.abs(total / N)).toBeLessThan(0.025);
    expect(rescues).toBeGreaterThan(100);
    expect(Math.abs(rescues - beats)).toBeLessThan(80);
  });
});
