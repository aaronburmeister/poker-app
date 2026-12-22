import type { BotPersonalityId } from '@poker/shared';

/**
 * How each personality plays before the flop. Ranges are written as "the top X of all
 * starting hands" (0–1, see handRanking.ts), so 0.06 is roughly TT+, AQ+, KQs.
 *
 * Targets, 6-handed, as VPIP / PFR (how often they put money in / raise before the flop):
 *   Nit ~12 / 4 · TAG ~20 / 16 · LAG ~35 / 27 · Calling Station ~45 / 5 · Maniac ~60 / 45
 */
export interface PreflopProfile {
  /** Multiplier on the Position Guide's opening chart for the seat: 1 opens exactly the chart */
  openScale: number;
  /**
   * When first in, raise only the top this-share of hands and limp the rest of the opening
   * range. 1 for styles that raise everything they open; small for passive styles.
   */
  openRaiseCap: number;
  /** Limp (just call the big blind) with this top share when first in, whatever the seat */
  limpWidth: number;
  /** Open raise size, as a multiple of the usual 2.5–3 big blinds */
  sizeScale: number;

  /** Facing one raise: re-raise (3-bet) with the top this-share */
  threeBet: number;
  /** Facing one raise, not in the big blind: continue (call or 3-bet) with the top this-share */
  coldCall: number;
  /** In the big blind facing one normal-sized raise: continue with the top this-share */
  bbDefend: number;
  /** Facing a 3-bet: 4-bet with / continue with */
  fourBet: number;
  callThreeBet: number;
  /** Facing a 4-bet or more: re-raise (all-in) with / continue with */
  fiveBet: number;
  callFourBet: number;

  /**
   * For big calls, which are priced with equity: call when equity ≥ pot odds × callMargin.
   * Below 1 calls lighter than the price says; above 1 wants a cushion.
   */
  callMargin: number;
  /** Equity a re-raise all-in may give up, counting on opponents folding sometimes */
  foldEquity: number;
}

export const PREFLOP_PROFILES: Record<BotPersonalityId, PreflopProfile> = {
  // Tight-passive: plays few hands, limps or calls most of them, raises only premiums
  nit: {
    openScale: 0.55, openRaiseCap: 0.03, limpWidth: 0, sizeScale: 1.1,
    threeBet: 0.02, coldCall: 0.05, bbDefend: 0.12,
    fourBet: 0.012, callThreeBet: 0.03,
    fiveBet: 0.01, callFourBet: 0.015,
    callMargin: 1.15, foldEquity: 0,
  },
  // Loose-passive: limps and calls a wide range, rarely raises
  calling_station: {
    openScale: 0.4, openRaiseCap: 0.03, limpWidth: 0.42, sizeScale: 1,
    threeBet: 0.02, coldCall: 0.4, bbDefend: 0.7,
    fourBet: 0.012, callThreeBet: 0.3,
    fiveBet: 0.01, callFourBet: 0.15,
    callMargin: 0.8, foldEquity: 0,
  },
  // Tight-aggressive: the Position Guide's charts, raised rather than limped
  tag: {
    openScale: 1, openRaiseCap: 1, limpWidth: 0, sizeScale: 1,
    threeBet: 0.055, coldCall: 0.09, bbDefend: 0.3,
    fourBet: 0.03, callThreeBet: 0.06,
    fiveBet: 0.015, callFourBet: 0.03,
    callMargin: 1, foldEquity: 0.03,
  },
  // Loose-aggressive: wider charts, more 3-bets
  lag: {
    openScale: 1.5, openRaiseCap: 1, limpWidth: 0, sizeScale: 1,
    threeBet: 0.11, coldCall: 0.16, bbDefend: 0.45,
    fourBet: 0.055, callThreeBet: 0.1,
    fiveBet: 0.03, callFourBet: 0.05,
    callMargin: 0.95, foldEquity: 0.05,
  },
  // Ultra loose-aggressive: raises most of what it plays, re-raises wide, sizes big.
  // Still tightens with each re-raise, so two Maniacs don't always end up all-in.
  maniac: {
    openScale: 2.5, openRaiseCap: 1, limpWidth: 0.6, sizeScale: 1.35,
    threeBet: 0.3, coldCall: 0.4, bbDefend: 0.7,
    fourBet: 0.14, callThreeBet: 0.22,
    fiveBet: 0.07, callFourBet: 0.12,
    callMargin: 0.8, foldEquity: 0.08,
  },
};

/**
 * How each personality plays after the flop. Hand strength is "share": equity against
 * every opponent's likely range × the number of players, so 1 is a fair share of the pot
 * (50% heads-up, 33% three-way) and 2 is a lock heads-up.
 */
export interface PostflopProfile {
  /** Bet when checked to with at least this share (+0.1 for each opponent beyond one) */
  valueBet: number;
  /** Raise a bet with at least this share (+0.15 for each raise already made this street) */
  valueRaise: number;
  /** Chance of checking or just calling a very strong hand, to trap */
  slowplay: number;
  /** Chance, rolled once per hand, of a bluffing plan: bet with air on each street */
  bluff: number;
  /** Chance of betting (or raising) a strong draw */
  semiBluff: number;
  /** Call when equity ≥ pot odds × callMargin (below 1 calls light) */
  callMargin: number;
  /** Bet size as a share of the pot */
  betSize: number;
  /**
   * With cards to come, a call doesn't win its full equity (later bets can push it off
   * the hand). Equity is multiplied by this when pricing a call before the river.
   */
  realization: number;
}

export const POSTFLOP_PROFILES: Record<BotPersonalityId, PostflopProfile> = {
  // Bets only near-locks, calls with decent hands, folds the rest
  nit: {
    valueBet: 1.7, valueRaise: 1.85, slowplay: 0.6, bluff: 0.02, semiBluff: 0.05,
    callMargin: 1, betSize: 0.5, realization: 0.9,
  },
  // Calls far too much and rarely bets
  calling_station: {
    valueBet: 1.5, valueRaise: 1.75, slowplay: 0.4, bluff: 0.03, semiBluff: 0.05,
    callMargin: 0.6, betSize: 0.5, realization: 1,
  },
  tag: {
    valueBet: 1.2, valueRaise: 1.5, slowplay: 0.12, bluff: 0.2, semiBluff: 0.35,
    callMargin: 0.95, betSize: 0.66, realization: 0.9,
  },
  lag: {
    valueBet: 1.25, valueRaise: 1.45, slowplay: 0.08, bluff: 0.12, semiBluff: 0.3,
    callMargin: 0.75, betSize: 0.75, realization: 0.9,
  },
  // Bets most flops, barrels, overbets
  maniac: {
    valueBet: 0.95, valueRaise: 1.2, slowplay: 0.03, bluff: 0.75, semiBluff: 0.8,
    callMargin: 0.8, betSize: 1, realization: 0.95,
  },
};
