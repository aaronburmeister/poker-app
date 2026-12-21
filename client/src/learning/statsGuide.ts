import type { BotPersonalityId } from '@poker/shared';

/** Teaching content for the opponent stats (HUD) */

export const STATS_INTRO =
  'Every player leaves a trail. Over a session, these numbers show how someone really plays, ' +
  'whatever their reputation (or bot label) says. Reads appear after 15 hands; before that the ' +
  'numbers are mostly noise.';

export interface StatDefinition {
  name: string;
  full: string;
  text: string;
}

export const STAT_DEFINITIONS: StatDefinition[] = [
  {
    name: 'VPIP',
    full: 'Voluntarily put money in pot',
    text: 'How often a player calls or raises before the flop (posting a blind or checking the big blind ' +
      "doesn't count). The main measure of how loose someone is. A solid player plays about 20–25% of hands " +
      'at a 6-handed table, and more at shorter tables.',
  },
  {
    name: 'PFR',
    full: 'Preflop raise',
    text: 'How often they raise before the flop. Solid players raise most hands they play, so their PFR is ' +
      'close to their VPIP. A big gap between the two means they mostly call.',
  },
  {
    name: 'AF',
    full: 'Aggression factor',
    text: 'Bets and raises divided by calls after the flop. Below 1 is passive (mostly calling), 2–3 is ' +
      'aggressive, and much higher means they bet nearly everything.',
  },
  {
    name: 'WTSD',
    full: 'Went to showdown',
    text: "How often they reach showdown after seeing the flop. Around 25–30% is typical. Much higher means " +
      "they rarely fold once they've seen a flop: value bet them and don't bluff. Much lower means they give up " +
      'easily, so bluffs work better.',
  },
];

export const STYLE_SHORT: Record<BotPersonalityId, string> = {
  nit: 'Nit',
  tag: 'TAG',
  lag: 'LAG',
  calling_station: 'Station',
  maniac: 'Maniac',
};

export interface StyleAdvice {
  /** How it shows up in the numbers */
  spot: string;
  /** How to play against it */
  counter: string;
}

export const STYLE_GUIDE: Record<BotPersonalityId, StyleAdvice> = {
  nit: {
    spot: 'Low VPIP and low PFR: plays very few hands and rarely raises.',
    counter: 'Steal their blinds often. When they do bet or raise, believe them and fold your marginal hands.',
  },
  tag: {
    spot: 'Low VPIP, with PFR close to it: plays few hands, but raises the ones it plays.',
    counter: 'The toughest style. Avoid marginal spots against them, and respect their raises, especially from early position.',
  },
  lag: {
    spot: 'High VPIP and PFR, with frequent bets after the flop.',
    counter: 'Their range is wide: re-raise them with good hands, call down a little lighter, and let them bluff into your strong hands.',
  },
  calling_station: {
    spot: 'High VPIP but low PFR and AF, and a high WTSD: calls a lot, raises little, rarely folds.',
    counter: 'Value bet relentlessly, even with medium-strength hands. Never bluff: they will call.',
  },
  maniac: {
    spot: 'Very high VPIP with lots of raising and betting.',
    counter: 'Let them hang themselves: call down wider, check your strong hands to them, and avoid bluffing.',
  },
};

export const STYLE_COLOR: Record<BotPersonalityId, string> = {
  nit: '#94a3b8',
  tag: '#6ee7b7',
  lag: '#fbbf24',
  calling_station: '#93c5fd',
  maniac: '#f87171',
};

export function fmtPct(n: number | null): string {
  return n === null ? '–' : `${Math.round(n)}%`;
}

export function fmtAf(af: number | null): string {
  if (af === null) return '–';
  if (af === Infinity) return '∞';
  return af.toFixed(1);
}
