import type { Position, RangeId } from '@poker/shared';

/**
 * Teaching content for the Position Guide, the seat badges' tooltips and the Odds
 * Assistant. Positions with the same advice share a section (UTG/UTG+1/UTG+2 → early).
 */

export type GuideId = 'EARLY' | 'MIDDLE' | 'CO' | 'BTN' | 'SB' | 'BB' | 'HU';

export interface GuideSection {
  id: GuideId;
  /** Tab label */
  label: string;
  /** Which seat badges this section covers */
  seats: string;
  headline: string;
  /** One sentence: tooltip and Odds Assistant */
  summary: string;
  tips: string[];
  /** Chart shown with this section */
  rangeId?: RangeId;
}

export const POSITION_INTRO = [
  'Acting after your opponents gives you information (you see what they do before you decide) ' +
  'and control (you decide how big the pot gets on each street). The same hand is worth more on ' +
  'the button than under the gun.',
  'Before the flop, the player to the left of the big blind acts first and the big blind acts last. ' +
  'On every street after that, the first remaining player left of the button acts first, and the ' +
  'button acts last.',
];

export const CHART_FOOTNOTE =
  'Charts are simplified ranges for a 6-handed table with deep stacks (about 100 big blinds), and ' +
  'they apply when everyone before you has folded. Real ranges mix some borderline hands; these ' +
  'round each hand to in or out. In tournaments, short stacks play tighter, closer to push-or-fold.';

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'EARLY',
    label: 'Early',
    seats: 'UTG, UTG+1, UTG+2',
    headline: 'Most players still to act',
    summary: 'Many players act after you, so open only strong hands (about 15%).',
    tips: [
      'With the most players still to act behind you, someone is most likely to have a better hand. ' +
      'Play the tightest range, about 15% of hands: good pairs, strong aces, KQ, and suited broadway cards.',
      'Avoid hands that play badly against a re-raise, like KJ offsuit or small suited connectors.',
      'At a full table (7–9 players), tighten further. Under the gun at 9-handed opens closer to 10–12%.',
    ],
    rangeId: 'UTG',
  },
  {
    id: 'MIDDLE',
    label: 'Middle',
    seats: 'LJ, HJ',
    headline: 'Loosen up slightly',
    summary: 'Fewer players are left behind you than in early position. Open about 20% of hands.',
    tips: [
      'Add smaller pairs, more suited kings and queens, and a few suited connectors: about 20% of hands.',
      'Watch the players behind you. An aggressive cutoff or button means you should stay closer to the early-position range.',
    ],
    rangeId: 'HJ',
  },
  {
    id: 'CO',
    label: 'Cutoff',
    seats: 'CO',
    headline: 'The second-best seat',
    summary: 'Only the button and blinds act after you. Open about a quarter of your hands.',
    tips: [
      'Open about 25–30% of hands when it folds to you.',
      "If the button folds, you'll have position on both blinds for the rest of the hand.",
      "Raising here also takes the button's position away: the blinds and button fold often against cutoff opens.",
    ],
    rangeId: 'CO',
  },
  {
    id: 'BTN',
    label: 'Button',
    seats: 'BTN',
    headline: 'The best seat at the table',
    summary: 'You act last after the flop in every hand. Open your widest range and use your position.',
    tips: [
      'When the action folds to you, open-raise the widest range at the table: around 40–45% of hands.',
      'Stealing the blinds pays by itself. Only two players are left to act, and both will be out of position against you.',
      'After the flop, bet when checked to, take free cards with draws, and check behind with medium-strength hands to keep the pot small.',
      'If someone has already raised, tighten up: re-raise strong hands and fold most weak ones. The chart only applies when everyone before you folded.',
    ],
    rangeId: 'BTN',
  },
  {
    id: 'SB',
    label: 'Small Blind',
    seats: 'SB',
    headline: 'The worst seat after the flop',
    summary: 'You act first on every street after the flop. Raise or fold, and avoid just completing.',
    tips: [
      "You've already put in half a bet, which makes calling tempting. Resist it: limping lets the big blind raise you, or see a cheap flop with position on you.",
      'Play raise-or-fold. If everyone folds to you, raise the chart range (around 35–40%) and fold the rest.',
      "Facing a raise, re-raise (3-bet) your strong hands instead of calling. Calling leaves you squeezed between the raiser and the big blind, and you'll play the pot out of position.",
    ],
    rangeId: 'SB',
  },
  {
    id: 'BB',
    label: 'Big Blind',
    seats: 'BB',
    headline: 'The best price, but a poor seat',
    summary: 'You close the action before the flop at a discount, but act first after it against everyone except the small blind.',
    tips: [
      'If nobody raised, check and see the flop for free. Never fold when you can check.',
      'Against one small raise, especially from the button or small blind, defend widely: calling a 2.5 BB open only needs about 27% equity. The chart shows a defending range against a late-position open.',
      "Against raises from early seats, or a raise with callers, tighten up. Those ranges are stronger, and you'll be out of position against several players.",
      'After the flop you act first, so check-raising is your main weapon.',
    ],
    rangeId: 'BB_DEFEND',
  },
  {
    id: 'HU',
    label: 'Heads-up',
    seats: 'BTN (also the SB) and BB',
    headline: 'Two players: everything is wider',
    summary: 'The button posts the small blind, acts first before the flop and last after it. Play most hands.',
    tips: [
      'On the button, raise most hands: around three quarters (see chart). Folding too often just gives away your small blind.',
      "In the big blind, defend widely. You're getting a good price, and your opponent's range is wide.",
      'Hand values change: any pair and most aces and kings are often the best hand heads-up.',
    ],
    rangeId: 'HU_BTN',
  },
];

export const GUIDE_BY_ID = Object.fromEntries(GUIDE_SECTIONS.map(s => [s.id, s])) as Record<GuideId, GuideSection>;

/** The guide section that covers a seat */
export function guideFor(position: Position, headsUp: boolean): GuideId {
  if (headsUp) return 'HU';
  switch (position) {
    case 'UTG': case 'UTG+1': case 'UTG+2': return 'EARLY';
    case 'LJ': case 'HJ': return 'MIDDLE';
    default: return position;
  }
}
