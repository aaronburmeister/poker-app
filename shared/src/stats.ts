import type { BotPersonalityId, GamePhase, HandLogEntry } from './types';

/**
 * Session statistics for reading opponents (a "HUD"), tallied from hand logs.
 *
 *  VPIP — voluntarily put money in the pot before the flop (calls and raises; posting a
 *         blind, or checking the big blind, doesn't count). How loose a player is.
 *  PFR  — raised before the flop. How aggressive they are preflop.
 *  AF   — aggression factor after the flop: (bets + raises) ÷ calls.
 *  WTSD — went to showdown, as a share of the hands where they saw the flop.
 */
export interface PlayerStats {
  hands: number;
  vpip: number;
  /**
   * Sum over hands of what a solid player's VPIP would be at that table size. Lets
   * "tight" and "loose" account for short-handed play, where everyone plays more hands.
   */
  vpipBaseline: number;
  pfr: number;
  /** Bets and raises on the flop, turn and river */
  postflopAggressive: number;
  postflopCalls: number;
  sawFlop: number;
  showdowns: number;
  /** Showdowns won against the odds before the river (see strategy/luck.ts) */
  riverRescues: number;
  /** Showdowns lost as the favourite before the river */
  badBeats: number;
}

export const EMPTY_STATS: PlayerStats = {
  hands: 0, vpip: 0, vpipBaseline: 0, pfr: 0, postflopAggressive: 0, postflopCalls: 0, sawFlop: 0, showdowns: 0,
  riverRescues: 0, badBeats: 0,
};

/**
 * Roughly how often a solid, winning regular voluntarily plays a hand, by number of
 * players dealt in. Fewer players means the blinds come round faster and every seat is
 * effectively later, so more hands are worth playing.
 */
export function baselineVpip(playersDealtIn: number): number {
  const table: Record<number, number> = { 2: 0.6, 3: 0.4, 4: 0.32, 5: 0.27, 6: 0.23, 7: 0.2, 8: 0.18, 9: 0.17 };
  return table[Math.min(9, Math.max(2, playersDealtIn))];
}

/** One hand's contribution to each dealt-in player's stats */
export function tallyHand(log: HandLogEntry[], dealtIn: string[]): Record<string, PlayerStats> {
  const tally: Record<string, PlayerStats> = {};
  const baseline = baselineVpip(dealtIn.length);
  for (const id of dealtIn) tally[id] = { ...EMPTY_STATS, hands: 1, vpipBaseline: baseline };

  const vpip = new Set<string>();
  const pfr = new Set<string>();
  const folded = new Set<string>();
  const foldedPreflop = new Set<string>();
  let street: GamePhase | null = null;
  /** The bet to match on this street, to tell an all-in call from an all-in raise */
  let level = 0;
  let reachedFlop = false;

  for (const e of log) {
    if (e.street !== street) {
      street = e.street;
      level = 0;
    }
    if (street !== 'preflop') reachedFlop = true;

    const id = e.playerId;
    if (!id || !tally[id]) continue; // street markers, players not dealt in
    const amount = e.amount ?? 0;
    const preflop = street === 'preflop';

    switch (e.actionText) {
      case 'posts small blind':
      case 'posts big blind':
        level = Math.max(level, amount);
        break;
      case 'folds':
        folded.add(id);
        if (preflop) foldedPreflop.add(id);
        break;
      case 'calls':
        if (preflop) vpip.add(id);
        else tally[id].postflopCalls++;
        break;
      case 'bets':
      case 'raises to':
        level = Math.max(level, amount);
        if (preflop) { vpip.add(id); pfr.add(id); }
        else tally[id].postflopAggressive++;
        break;
      case 'goes all-in for': {
        const isRaise = amount > level;
        level = Math.max(level, amount);
        if (preflop) {
          vpip.add(id);
          if (isRaise) pfr.add(id);
        } else if (isRaise) {
          tally[id].postflopAggressive++;
        } else {
          tally[id].postflopCalls++;
        }
        break;
      }
    }
  }

  const contested = dealtIn.filter(id => !folded.has(id)).length >= 2;
  for (const id of dealtIn) {
    const t = tally[id];
    if (vpip.has(id)) t.vpip = 1;
    if (pfr.has(id)) t.pfr = 1;
    if (reachedFlop && !foldedPreflop.has(id)) t.sawFlop = 1;
    if (reachedFlop && contested && !folded.has(id)) t.showdowns = 1;
  }
  return tally;
}

export function addStats(a: PlayerStats, b: PlayerStats): PlayerStats {
  return {
    hands: a.hands + b.hands,
    vpip: a.vpip + b.vpip,
    vpipBaseline: a.vpipBaseline + b.vpipBaseline,
    pfr: a.pfr + b.pfr,
    postflopAggressive: a.postflopAggressive + b.postflopAggressive,
    postflopCalls: a.postflopCalls + b.postflopCalls,
    sawFlop: a.sawFlop + b.sawFlop,
    showdowns: a.showdowns + b.showdowns,
    riverRescues: a.riverRescues + b.riverRescues,
    badBeats: a.badBeats + b.badBeats,
  };
}

// ── Derived numbers ──────────────────────────────────────────────────────────

/** Percentages 0–100; null when there's no sample yet */
export interface StatLine {
  hands: number;
  vpipPct: number | null;
  /** What a solid player's VPIP would be over the same hands (same table sizes) */
  typicalVpipPct: number | null;
  pfrPct: number | null;
  /** Infinity when they've bet or raised but never called */
  af: number | null;
  wtsdPct: number | null;
}

const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);

export function statLine(s: PlayerStats): StatLine {
  const { postflopAggressive: agg, postflopCalls: calls } = s;
  return {
    hands: s.hands,
    vpipPct: pct(s.vpip, s.hands),
    typicalVpipPct: pct(s.vpipBaseline, s.hands),
    pfrPct: pct(s.pfr, s.hands),
    af: calls > 0 ? agg / calls : agg > 0 ? Infinity : null,
    wtsdPct: pct(s.showdowns, s.sawFlop),
  };
}

// ── Reading a playing style ──────────────────────────────────────────────────

/** Fewer hands than this and the numbers are mostly noise */
export const MIN_HANDS_FOR_READ = 15;

/** Thresholds for the style read; see readStyle */
export const STYLE_THRESHOLDS = {
  /** VPIP at least this many times a solid player's is loose (6-handed: 23% × 1.3 ≈ 30%) */
  looseFactor: 1.3,
  /** …and this many times, played aggressively, is a maniac (6-handed: ≈ 46%) */
  maniacFactor: 2.0,
  /** Never require more than this VPIP to count as a maniac (short-handed baselines are high) */
  maniacVpipCap: 0.8,
  /** PFR ÷ VPIP at or above this is aggressive preflop: they raise most hands they play */
  aggressiveRatio: 0.5,
  /** Post-flop aggression factor at or above this is aggressive… */
  aggressiveAf: 2,
  /** …once they've bet, raised or called after the flop at least this often */
  minPostflopActions: 10,
  /** Betting and raising this many times per call after the flop is hyper-aggressive… */
  maniacAf: 4,
  /** …which reads as a maniac once VPIP is even this far above a solid player's */
  maniacAfLooseFactor: 1.1,
};

/**
 * Classify a player into one of the five classic styles (the same five the bot
 * personalities use), or null with too few hands to say.
 *
 * Tight or loose compares VPIP with what a solid player would play at the same table
 * sizes. Aggressive means raising most of the hands they play before the flop, or
 * betting and raising at least twice as often as calling after it. A maniac is very
 * loose and aggressive — or hyper-aggressive after the flop and at least a little loose.
 */
export function readStyle(s: PlayerStats): BotPersonalityId | null {
  if (s.hands < MIN_HANDS_FOR_READ || s.vpipBaseline <= 0) return null;
  const t = STYLE_THRESHOLDS;
  const vpip = s.vpip / s.hands;
  const typical = s.vpipBaseline / s.hands;
  const postflopActions = s.postflopAggressive + s.postflopCalls;
  const af = s.postflopCalls > 0 ? s.postflopAggressive / s.postflopCalls : s.postflopAggressive > 0 ? Infinity : 0;

  const aggressive = (s.vpip > 0 && s.pfr / s.vpip >= t.aggressiveRatio)
    || (postflopActions >= t.minPostflopActions && af >= t.aggressiveAf);
  const loose = vpip >= typical * t.looseFactor;
  const maniacVpip = Math.min(t.maniacVpipCap, typical * t.maniacFactor);
  const hyperAggressive = postflopActions >= t.minPostflopActions && af >= t.maniacAf;

  if (loose && aggressive && vpip >= maniacVpip) return 'maniac';
  // Bets or raises nearly every time after the flop while playing more hands than a solid player
  if (hyperAggressive && vpip >= typical * t.maniacAfLooseFactor) return 'maniac';
  if (loose) return aggressive ? 'lag' : 'calling_station';
  return aggressive ? 'tag' : 'nit';
}
