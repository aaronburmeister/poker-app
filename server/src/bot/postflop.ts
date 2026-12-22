import type { Card, GameState, PlayerAction, PlayerState } from '@poker/shared';
import { raiseTo } from './actions';
import { hasDraw } from './draws';
import { estimateEquityVsCombos } from './equity';
import { modelsFor, NEUTRAL } from './opponentModel';
import type { PostflopProfile } from './profiles';
import { opponentCombos, readHand } from './reads';

/**
 * Decisions after the flop. Strength is Monte Carlo equity against each opponent's likely
 * range (see reads.ts), so a pair on the board isn't mistaken for top pair, draws count,
 * and more opponents mean less equity. Every call is priced against the pot odds, bluffs
 * only ever bet or raise, and whether to bluff is decided once per hand.
 *
 * Bots adjust to the players in the pot from their session stats: no bluffs and thinner
 * value bets against players who call everything (loose, passive and sticky), more bluffs against tight, passive
 * ones, and more traps against aggressive ones.
 */

/** Decided once per hand, so a bluff on the flop is followed through */
export interface HandPlan {
  /** Bet with air on each street when checked to */
  bluff: boolean;
  /** Bluff even with two opponents (never with three or more) */
  bluffMultiway: boolean;
  /** Bluff if everyone in the pot is tight and passive (folds too much), even without `bluff` */
  bluffVsTight: boolean;
}

export function rollPlan(profile: PostflopProfile): HandPlan {
  const roll = Math.random();
  return {
    bluff: roll < profile.bluff,
    bluffMultiway: Math.random() < 0.35,
    bluffVsTight: roll < Math.min(0.9, profile.bluff * 2.5),
  };
}

/** Someone who calls down this much more than a solid player won't fold to a bluff */
const CALLS_DOWN = 1.6;
/** Players this much tighter than solid, and no more aggressive, fold too often */
const TIGHT = 0.75;
/** Against a player this aggressive, let them bluff into a strong hand */
const AGGRESSIVE = 1.6;

export function decidePostflop(
  state: GameState, me: PlayerState, cards: Card[], profile: PostflopProfile, plan: HandPlan,
): PlayerAction {
  const board = state.communityCards;
  const opponents = state.players.filter(p => p.id !== me.id && (p.status === 'active' || p.status === 'all-in'));
  const toCall = Math.min(state.currentBet - me.bet, me.chips);
  if (opponents.length === 0) return toCall > 0 ? { type: 'CALL' } : { type: 'CHECK' };

  const models = modelsFor(state);
  const read = readHand(state, models);
  const ranges = opponents.map(o => opponentCombos(state, o.id, read, cards, models.get(o.id)));
  const them = opponents.map(o => models.get(o.id) ?? NEUTRAL);
  const mostCalling = Math.max(...them.map(m => m.callsDown));
  const allTight = them.every(m => m.loose <= TIGHT && m.aggression <= 1);
  const maniacInPot = them.some(m => m.aggression >= AGGRESSIVE);
  const equity = estimateEquityVsCombos(cards, board, ranges, 400);
  const n = opponents.length;
  const share = equity * (n + 1);

  const pot = state.players.reduce((s, p) => s + p.totalBetThisHand, 0);
  const river = board.length >= 5;
  const draw = hasDraw(cards, board);
  // Betting only makes sense if someone can still call it
  const someoneCanCall = opponents.some(o => o.status === 'active' && o.chips > 0);
  const mayRaise = state.canRaise && someoneCanCall && me.chips > toCall;
  const bet = () => raiseTo(me, state, pot * profile.betSize);

  // ── Checked to us ──────────────────────────────────────────────────────────
  if (toCall <= 0) {
    if (!mayRaise) return { type: 'CHECK' };
    // Bet thinner for value into players who call too much
    const valueLine = profile.valueBet + 0.1 * (n - 1) - Math.min(0.2, Math.max(0, 0.2 * (mostCalling - 1)));
    if (share >= valueLine) {
      const slowplay = profile.slowplay + (maniacInPot ? 0.2 : 0);
      if (share >= valueLine + 0.3 && Math.random() < slowplay) return { type: 'CHECK' };
      return bet();
    }
    const bluffable = n === 1 || (n === 2 && plan.bluffMultiway);
    if (bluffable && draw && Math.random() < profile.semiBluff) return bet();
    // Barrel the plan, but on the river check hands that might win a showdown. Never
    // bluff with nothing into someone who won't fold.
    const bluffing = allTight ? plan.bluffVsTight : plan.bluff;
    if (bluffable && bluffing && mostCalling < CALLS_DOWN && (!river || share < 0.6)) return bet();
    return { type: 'CHECK' };
  }

  // ── Facing a bet ───────────────────────────────────────────────────────────
  const price = toCall / (pot + toCall);
  // Nothing more to come once we're all-in, on the river, or against all-in players only
  const finalCall = river || toCall >= me.chips || !someoneCanCall;
  const realized = finalCall ? equity : equity * profile.realization;
  const reraise = () => raiseTo(me, state, state.currentBet * (read.streetRaises >= 2 ? 2.5 : 3));

  // Each re-raise on a street needs a stronger hand, so raising wars stop
  const raiseLine = profile.valueRaise + 0.15 * Math.max(0, read.streetRaises - 1);
  if (mayRaise && share >= raiseLine) {
    const slowplay = profile.slowplay + (maniacInPot ? 0.2 : 0);
    if (!river && Math.random() < slowplay) return { type: 'CALL' };
    return reraise();
  }
  // Semi-bluff raise: heads-up, a strong draw, against a single bet
  if (mayRaise && n === 1 && draw && plan.bluff && read.streetRaises === 1
      && Math.random() < profile.semiBluff * 0.5) {
    return reraise();
  }
  // Loose callers tighten toward the true price as a call risks more of their stack
  const commit = Math.min(1, toCall / Math.max(1, me.chips));
  const margin = profile.callMargin < 1
    ? profile.callMargin + (1 - profile.callMargin) * 0.6 * commit
    : profile.callMargin;
  return realized >= price * margin ? { type: 'CALL' } : { type: 'FOLD' };
}
