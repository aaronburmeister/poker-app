import type { BotPersonalityId, GameState, PlayerAction } from '@poker/shared';
import { decidePostflop, rollPlan, type HandPlan } from './bot/postflop';
import { decidePreflop } from './bot/preflop';
import { POSTFLOP_PROFILES, PREFLOP_PROFILES } from './bot/profiles';

/**
 * Bot decisions. Preflop play is range-based (bot/preflop.ts); after the flop, bots price
 * every decision with equity against what each opponent's betting represents
 * (bot/postflop.ts). One BotPlayer can serve every bot at a table.
 */
export class BotPlayer {
  /** Each bot's plan for the hand in progress */
  private plans = new Map<string, { hand: string; plan: HandPlan }>();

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
    const profile = POSTFLOP_PROFILES[personality];
    return decidePostflop(state, me, myCards, profile, this.planFor(state, botId, myCards, profile));
  }

  private planFor(state: GameState, botId: string, cards: GameState['communityCards'], profile: typeof POSTFLOP_PROFILES[BotPersonalityId]): HandPlan {
    const hand = `${state.gameNumber}:${state.handNumber}:${cards.map(c => c.rank + c.suit).join()}`;
    let entry = this.plans.get(botId);
    if (!entry || entry.hand !== hand) {
      entry = { hand, plan: rollPlan(profile) };
      this.plans.set(botId, entry);
    }
    return entry.plan;
  }
}
