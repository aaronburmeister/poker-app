import type { BotDifficulty } from '@poker/shared';

/**
 * What a bot knows how to do, by difficulty. Personality decides *what* a bot likes to
 * play; skill decides how well it plays it. Each level adds real skills rather than random
 * blunders, so a learner can see what separates a beginner from a strong player.
 */
export interface Skill {
  /** Opens wider in late position and tighter early (otherwise a middle-seat chart everywhere) */
  positionAware: boolean;
  /** Reads bet sizes: a big bet or raise represents a stronger range */
  readsBetSizes: boolean;
  /** Prices calls with pot odds; otherwise chases any draw for up to a pot-sized bet */
  pricesCalls: boolean;
  /** Pushes or folds when short-stacked */
  pushFold: boolean;
  /** Decides once per hand whether to bluff and follows through; otherwise rolls each street */
  plansBluffs: boolean;
  /** Adjusts to each opponent's session stats (see opponentModel.ts) */
  readsHud: boolean;
  /** How far range widths wander from decision to decision (±share): mixing, or mistakes */
  fuzz: number;
  /** 0–1: how much thinking time gives away hand strength (1 = a reliable tell) */
  tells: number;
}

export const SKILLS: Record<BotDifficulty, Skill> = {
  easy: {
    positionAware: false, readsBetSizes: false, pricesCalls: false, pushFold: false,
    plansBluffs: false, readsHud: false, fuzz: 0.3, tells: 1,
  },
  medium: {
    positionAware: true, readsBetSizes: true, pricesCalls: true, pushFold: true,
    plansBluffs: true, readsHud: false, fuzz: 0.15, tells: 0.5,
  },
  hard: {
    positionAware: true, readsBetSizes: true, pricesCalls: true, pushFold: true,
    plansBluffs: true, readsHud: true, fuzz: 0.1, tells: 0,
  },
};
