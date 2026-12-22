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
