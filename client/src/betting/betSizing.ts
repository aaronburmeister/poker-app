import type { GameState, PlayerState } from '@poker/shared';

/** What the size buttons need to know about the decision */
export interface SizingSpot {
  preflop: boolean;
  /** Highest bet this round, what a caller must match */
  currentBet: number;
  /** Smallest legal raise-to (or bet) total */
  minRaise: number;
  /** What you've already put in this round */
  myBet: number;
  /** Your bet plus your stack: the most you can raise to */
  allInTotal: number;
  /** Every chip in the middle, this round's bets included */
  pot: number;
  bigBlind: number;
  smallBlind: number;
  /** Players who called the big blind while nobody has raised */
  limpers: number;
}

export interface SizeOption {
  id: string;
  /** Button text, e.g. "3×" or "½" */
  label: string;
  /** Raise-to (or bet) total */
  amount: number;
  /** Tooltip, e.g. "3 big blinds" */
  hint: string;
}

export function sizingSpot(state: GameState, me: PlayerState): SizingSpot {
  const preflop = state.communityCards.length === 0;
  const limpers = preflop && state.currentBet === state.bigBlindAmount
    ? state.players.filter(p =>
        p.id !== me.id && !p.isBigBlind && p.status !== 'folded' && p.bet >= state.bigBlindAmount,
      ).length
    : 0;
  return {
    preflop,
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    myBet: me.bet,
    allInTotal: me.bet + me.chips,
    pot: state.pots.reduce((s, p) => s + p.amount, 0),
    bigBlind: state.bigBlindAmount,
    smallBlind: state.smallBlindAmount,
    limpers,
  };
}

const PREFLOP_MULTIPLES = [2.5, 3, 4];
const POT_FRACTIONS: { id: string; label: string; f: number; hint: string }[] = [
  { id: 'third', label: '⅓', f: 1 / 3, hint: 'a third of the pot' },
  { id: 'half', label: '½', f: 1 / 2, hint: 'half the pot' },
  { id: 'twothirds', label: '⅔', f: 2 / 3, hint: 'two thirds of the pot' },
  { id: 'pot', label: 'Pot', f: 1, hint: 'the size of the pot' },
];

/**
 * The standard sizes for this spot, as raise-to totals.
 * - Opening preflop: 2.5×, 3× or 4× the big blind, plus 1 BB per limper.
 * - Facing a preflop raise: 2.5×, 3× or 4× the raise.
 * - After the flop, a fraction of the pot. Facing a bet, that's a fraction of the pot
 *   after you call, on top of the call: a pot-sized raise.
 * Sizes are rounded to the small blind. One below the legal minimum becomes "Min", and
 * any that reach your whole stack are left to the All-in button. Duplicates are dropped.
 */
export function sizeOptions(spot: SizingSpot): SizeOption[] {
  const raw: SizeOption[] = [];
  if (spot.preflop && spot.currentBet <= spot.bigBlind) {
    const extra = spot.limpers * spot.bigBlind;
    const plus = spot.limpers > 0 ? `, plus 1 per limper` : '';
    for (const m of PREFLOP_MULTIPLES) {
      raw.push({ id: `${m}x`, label: `${m}×`, amount: m * spot.bigBlind + extra, hint: `${m} big blinds${plus}` });
    }
  } else if (spot.preflop) {
    for (const m of PREFLOP_MULTIPLES) {
      raw.push({ id: `${m}x`, label: `${m}×`, amount: m * spot.currentBet, hint: `${m} times the raise` });
    }
  } else {
    const call = spot.currentBet - spot.myBet;
    for (const { id, label, f, hint } of POT_FRACTIONS) {
      raw.push({ id, label, amount: spot.currentBet + f * (spot.pot + call), hint: spot.currentBet > 0 ? `raise by ${hint}, after calling` : `bet ${hint}` });
    }
  }

  const unit = Math.max(1, spot.smallBlind);
  const options: SizeOption[] = [];
  for (const o of raw) {
    let amount = Math.round(o.amount / unit) * unit;
    let { label, hint } = o;
    if (amount <= spot.minRaise) {
      amount = spot.minRaise;
      label = 'Min';
      hint = `the smallest legal ${spot.currentBet > 0 ? 'raise' : 'bet'}`;
    }
    if (amount >= spot.allInTotal) continue;
    if (options.some(x => x.amount === amount)) continue;
    options.push({ ...o, amount, label, hint });
  }
  return options;
}

/** The size picked to start with: 3× preflop, ⅔ pot after the flop, else the nearest below */
export function defaultSize(spot: SizingSpot, options: SizeOption[]): SizeOption | undefined {
  const preferred = spot.preflop ? '3x' : 'twothirds';
  const order = spot.preflop ? ['2.5x', '3x', '4x'] : ['third', 'half', 'twothirds', 'pot'];
  const limit = order.indexOf(preferred);
  for (let i = limit; i >= 0; i--) {
    const hit = options.find(o => o.id === order[i]);
    if (hit) return hit;
  }
  return options[0];
}

/** The sizes inside a suggested range, allowing for sizes being rounded to the small blind */
export function suggestedIds(options: SizeOption[], range: { min: number; max: number }, smallBlind: number): Set<string> {
  const slack = Math.max(1, smallBlind) / 2;
  return new Set(options.filter(o => o.amount >= range.min - slack && o.amount <= range.max + slack).map(o => o.id));
}

/** The middle of a suggested range, rounded like the other sizes and kept inside it */
export function middleOf(range: { min: number; max: number }, smallBlind: number): number {
  const unit = Math.max(1, smallBlind);
  const mid = Math.round((range.min + range.max) / 2 / unit) * unit;
  return Math.min(range.max, Math.max(range.min, mid));
}

/** A typed amount, made legal: between the minimum raise and all-in. Null when not a number. */
export function clampTyped(text: string, spot: SizingSpot): number | null {
  const n = Math.round(Number(text.replace(/[,\s]/g, '')));
  if (!text.trim() || !Number.isFinite(n)) return null;
  return Math.min(Math.max(n, spot.minRaise), spot.allInTotal);
}
