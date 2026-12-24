import type { PlayerStats } from '../stats';
import type { GameState } from '../types';

/**
 * How a player tends to play, from their session stats: the same numbers the HUD shows.
 * Bots never look at another player's personality setting, and read humans the same way.
 *
 * Each factor is 1 for a solid regular. Above 1 means more than that (looser, more
 * aggressive, stickier); below 1 means less. Small samples are blended toward 1, so a
 * handful of hands barely moves the read and it firms up as hands are played.
 */
export interface OpponentModel {
  /** How many hands they play, against a solid player at the same table sizes (VPIP) */
  loose: number;
  /** How often they raise before the flop (PFR) */
  raises: number;
  /** Bets and raises per call after the flop (AF) */
  aggression: number;
  /** How often they go to showdown once they've seen a flop (WTSD) */
  sticky: number;
  /**
   * How much they call instead of folding or raising: looseness, passivity and showdown
   * rate together (their geometric mean). High only for Calling Station types. Showdown
   * rate alone can't tell: a Nit reaches showdown often because it only continues with
   * strong hands, not because it calls light.
   */
  callsDown: number;
}

export const NEUTRAL: OpponentModel = { loose: 1, raises: 1, aggression: 1, sticky: 1, callsDown: 1 };

/** A solid regular raises about this share of the hands they play */
const SOLID_PFR_OF_VPIP = 0.75;
/** …bets or raises this many times per call after the flop… */
const SOLID_AF = 2.5;
/**
 * …and reaches showdown this often after seeing a flop. Solid human regulars sit around
 * 27–32%; the bots' TAG is nearer 38%, since bots fold less on later streets. 35% splits
 * the difference so neither reads as unusually sticky.
 */
const SOLID_WTSD = 0.35;

/** Observations needed for a stat to count half; fewer lean toward "solid" */
const PRIOR = { hands: 30, postflop: 20, flops: 15 };

/**
 * Blend a ratio toward 1 by sample size. Done in log space, so doubling and halving are
 * treated alike; ratios are capped at 4× either way.
 */
function blend(ratio: number, samples: number, prior: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0 || samples <= 0) return 1;
  const capped = Math.min(4, Math.max(0.25, ratio));
  const weight = samples / (samples + prior);
  return Math.exp(weight * Math.log(capped));
}

export function modelOf(stats: PlayerStats | undefined): OpponentModel {
  if (!stats || stats.hands === 0 || stats.vpipBaseline <= 0) return NEUTRAL;
  const postflop = stats.postflopAggressive + stats.postflopCalls;
  // An aggression factor with no calls at all: count it as one call, so it stays finite
  const af = stats.postflopAggressive / Math.max(1, stats.postflopCalls);
  const loose = blend(stats.vpip / stats.vpipBaseline, stats.hands, PRIOR.hands);
  const aggression = blend(af / SOLID_AF, postflop, PRIOR.postflop);
  const sticky = blend(stats.sawFlop > 0 ? stats.showdowns / stats.sawFlop / SOLID_WTSD : 1, stats.sawFlop, PRIOR.flops);
  return {
    loose,
    raises: blend(stats.pfr / (stats.vpipBaseline * SOLID_PFR_OF_VPIP), stats.hands, PRIOR.hands),
    aggression,
    sticky,
    callsDown: Math.cbrt(loose * sticky / aggression),
  };
}

/** Every player's model, from the stats in the state (neutral when there are none) */
export function modelsFor(state: GameState): Map<string, OpponentModel> {
  return new Map(state.players.map(p => [p.id, modelOf(state.playerStats?.[p.id])]));
}
