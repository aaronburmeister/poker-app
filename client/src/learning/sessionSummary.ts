import type { RiverLuck } from '@poker/shared';
import type { ActionKind, ReviewedDecision } from './handReview';

/**
 * Session summary: how your session is going, and how often you played the way the
 * Odds Assistant would have (the "compliance score"). A session is your time in one
 * seat at one table, across rematches and page refreshes.
 *
 * Results are measured in big blinds rather than chips, so hands stay comparable as the
 * blinds go up and stacks reset between games.
 */

export interface SessionLuck {
  /** Showdowns that went to the river */
  showdowns: number;
  rescues: number;
  badBeats: number;
  /** Big blinds won beyond what the odds before the river were worth */
  bb: number;
  biggestRescue: { equityPct: number; outs: number; gameNumber: number; handNumber: number } | null;
}

export const NO_LUCK: SessionLuck = { showdowns: 0, rescues: 0, badBeats: 0, bb: 0, biggestRescue: null };

export interface SessionData {
  /** roomCode:playerId — a new seat starts a new session */
  seatKey: string;
  hands: number;
  handsWon: number;
  /** Net result in big blinds */
  netBb: number;
  biggestPot: { chips: number; bb: number; gameNumber: number; handNumber: number } | null;
  /** Decisions that matched / differed from the Odds Assistant */
  matched: number;
  differed: number;
  /** Hands with at least one decision, all matching the advice */
  followedHands: { count: number; netBb: number };
  /** Hands with at least one decision that differed */
  deviatedHands: { count: number; netBb: number };
  /** How you differed, "ADVICE>ACTUAL" → count, e.g. "FOLD>CALL" */
  deviations: Record<string, number>;
  games: number;
  gamesWon: number;
  /** Missing in sessions saved before this was added */
  luck?: SessionLuck;
  /** Last hand recorded, so a hand is never counted twice (e.g. after a refresh) */
  lastHand: { gameNumber: number; handNumber: number } | null;
  lastGameOver: number;
}

export function emptySession(seatKey: string): SessionData {
  return {
    seatKey,
    hands: 0,
    handsWon: 0,
    netBb: 0,
    biggestPot: null,
    matched: 0,
    differed: 0,
    followedHands: { count: 0, netBb: 0 },
    deviatedHands: { count: 0, netBb: 0 },
    deviations: {},
    games: 0,
    gamesWon: 0,
    lastHand: null,
    lastGameOver: 0,
  };
}

/** One finished hand, from your point of view */
export interface HandResult {
  gameNumber: number;
  handNumber: number;
  bigBlind: number;
  /** Chips you won from pots this hand */
  winnings: number;
  /** Chips you put in this hand (after any uncalled bet came back) */
  contributed: number;
  review: ReviewedDecision[];
  /** Your river luck, if the hand reached a showdown */
  luck?: RiverLuck;
}

function addLuck(total: SessionLuck, hand: HandResult): SessionLuck {
  const l = hand.luck;
  if (!l) return total;
  const rescue = l.outcome === 'rescue';
  return {
    showdowns: total.showdowns + 1,
    rescues: total.rescues + (rescue ? 1 : 0),
    badBeats: total.badBeats + (l.outcome === 'badBeat' ? 1 : 0),
    bb: total.bb + l.chips / hand.bigBlind,
    biggestRescue: rescue && (!total.biggestRescue || l.equityPct < total.biggestRescue.equityPct)
      ? { equityPct: l.equityPct, outs: l.outs, gameNumber: hand.gameNumber, handNumber: hand.handNumber }
      : total.biggestRescue,
  };
}

const ADVICE_KIND: Record<string, ActionKind> = { FOLD: 'FOLD', CHECK: 'CHECK', CALL: 'CALL', RAISE: 'RAISE', BET: 'RAISE' };

function isAfter(a: { gameNumber: number; handNumber: number }, b: { gameNumber: number; handNumber: number } | null) {
  return !b || a.gameNumber > b.gameNumber || (a.gameNumber === b.gameNumber && a.handNumber > b.handNumber);
}

export function recordHand(session: SessionData, hand: HandResult): SessionData {
  if (!isAfter(hand, session.lastHand)) return session;

  const netBb = (hand.winnings - hand.contributed) / hand.bigBlind;
  const matched = hand.review.filter(d => d.verdict === 'matched').length;
  const differedDecisions = hand.review.filter(d => d.verdict === 'differed');
  const deviations = { ...session.deviations };
  for (const d of differedDecisions) {
    if (!d.actual) continue;
    const key = `${ADVICE_KIND[d.advice.action]}>${d.actual.kind}`;
    deviations[key] = (deviations[key] ?? 0) + 1;
  }

  const decided = matched + differedDecisions.length > 0;
  const followed = decided && differedDecisions.length === 0;
  const potBb = hand.winnings / hand.bigBlind;
  const biggestPot = hand.winnings > 0 && (!session.biggestPot || potBb > session.biggestPot.bb)
    ? { chips: hand.winnings, bb: potBb, gameNumber: hand.gameNumber, handNumber: hand.handNumber }
    : session.biggestPot;

  return {
    ...session,
    hands: session.hands + 1,
    handsWon: session.handsWon + (hand.winnings > 0 ? 1 : 0),
    netBb: session.netBb + netBb,
    biggestPot,
    matched: session.matched + matched,
    differed: session.differed + differedDecisions.length,
    followedHands: followed
      ? { count: session.followedHands.count + 1, netBb: session.followedHands.netBb + netBb }
      : session.followedHands,
    deviatedHands: decided && !followed
      ? { count: session.deviatedHands.count + 1, netBb: session.deviatedHands.netBb + netBb }
      : session.deviatedHands,
    deviations,
    luck: addLuck(session.luck ?? NO_LUCK, hand),
    lastHand: { gameNumber: hand.gameNumber, handNumber: hand.handNumber },
  };
}

export function recordGameOver(session: SessionData, gameNumber: number, iWon: boolean): SessionData {
  if (gameNumber <= session.lastGameOver) return session;
  return {
    ...session,
    games: session.games + 1,
    gamesWon: session.gamesWon + (iWon ? 1 : 0),
    lastGameOver: gameNumber,
  };
}

// ── Summary ──────────────────────────────────────────────────────────────────

/** Fewer decisions than this and the compliance score (and title) isn't meaningful yet */
export const MIN_DECISIONS_FOR_TITLE = 10;
/** Fewer hands than this in a bucket and its per-hand result is too noisy to show */
export const MIN_HANDS_FOR_COMPARISON = 5;

export type ComplianceBand = 'high' | 'mid' | 'low';
export type ResultBand = 'winning' | 'even' | 'losing';

export interface SessionTitle {
  title: string;
  line: string;
}

/** Compliance × results. The jokes land softer when the advice is good. */
const TITLES: Record<ComplianceBand, Record<ResultBand, SessionTitle>> = {
  high: {
    winning: { title: 'The Professor', line: 'You trusted the math, and the math paid you. Textbook.' },
    even: { title: 'Steady Scholar', line: 'Solid, disciplined decisions. Over enough hands, results catch up with good play.' },
    losing: { title: 'Robbed by the River', line: "You made the right calls and the cards didn't cooperate. That's variance: keep doing it." },
  },
  mid: {
    winning: { title: 'Clever Girl', line: "You know the rules and when to bend them, and it's working. Check the hand review to see which of your deviations paid." },
    even: { title: 'Selective Listener', line: 'Half textbook, half instinct. Review the hands where you went your own way.' },
    losing: { title: 'Creative Accountant', line: 'Your improvisations are costing you. See where you differ most, below.' },
  },
  low: {
    winning: { title: 'Lucker Dog', line: "You're winning while ignoring the odds. Enjoy it: luck runs out faster than math." },
    even: { title: 'Chaos Theorist', line: 'Unpredictable, even to yourself. So far, the results are a coin flip.' },
    losing: { title: 'Dubber', line: 'The Odds Assistant is waving its arms at you. Try following it for a while and see what happens.' },
  },
};

const WARMING_UP: SessionTitle = {
  title: 'Warming Up',
  line: `Make at least ${MIN_DECISIONS_FOR_TITLE} decisions for a verdict.`,
};

export function complianceBand(pct: number): ComplianceBand {
  return pct >= 80 ? 'high' : pct >= 55 ? 'mid' : 'low';
}

/** Within ±10 big blinds per 100 hands counts as breaking even */
export function resultBand(bbPer100: number): ResultBand {
  return bbPer100 > 10 ? 'winning' : bbPer100 < -10 ? 'losing' : 'even';
}

const KIND_VERB: Record<ActionKind, string> = { FOLD: 'folding', CHECK: 'checking', CALL: 'calling', RAISE: 'raising' };
const KIND_ADVICE: Record<ActionKind, string> = { FOLD: 'fold', CHECK: 'check', CALL: 'call', RAISE: 'raise' };

export interface SessionSummary {
  hands: number;
  handsWon: number;
  handsWonPct: number | null;
  netBb: number;
  /** Win rate: big blinds won per 100 hands */
  bbPer100: number | null;
  biggestPot: SessionData['biggestPot'];
  games: number;
  gamesWon: number;
  luck: SessionLuck;
  decisions: number;
  /** Decisions that matched the Odds Assistant */
  matched: number;
  /** Compliance score: % of decisions that matched the Odds Assistant */
  compliancePct: number | null;
  title: SessionTitle;
  /** Average result per hand, when you followed the advice and when you didn't */
  followedBbPerHand: number | null;
  deviatedBbPerHand: number | null;
  followedHands: number;
  deviatedHands: number;
  /** e.g. "calling when the advice was to fold", with how often */
  topDeviation: { text: string; count: number } | null;
}

export function summarize(session: SessionData): SessionSummary {
  const decisions = session.matched + session.differed;
  const compliancePct = decisions > 0 ? (session.matched / decisions) * 100 : null;
  const bbPer100 = session.hands > 0 ? (session.netBb / session.hands) * 100 : null;
  const title = compliancePct !== null && bbPer100 !== null && decisions >= MIN_DECISIONS_FOR_TITLE
    ? TITLES[complianceBand(compliancePct)][resultBand(bbPer100)]
    : WARMING_UP;

  const perHand = (bucket: { count: number; netBb: number }) =>
    bucket.count >= MIN_HANDS_FOR_COMPARISON ? bucket.netBb / bucket.count : null;

  let topDeviation: SessionSummary['topDeviation'] = null;
  for (const [key, count] of Object.entries(session.deviations)) {
    if (!topDeviation || count > topDeviation.count) {
      const [advice, actual] = key.split('>') as [ActionKind, ActionKind];
      topDeviation = { text: `${KIND_VERB[actual]} when the advice was to ${KIND_ADVICE[advice]}`, count };
    }
  }

  return {
    hands: session.hands,
    handsWon: session.handsWon,
    handsWonPct: session.hands > 0 ? (session.handsWon / session.hands) * 100 : null,
    netBb: session.netBb,
    bbPer100,
    biggestPot: session.biggestPot,
    games: session.games,
    gamesWon: session.gamesWon,
    luck: session.luck ?? NO_LUCK,
    decisions,
    matched: session.matched,
    compliancePct,
    title,
    followedBbPerHand: perHand(session.followedHands),
    deviatedBbPerHand: perHand(session.deviatedHands),
    followedHands: session.followedHands.count,
    deviatedHands: session.deviatedHands.count,
    topDeviation,
  };
}

// ── Persistence (survives a refresh; per browser tab, like the seat) ─────────

const STORAGE_KEY = 'poker.sessionSummary';

export function loadSessionData(): SessionData | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    return data && typeof data.seatKey === 'string' && typeof data.hands === 'number' ? data : null;
  } catch {
    return null;
  }
}

export function saveSessionData(data: SessionData | null): void {
  if (data) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  else sessionStorage.removeItem(STORAGE_KEY);
}
