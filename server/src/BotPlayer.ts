import type { Card, GameState, PlayerAction } from '@poker/shared';
import type { BotPersonalityId } from '@poker/shared';
import { getBestHand } from './HandEvaluator';
import { decidePreflop } from './bot/preflop';
import { PREFLOP_PROFILES } from './bot/profiles';

// Post-flop: normalise hand rank (0–8) to 0–1
function postFlopStrength(holeCards: Card[], communityCards: Card[]): number {
  if (communityCards.length < 3) return 0.5;
  try {
    const { rank } = getBestHand([...holeCards, ...communityCards]);
    return rank / 8;
  } catch {
    return 0.5;
  }
}

// ── Personality profiles (after the flop; preflop lives in bot/profiles.ts) ────

interface BotPersonalityProfile {
  /** Strength below which the bot folds (or checks if no bet to call) */
  foldThreshold: number;
  /** Strength below which the bot only calls (if pot odds allow) */
  callThreshold: number;
  /** Strength below which the bot makes a small bet/call; above = raise big */
  raiseThreshold: number;
  /** Probability of adding a bluff bonus to effective strength */
  bluffRate: number;
  /** Pot fraction used when betting with a decent (non-premium) hand */
  betSizing: number;
  /** Pot fraction used when betting/raising with a strong hand */
  strongBetSizing: number;
  /**
   * Divides the required pot-odds equity for marginal calls at small bet sizes.
   * >1 = calls more liberally. Scales down to minPotOddsMultiplier as the call
   * approaches the full remaining stack, preventing stack-off with garbage hands.
   */
  potOddsMultiplier: number;
  /**
   * The potOddsMultiplier floor used when calling an amount equal to the full
   * remaining stack. Each personality retains a distinct all-in calling range:
   * Maniac ~35% equity, Calling Station ~42%, TAG ~50%, Nit needs 55%+.
   */
  minPotOddsMultiplier: number;
}

const PERSONALITY_PROFILES: Record<BotPersonalityId, BotPersonalityProfile> = {
  nit: {
    foldThreshold:        0.45,
    callThreshold:        0.75,
    raiseThreshold:       0.92,
    bluffRate:            0.02,
    betSizing:            0.35,
    strongBetSizing:      0.45,
    potOddsMultiplier:    0.5,
    minPotOddsMultiplier: 0.9,  // needs slightly better than pot odds even for an all-in
  },
  calling_station: {
    foldThreshold:        0.08,
    callThreshold:        0.25,
    raiseThreshold:       0.90,
    bluffRate:            0.03,
    betSizing:            0.35,
    strongBetSizing:      0.50,
    potOddsMultiplier:    8.0,
    minPotOddsMultiplier: 1.2,  // calls all-ins with ~42% equity (wider than normal)
  },
  tag: {
    foldThreshold:        0.30,
    callThreshold:        0.52,
    raiseThreshold:       0.65,
    bluffRate:            0.10,
    betSizing:            0.65,
    strongBetSizing:      0.85,
    potOddsMultiplier:    1.0,
    minPotOddsMultiplier: 1.0,  // strict pot odds at every stack depth
  },
  lag: {
    foldThreshold:        0.18,
    callThreshold:        0.38,
    raiseThreshold:       0.52,
    bluffRate:            0.22,
    betSizing:            0.80,
    strongBetSizing:      1.0,
    potOddsMultiplier:    1.8,
    minPotOddsMultiplier: 1.1,  // calls all-ins with ~45% equity
  },
  maniac: {
    foldThreshold:        0.05,
    callThreshold:        0.12,
    raiseThreshold:       0.25,
    bluffRate:            0.40,
    betSizing:            1.10,
    strongBetSizing:      1.50,
    potOddsMultiplier:    12.0,
    minPotOddsMultiplier: 1.4,  // calls all-ins with ~35% equity — wide but not suicidal
  },
};

// ── BotPlayer ─────────────────────────────────────────────────────────────────

export class BotPlayer {
  decide(state: GameState, botId: string, personality: BotPersonalityId = 'tag'): PlayerAction {
    const action = this.decideIgnoringRaiseRights(state, botId, personality);
    // An incomplete all-in raise may have closed the betting for this bot: call instead
    if (action.type === 'RAISE' && !state.canRaise) {
      const me = state.players.find(p => p.id === botId);
      return me && state.currentBet > me.bet ? { type: 'CALL' } : { type: 'CHECK' };
    }
    return action;
  }

  private decideIgnoringRaiseRights(state: GameState, botId: string, personality: BotPersonalityId): PlayerAction {
    const me = state.players.find(p => p.id === botId);
    if (!me) return { type: 'FOLD' };

    const myCards = me.cards.filter((c): c is NonNullable<typeof c> => c !== null);
    if (myCards.length < 2) return { type: 'CHECK' };

    if (state.phase === 'preflop') {
      return decidePreflop(state, me, myCards, PREFLOP_PROFILES[personality]);
    }

    const callAmount = state.currentBet - me.bet;
    const potSize = state.pots.reduce((s, p) => s + p.amount, 0);
    const potOdds = callAmount > 0 ? callAmount / (potSize + callAmount) : 0;

    const strength = postFlopStrength(myCards, state.communityCards);

    const profile = PERSONALITY_PROFILES[personality];
    const bluff = Math.random() < profile.bluffRate;
    const effectiveStrength = bluff ? Math.min(1, strength + 0.3) : strength;

    // How much of remaining chips this call would consume (0 = nothing, 1 = entire stack).
    // Used to scale down the potOddsMultiplier so bots don't stack off with garbage hands.
    const stackCommitRatio = me.chips > 0 ? Math.min(1, callAmount / me.chips) : 1;
    const adjustedPotOddsMultiplier =
      profile.minPotOddsMultiplier +
      (profile.potOddsMultiplier - profile.minPotOddsMultiplier) * (1 - stackCommitRatio);

    // Weak hand: fold if facing a bet, else check
    if (effectiveStrength < profile.foldThreshold) {
      return callAmount > 0 ? { type: 'FOLD' } : { type: 'CHECK' };
    }

    // Marginal hand: call only if pot odds are acceptable, scaled by stack commitment
    if (effectiveStrength < profile.callThreshold) {
      if (callAmount === 0) return { type: 'CHECK' };
      if (effectiveStrength > potOdds / adjustedPotOddsMultiplier) return { type: 'CALL' };
      return { type: 'FOLD' };
    }

    // Decent hand: bet small or call
    if (effectiveStrength < profile.raiseThreshold) {
      if (callAmount === 0) {
        if (Math.random() < 0.4 && potSize > 0) {
          const betAmount = Math.min(
            Math.max(state.minRaise, me.bet + Math.floor(potSize * profile.betSizing)),
            me.bet + me.chips,
          );
          if (betAmount > state.currentBet) return { type: 'RAISE', amount: betAmount };
        }
        return { type: 'CHECK' };
      }
      return { type: 'CALL' };
    }

    // Strong hand: raise or re-raise
    if (callAmount === 0) {
      if (me.chips > 0) {
        const betAmount = Math.min(
          Math.max(state.minRaise, me.bet + Math.floor(potSize * profile.strongBetSizing)),
          me.bet + me.chips,
        );
        if (betAmount > state.currentBet) return { type: 'RAISE', amount: betAmount };
      }
      return { type: 'CHECK' };
    }

    const raiseAmount = Math.max(
      state.minRaise,
      state.currentBet + Math.floor(potSize * profile.strongBetSizing),
    );
    const capped = Math.min(raiseAmount, me.bet + me.chips);
    if (capped > state.currentBet && capped >= state.minRaise) return { type: 'RAISE', amount: capped };
    return { type: 'CALL' };
  }
}
