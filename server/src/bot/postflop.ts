import type { Card, GameState, PlayerAction, PlayerState } from '@poker/shared';
import { raiseTo } from './actions';
import { hasDraw } from './draws';
import { estimateEquityVsCombos } from './equity';
import { modelsFor, NEUTRAL, type OpponentModel } from './opponentModel';
import type { PostflopProfile } from './profiles';
import { SKILLS, type Skill } from './skill';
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
  /** Keep bluffing even when the next bet plays for the whole stack; most bluffs stop there */
  bluffForStack: boolean;
}

export function rollPlan(profile: PostflopProfile): HandPlan {
  const roll = Math.random();
  return {
    bluff: roll < profile.bluff,
    bluffMultiway: Math.random() < 0.35,
    bluffVsTight: roll < Math.min(0.9, profile.bluff * 2.5),
    bluffForStack: Math.random() < 0.3,
  };
}

/** Someone who calls down this much more than a solid player won't fold to a bluff */
const CALLS_DOWN = 1.6;
/** Players this much tighter than solid, and no more aggressive, fold too often */
const TIGHT = 0.75;
/** Against a player this aggressive, let them bluff into a strong hand */
const AGGRESSIVE = 1.6;

/** A bet of at least this share of the stacks still behind is playing for all of them */
const BIG_BET_SHARE = 0.4;
/** How much stronger than an ordinary value bet a hand must be to play for stacks */
const STACK_MARGIN = 0.35;
/** The smaller bet used instead, as a share of the pot */
const CONTROL_BET = 0.4;

/** A decision, plus how strong the bot thought its hand was (0–1 equity), for timing */
export interface PostflopDecision {
  action: PlayerAction;
  equity: number;
}

export function decidePostflop(
  state: GameState, me: PlayerState, cards: Card[], profile: PostflopProfile, plan: HandPlan,
  skill: Skill = SKILLS.hard,
): PostflopDecision {
  const board = state.communityCards;
  const opponents = state.players.filter(p => p.id !== me.id && (p.status === 'active' || p.status === 'all-in'));
  const toCall = Math.min(state.currentBet - me.bet, me.chips);
  if (opponents.length === 0) return { action: toCall > 0 ? { type: 'CALL' } : { type: 'CHECK' }, equity: 1 };

  const models = skill.readsHud ? modelsFor(state) : new Map<string, OpponentModel>();
  const read = readHand(state, models);
  // A bot that doesn't read bet sizes knows a bet means strength, but reads every bet as a
  // standard two-thirds of the pot, whether it was a min-bet or an overbet
  if (!skill.readsBetSizes) {
    for (const list of read.actions.values()) for (const action of list) action.sizeOfPot = 0.66;
  }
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
  // Would our usual bet play for stacks? With less than half the pot behind, there's too
  // little left to protect, so just bet. Only what an opponent can match is at risk.
  const behind = Math.min(me.chips, Math.max(...opponents.map(o => o.chips)));
  const forStacks = behind > pot * 0.5 && pot * profile.betSize >= behind * BIG_BET_SHARE;
  /** With a hand worth betting but not worth the whole stack: keep the pot smaller */
  const controlBet = () => raiseTo(me, state, pot * Math.min(profile.betSize, CONTROL_BET));
  // A bot that doesn't plan its bluffs decides afresh at every decision, and gives up at random
  const wantsBluff = (planned: boolean) => (skill.plansBluffs ? planned : Math.random() < profile.bluff);
  const slowplay = profile.slowplay + (maniacInPot ? 0.2 : 0);

  return { action: toCall <= 0 ? checkedTo() : facingBet(), equity };

  function checkedTo(): PlayerAction {
    if (!mayRaise) return { type: 'CHECK' };
    // Bet thinner for value into players who call too much
    const valueLine = profile.valueBet + 0.1 * (n - 1) - Math.min(0.2, Math.max(0, 0.2 * (mostCalling - 1)));
    if (share >= valueLine) {
      if (share >= valueLine + 0.3 && Math.random() < slowplay) return { type: 'CHECK' };
      return forStacks && share < valueLine + STACK_MARGIN ? controlBet() : bet();
    }
    const bluffable = n === 1 || (n === 2 && plan.bluffMultiway);
    if (bluffable && draw && Math.random() < profile.semiBluff) {
      return forStacks && !plan.bluffForStack ? controlBet() : bet();
    }
    // Barrel the plan, but on the river check hands that might win a showdown. Never
    // bluff with nothing into someone who won't fold, and rarely for the whole stack.
    const bluffing = wantsBluff(allTight ? plan.bluffVsTight : plan.bluff);
    if (bluffable && bluffing && mostCalling < CALLS_DOWN && (!river || share < 0.6)
        && (!forStacks || plan.bluffForStack)) return bet();
    return { type: 'CHECK' };
  }

  function facingBet(): PlayerAction {
    const price = toCall / (pot + toCall);
    // Nothing more to come once we're all-in, on the river, or against all-in players only
    const finalCall = river || toCall >= me.chips || !someoneCanCall;
    // A bot that doesn't price calls counts its full equity
    const realized = finalCall || !skill.pricesCalls ? equity : equity * profile.realization;
    const reraise = () => raiseTo(me, state, state.currentBet * (read.streetRaises >= 2 ? 2.5 : 3));

    // Each re-raise on a street needs a stronger hand, so raising wars stop
    const raiseLine = profile.valueRaise + 0.15 * Math.max(0, read.streetRaises - 1);
    if (mayRaise && share >= raiseLine) {
      if (!river && Math.random() < slowplay) return { type: 'CALL' };
      return reraise();
    }
    // Semi-bluff raise: heads-up, a strong draw, against a single bet
    if (mayRaise && n === 1 && draw && wantsBluff(plan.bluff) && read.streetRaises === 1
        && Math.random() < profile.semiBluff * 0.5) {
      return reraise();
    }
    // …and one that doesn't price calls chases any draw for up to a pot-sized bet
    if (!skill.pricesCalls && draw && toCall <= pot) return { type: 'CALL' };
    // Loose callers tighten toward the true price as a call risks more of their stack
    const commit = Math.min(1, toCall / Math.max(1, me.chips));
    const margin = profile.callMargin < 1
      ? profile.callMargin + (1 - profile.callMargin) * 0.6 * commit
      : profile.callMargin;
    return realized >= price * margin ? { type: 'CALL' } : { type: 'FOLD' };
  }
}
