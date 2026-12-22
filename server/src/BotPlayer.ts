import type { BotDifficulty, BotPersonalityId, Card, GameState, PlayerAction } from '@poker/shared';
import { handKey } from '@poker/shared';
import { handPercentile } from './bot/handRanking';
import { decidePostflop, rollPlan, type HandPlan } from './bot/postflop';
import { decidePreflop } from './bot/preflop';
import { POSTFLOP_PROFILES, PREFLOP_PROFILES, type PostflopProfile } from './bot/profiles';
import { SKILLS } from './bot/skill';
import { thinkTime } from './bot/timing';

export interface BotDecision {
  action: PlayerAction;
  /** How long to take before acting, in milliseconds (see bot/timing.ts) */
  thinkMs: number;
}

/**
 * Bot decisions. Personality decides what a bot likes to play (bot/profiles.ts); difficulty
 * decides which skills it has (bot/skill.ts). Preflop play is range-based (bot/preflop.ts);
 * after the flop, bots price decisions with equity against what each opponent's betting
 * represents (bot/postflop.ts). One BotPlayer can serve every bot at a table.
 */
export class BotPlayer {
  /** Each bot's plan for the hand in progress */
  private plans = new Map<string, { hand: string; plan: HandPlan }>();

  decide(
    state: GameState, botId: string, personality: BotPersonalityId = 'tag', difficulty: BotDifficulty = 'hard',
  ): PlayerAction {
    return this.think(state, botId, personality, difficulty).action;
  }

  /** The decision, and how long the bot takes over it */
  think(
    state: GameState, botId: string, personality: BotPersonalityId = 'tag', difficulty: BotDifficulty = 'hard',
  ): BotDecision {
    const me = state.players.find(p => p.id === botId);
    const cards = me?.cards.filter((c): c is Card => c !== null) ?? [];
    if (!me || cards.length < 2) return { action: me ? { type: 'CHECK' } : { type: 'FOLD' }, thinkMs: 500 };

    const skill = SKILLS[difficulty];
    let action: PlayerAction;
    let strength: number;
    if (state.phase === 'preflop') {
      action = decidePreflop(state, me, cards, PREFLOP_PROFILES[personality], skill);
      strength = 1 - handPercentile(handKey(cards));
    } else {
      const profile = POSTFLOP_PROFILES[personality];
      const d = decidePostflop(state, me, cards, profile, this.planFor(state, botId, cards, profile), skill);
      action = d.action;
      strength = d.equity;
    }

    // An incomplete all-in raise may have closed the betting for this bot: call instead
    if (action.type === 'RAISE' && !state.canRaise) {
      action = state.currentBet > me.bet ? { type: 'CALL' } : { type: 'CHECK' };
    }
    return { action, thinkMs: thinkTime(state, me, action, strength, skill.tells) };
  }

  private planFor(state: GameState, botId: string, cards: Card[], profile: PostflopProfile): HandPlan {
    const hand = `${state.gameNumber}:${state.handNumber}:${cards.map(c => c.rank + c.suit).join()}`;
    let entry = this.plans.get(botId);
    if (!entry || entry.hand !== hand) {
      entry = { hand, plan: rollPlan(profile) };
      this.plans.set(botId, entry);
    }
    return entry.plan;
  }
}
