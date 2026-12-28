import type { GuideId } from './positionGuide';
import { GUIDE_BY_ID, guideFor } from './positionGuide';
import type { SpotAnalysis } from './advisor';
import { sprBand } from './spotContext';

/** The built-in answer to "Why?": the ideas behind the advice, with this hand's numbers */

export type ConceptId = 'position' | 'range' | 'equity' | 'potOdds' | 'implied' | 'reverse' | 'spr' | 'texture' | 'value';

export interface WhyPoint {
  concept: ConceptId;
  text: string;
  /** A Position Guide section that says more */
  guide?: GuideId;
}

/** Glossary: each idea in plain words */
export const CONCEPTS: Record<ConceptId, { title: string; meaning: string }> = {
  position: {
    title: 'Position',
    meaning: 'When you act compared with everyone else. Acting later means you see what others do first, so you can play more hands.',
  },
  range: {
    title: 'Their likely hands',
    meaning: "A player's range is every hand they would play the way they have. You can't know their exact cards, but each bet, raise and call rules some out.",
  },
  equity: {
    title: 'Equity',
    meaning: 'Your share of the pot on average: how often you would win if all the cards were dealt out now. The assistant deals thousands of random finishes against their likely hands.',
  },
  potOdds: {
    title: 'Pot odds',
    meaning: 'The price of a call: what you pay ÷ the pot after you pay it. If you win more often than that, calling makes money.',
  },
  implied: {
    title: 'Implied odds',
    meaning: 'Chips you can win on later streets when you hit. They can make up for a price that is slightly too high now, but only if there are enough chips left to win.',
  },
  reverse: {
    title: 'Reverse implied odds',
    meaning: 'The opposite danger: you hit your hand, put more chips in, and lose to a better one.',
  },
  spr: {
    title: 'Stack-to-pot ratio (SPR)',
    meaning: 'The smaller stack ÷ the pot. With a low SPR (3 or less), one good pair is often enough to play for everything. With a high SPR (over 7), big pots usually need two pair or better.',
  },
  texture: {
    title: 'Board texture',
    meaning: 'A dry board has few draws, so hands rarely change: small bets do the job. A wet board has many draws, so bet bigger to make them pay.',
  },
  value: {
    title: 'Value betting',
    meaning: 'Betting because worse hands will call. What counts is how you do against the hands that call, since the weakest ones fold.',
  },
};

const fmt = (n: number) => Math.round(n).toLocaleString();
const pct = (n: number) => `${Math.round(n)}%`;

/** What the equity number means here: a win chance, unless pots are split or layered */
const share = (a: Pick<SpotAnalysis, 'equityPct' | 'splitPct' | 'hasSidePots'>) =>
  a.hasSidePots ? `Your share averages about ${pct(a.equityPct)} across the main pot and side pots`
    : a.splitPct >= 10 ? `Your share averages about ${pct(a.equityPct)}, counting split pots`
    : `You win about ${pct(a.equityPct)} of the time`;

export function explainSpot(a: Omit<SpotAnalysis, 'recommendation'>, action: string): WhyPoint[] {
  const points: WhyPoint[] = [];
  const add = (concept: ConceptId, text: string, guide?: GuideId) => points.push({ concept, text, guide });
  const facingBet = a.callAmount > 0;
  const aggressive = action === 'RAISE' || action === 'BET';

  if (a.isPreflop && a.position) {
    const id = guideFor(a.position, a.headsUp);
    const chart = a.chartCheck
      ? ` ${a.myHandKey} is ${a.inChart ? '' : 'not '}in the chart for this spot.` : '';
    add('position', (a.preflopNote ?? GUIDE_BY_ID[id].summary) + chart, id);
  }

  if (a.postflopPosition) add('position', `${a.postflopPosition.label}. ${a.postflopPosition.text}`);

  const shown = a.opponents.filter(o => o.story);
  if (shown.length > 0) {
    add('range', shown.map(o =>
      `${o.name} ${o.story}: that leaves ${o.share < 0.01 ? 'under 1%' : `about ${pct(o.share * 100)}`} of hands.`).join(' '));
  }

  // First to open, the choice is raise or fold, so the price of a call isn't the point. The
  // same goes for a raise: it can also win the pot at once.
  const opening = a.isPreflop && facingBet && a.betLevel === 0 && a.numLimpers === 0;
  const priceMatters = !opening && !(aggressive && a.equityPct < a.potOddsPct);
  if (opening && action === 'RAISE') {
    add('equity', `You don't need to win most showdowns to raise here: often everyone folds and you take the blinds. ` +
      `If all the hands were played to the end, you'd win about ${pct(a.equityPct)}.`);
  } else if (facingBet && priceMatters) {
    add('potOdds', `You pay ${fmt(a.callAmount)} for a pot of ${fmt(a.potAfterCall)} after your call: ` +
      `${fmt(a.callAmount)} ÷ ${fmt(a.potAfterCall)} = ${pct(a.potOddsPct)}. ${share(a)}, ` +
      (Math.abs(a.equityPct - a.potOddsPct) < 2 ? 'so it is close.'
        : a.equityPct > a.potOddsPct ? 'which is more than you need.' : 'which is less than you need.'));
  } else if (!facingBet) {
    const fair = 100 / (a.numOpponents + 1);
    add('equity', `${share(a)}. An even share against ${a.numOpponents} ` +
      `opponent${a.numOpponents === 1 ? '' : 's'} would be ${pct(fair)}.`);
  }

  if (!a.isPreflop && (aggressive || action === 'CHECK') && a.canRaise) {
    add('value', aggressive
      ? `Against only the hands that would call, you still win about ${pct(a.calledEquityPct)}.`
      : `Against only the hands that would call a bet, you win about ${pct(a.calledEquityPct)}, ${a.calledEquityPct >= a.calledFairPct
        ? 'so a bet would gain little.' : 'so betting would mostly get called by better hands.'}`);
  }

  if (a.implied && a.implied.needMore > 0) {
    add('implied', `The price is a little too high on its own. To break even you need to win about ${fmt(a.implied.needMore)} more ` +
      `on later streets when you win; the effective stack behind is ${fmt(a.implied.behind)}. ` +
      (a.implied.realistic ? 'That is realistic.' : 'That is too much to count on.'));
  }
  if (a.secondBest) add('reverse', `Careful when you hit: ${a.secondBest}.`);
  else if (a.preflopStrength?.impliedOddsProfile === 'dominated' && facingBet) {
    add('reverse', `When ${a.myHandKey} makes a pair, someone calling you often has the same pair with a better kicker.`);
  }

  if (a.spr !== null && a.canRaise) {
    const band = sprBand(a.spr);
    const deep = a.postflopInfo?.isPlayingBoard ? 'but everyone shares this hand, so there is no reason to build the pot.'
      : !a.onePair ? 'start building the pot now, because it takes several bets to get the stacks in.'
      : a.strongDraw ? 'there is plenty left to win if your draw comes in.'
      : 'with one pair or less, avoid building a huge pot.';
    add('spr', `The effective stack is ${a.spr < 10 ? a.spr.toFixed(1) : Math.round(a.spr)}× the pot. ` + (band === 'low'
      ? 'That is low: with top pair or better, you can usually play for all of it.'
      : band === 'medium' ? 'That is medium: play strong hands fast, but think twice about going all-in with one pair.'
      : `That is high: ${deep}`));
  }
  if (a.texture) {
    const t = a.texture;
    add('texture', `This board is ${t.kind === 'medium' ? 'in between' : t.kind} (${t.features}). ` + (a.onRiver
      ? 'No more cards are coming, so think about which finished hands beat you.'
      : t.kind === 'wet' ? 'Many new cards change who is ahead, so strong hands should bet big now.'
      : t.kind === 'medium' ? 'Some draws are possible, so a middling bet size works.'
      : 'Few new cards change who is ahead, so there is no need to bet big to charge draws.'));
  }
  return points;
}
