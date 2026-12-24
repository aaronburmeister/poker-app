import { describe, it, expect } from 'vitest';
import type { ReviewedDecision } from '../handReview';
import {
  complianceBand, emptySession, recordGameOver, recordHand, resultBand, summarize,
  type HandResult, type SessionData,
} from '../sessionSummary';

const decision = (advice: ReviewedDecision['advice']['action'], actual: 'FOLD' | 'CHECK' | 'CALL' | 'RAISE'): ReviewedDecision => {
  const adviceKind = advice === 'BET' ? 'RAISE' : advice;
  return {
    street: 'preflop', board: [], pot: 30, callAmount: 20,
    advice: { action: advice, reason: '' },
    actual: { kind: actual, text: actual },
    verdict: adviceKind === actual ? 'matched' : 'differed',
  };
};

let handNo = 0;
const hand = (over: Partial<HandResult>): HandResult => ({
  gameNumber: 1, handNumber: ++handNo, bigBlind: 20, winnings: 0, contributed: 0, review: [], ...over,
});

/** Record `n` copies of a hand */
function play(session: SessionData, n: number, over: Partial<HandResult>): SessionData {
  for (let i = 0; i < n; i++) session = recordHand(session, hand(over));
  return session;
}

describe('recordHand', () => {
  it('tracks results in big blinds, hands won and the biggest pot', () => {
    let s = emptySession('ROOM:me');
    s = recordHand(s, hand({ winnings: 100, contributed: 40 }));            // +3 BB
    s = recordHand(s, hand({ contributed: 20 }));                           // −1 BB
    s = recordHand(s, hand({ bigBlind: 100, winnings: 900, contributed: 300 })); // +6 BB, 9 BB pot
    expect(s.hands).toBe(3);
    expect(s.handsWon).toBe(2);
    expect(s.netBb).toBeCloseTo(8);
    expect(s.biggestPot).toMatchObject({ chips: 900, bb: 9 });
  });

  it('never counts the same hand twice, even across rematches', () => {
    let s = emptySession('ROOM:me');
    const h = hand({ gameNumber: 1, handNumber: 7, winnings: 40 });
    s = recordHand(s, h);
    s = recordHand(s, h); // e.g. the showdown state again after a refresh
    expect(s.hands).toBe(1);
    // Hand numbers restart in the next game
    s = recordHand(s, hand({ gameNumber: 2, handNumber: 1 }));
    expect(s.hands).toBe(2);
  });

  it('counts compliance per decision and buckets hands as followed or deviated', () => {
    let s = emptySession('ROOM:me');
    s = recordHand(s, hand({ review: [decision('RAISE', 'RAISE'), decision('BET', 'RAISE')], winnings: 60, contributed: 20 }));
    s = recordHand(s, hand({ review: [decision('FOLD', 'CALL'), decision('CHECK', 'CHECK')], contributed: 40 }));
    s = recordHand(s, hand({ review: [] })); // a walk: no decisions
    expect([s.matched, s.differed]).toEqual([3, 1]);
    expect(s.followedHands).toEqual({ count: 1, netBb: 2 });
    expect(s.deviatedHands).toEqual({ count: 1, netBb: -2 });
    expect(s.deviations).toEqual({ 'FOLD>CALL': 1 });
  });
});

describe('recordGameOver', () => {
  it('counts each finished game once', () => {
    let s = emptySession('ROOM:me');
    s = recordGameOver(s, 1, true);
    s = recordGameOver(s, 1, true);
    s = recordGameOver(s, 2, false);
    expect([s.games, s.gamesWon]).toEqual([2, 1]);
  });
});

describe('summarize', () => {
  it('computes the compliance score, win rate and the most common difference', () => {
    let s = emptySession('ROOM:me');
    s = play(s, 6, { review: [decision('RAISE', 'RAISE')], winnings: 60, contributed: 20 }); // +2 BB each
    s = play(s, 3, { review: [decision('FOLD', 'CALL')], contributed: 40 });                // −2 BB each
    s = play(s, 1, { review: [decision('CHECK', 'RAISE')], contributed: 20 });               // −1 BB
    const sum = summarize(s);
    expect(sum.decisions).toBe(10);
    expect(sum.compliancePct).toBe(60);
    expect(sum.bbPer100).toBeCloseTo(50); // +5 BB over 10 hands
    expect(sum.topDeviation).toEqual({ text: 'calling when the advice was to fold', count: 3 });
    expect(sum.followedBbPerHand).toBeCloseTo(2);
    expect(sum.deviatedHands).toBe(4);
    expect(sum.deviatedBbPerHand).toBeNull(); // under 5 hands: too noisy to show
    expect(sum.title.title).toBe('Clever Girl'); // mid compliance, winning
  });

  it('titles every compliance and result combination', () => {
    const titles = new Set<string>();
    for (const pct of [90, 70, 30]) {
      for (const result of [50, 0, -50]) {
        // 10 decisions at the given compliance, results spread evenly over 10 hands
        const matchedCount = Math.round(pct / 10);
        let s = emptySession('ROOM:me');
        for (let i = 0; i < 10; i++) {
          s = recordHand(s, hand({
            review: [i < matchedCount ? decision('CALL', 'CALL') : decision('FOLD', 'CALL')],
            winnings: result > 0 ? 20 : 0,
            contributed: result < 0 ? 20 : 0,
          }));
        }
        titles.add(summarize(s).title.title);
      }
    }
    expect(titles.size).toBe(9);
  });

  it('says "Warming Up" until there are enough decisions', () => {
    const s = play(emptySession('ROOM:me'), 9, { review: [decision('CALL', 'CALL')], winnings: 40 });
    expect(summarize(s).title.title).toBe('Warming Up');
    expect(summarize(recordHand(s, hand({ review: [decision('CALL', 'CALL')] }))).title.title).not.toBe('Warming Up');
  });

  it('bands', () => {
    expect([complianceBand(80), complianceBand(79.9), complianceBand(55), complianceBand(54)]).toEqual(['high', 'mid', 'mid', 'low']);
    expect([resultBand(11), resultBand(10), resultBand(-10), resultBand(-11)]).toEqual(['winning', 'even', 'even', 'losing']);
  });
});

describe('river luck', () => {
  const luck = (over: object) => ({ equityPct: 40, outs: 17, outcome: null, chips: 0, ...over });

  it('adds up rescues, bad beats and the luck score, and keeps the longest shot', () => {
    let s = emptySession('ROOM:me');
    s = recordHand(s, hand({ luck: luck({ outcome: 'rescue', equityPct: 20, outs: 9, chips: 200 }) }));
    s = recordHand(s, hand({ luck: luck({ outcome: 'rescue', equityPct: 4.5, outs: 2, chips: 100 }) }));
    const longest = handNo;
    s = recordHand(s, hand({ luck: luck({ outcome: 'rescue', equityPct: 30, outs: 13 }) }));
    s = recordHand(s, hand({ bigBlind: 40, luck: luck({ outcome: 'badBeat', chips: -200 }) }));
    s = recordHand(s, hand({})); // no showdown
    expect(summarize(s).luck).toMatchObject({ showdowns: 4, rescues: 3, badBeats: 1, bb: 10 });
    expect(summarize(s).luck.biggestRescue).toMatchObject({ outs: 2, handNumber: longest });
  });

  it('copes with a session saved before luck was tracked', () => {
    const old = emptySession('ROOM:me');
    expect(summarize(old).luck.showdowns).toBe(0);
    expect(summarize(recordHand(old, hand({ luck: luck({ outcome: 'rescue' }) }))).luck.rescues).toBe(1);
  });
});
