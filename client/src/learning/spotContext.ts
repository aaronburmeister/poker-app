import type { Card, GameState, PlayerState, Rank, Suit } from '@poker/shared';
import { flushDraw, openEnded, RANKS_HIGH_TO_LOW } from '@poker/shared';

/** What shapes a decision after the flop besides raw equity: stack depth, the board, and future bets */

const value = (r: Rank) => 14 - RANKS_HIGH_TO_LOW.indexOf(r);

// ── Position after the flop ─────────────────────────────────────────────────

export interface PostflopPosition {
  kind: 'in' | 'out' | 'middle';
  label: string;
  text: string;
}

/**
 * Whether you act before or after the players still in. Only players who can still bet
 * count: someone all-in never acts again. Null when that leaves nobody but you.
 */
export function postflopPosition(state: GameState, me: PlayerState): PostflopPosition | null {
  const n = state.players.length;
  const dealer = state.players.findIndex(p => p.isDealer);
  // First to act is left of the button; the button itself is last
  const turn = (p: PlayerState) => (state.players.indexOf(p) - dealer - 1 + n) % n;
  const rivals = state.players.filter(p => p.id !== me.id && p.status === 'active');
  if (rivals.length === 0 || dealer < 0) return null;
  const mine = turn(state.players.find(p => p.id === me.id)!);
  const after = rivals.filter(p => turn(p) > mine).length;
  const river = state.phase === 'river';
  if (after === 0) {
    return { kind: 'in', label: 'In position', text: river
      ? 'You act last, so you see what everyone does before you decide.'
      : 'You act last on every street from here, so you see what everyone does before you decide.' };
  }
  if (after === rivals.length) {
    return { kind: 'out', label: 'Out of position', text: river
      ? 'You act first, without knowing what the others will do.'
      : 'You act first on every street from here, so be more careful with middling hands.' };
  }
  return { kind: 'middle', label: 'In between',
    text: `${after} player${after === 1 ? '' : 's'} still in the hand act${after === 1 ? 's' : ''} after you on each street.` };
}

/**
 * Before the flop, once someone else has put chips in: the opening advice for your seat
 * no longer applies, so say that, and who will act first after the flop.
 */
export function preflopNote(state: GameState, me: PlayerState, raiserId: string | null, limpers: number): string | null {
  const raiser = state.players.find(p => p.id === raiserId);
  if (!raiser || raiser.id === me.id) {
    return limpers === 0 || me.isBigBlind ? null
      : `${limpers === 1 ? 'Someone has' : 'Others have'} limped, so the opening chart for your seat doesn't apply.`;
  }
  const already = `${raiser.name} has raised, so the opening chart for your seat doesn't apply.`;
  if (raiser.status !== 'active') return already;
  const n = state.players.length;
  const dealer = state.players.findIndex(p => p.isDealer);
  const turn = (p: PlayerState) => (state.players.findIndex(x => x.id === p.id) - dealer - 1 + n) % n;
  return `${already} After the flop you act ${turn(me) > turn(raiser)
    ? 'after them, which helps you.' : 'before them, so be more careful.'}`;
}

// ── Naming your hand ─────────────────────────────────────────────────────────

const RANK_WORD: Record<number, string> = { 14: 'Ace', 13: 'King', 12: 'Queen', 11: 'Jack' };
export const rankWord = (v: number) => RANK_WORD[v] ?? String(v);

function straightTop(ranks: Set<number>): number {
  for (let top = 14; top >= 5; top--) {
    if ([0, 1, 2, 3, 4].every(i => ranks.has(top - i) || (top - i === 1 && ranks.has(14)))) return top;
  }
  return 0;
}

/** The draws your own cards are part of: "Flush draw", "Gutshot straight draw", … */
export function drawNames(hole: Card[], board: Card[]): string[] {
  if (board.length < 3 || board.length >= 5) return [];
  const names: string[] = [];
  if (flushDraw(hole, board)) names.push('flush draw');
  const there = new Set(board.map(c => value(c.rank)));
  const all = new Set([...there, ...hole.map(c => value(c.rank))]);
  if (straightTop(all) === 0) {
    // Ranks that would give you a straight the board wouldn't give everyone
    let completing = 0;
    for (let v = 2; v <= 14; v++) {
      if (straightTop(new Set([...all, v])) > straightTop(new Set([...there, v]))) completing++;
    }
    if (openEnded(hole, board)) names.push('open-ended straight draw');
    else if (completing >= 2) names.push('double gutshot straight draw');
    else if (completing === 1) names.push('gutshot straight draw');
  }
  return names;
}

/** With no pair, name your hand by your own highest card: the board's cards are everyone's */
export function noPairName(hole: Card[], board: Card[]): { name: string; note: string | null } {
  const mine = Math.max(...hole.map(c => value(c.rank)));
  const top = Math.max(...board.map(c => value(c.rank)));
  return {
    name: `${rankWord(mine)} high`,
    note: top > mine ? `The ${rankWord(top)} is on the board, so it counts for everyone` : null,
  };
}

// ── Stack-to-pot ratio ───────────────────────────────────────────────────────

export type SprBand = 'low' | 'medium' | 'high';

/**
 * Effective stack ÷ pot, both as they were when this street began, so it doesn't move
 * while the street is being bet. The effective stack is the most that can go in between
 * you and one opponent: the smaller of the two stacks.
 */
export function stackToPot(me: PlayerState, opponents: PlayerState[], pot: number): number {
  const streetBets = me.bet + opponents.reduce((s, p) => s + p.bet, 0);
  const theirs = Math.max(0, ...opponents.map(p => p.chips + p.bet));
  return Math.min(me.chips + me.bet, theirs) / Math.max(1, pot - streetBets);
}

export function sprBand(spr: number): SprBand {
  return spr <= 3 ? 'low' : spr <= 7 ? 'medium' : 'high';
}

// ── Board texture ────────────────────────────────────────────────────────────

export interface BoardTexture {
  /** How many draws and strong hands the board allows */
  kind: 'dry' | 'medium' | 'wet';
  paired: boolean;
  /** Most cards of one suit */
  suited: number;
  /** "two hearts, connected" */
  features: string;
}

const COUNT = ['', '', 'two', 'three', 'four', 'five'];

export function boardTexture(board: Card[]): BoardTexture | null {
  if (board.length < 3) return null;
  const river = board.length === 5;
  const suits = new Map<Suit, number>();
  for (const c of board) suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1);
  const [suit, suited] = [...suits].sort((a, b) => b[1] - a[1])[0];

  const ranks = new Set(board.map(c => value(c.rank)));
  const paired = ranks.size < board.length;
  if (ranks.has(14)) ranks.add(1); // the ace also plays low
  // Most board cards inside any five in a row: three means a straight is already possible
  let run = 0;
  let close = false;
  for (let low = 1; low <= 10; low++) {
    run = Math.max(run, [0, 1, 2, 3, 4].filter(i => ranks.has(low + i)).length);
  }
  // Two cards within two ranks of each other, the top one 6 or higher, leave open-ended draws
  for (const r of ranks) if (r >= 6 && r <= 13 && (ranks.has(r - 1) || ranks.has(r - 2))) close = true;

  const flushPart = suited >= 3 ? 2 : suited === 2 && !river ? 1 : 0;
  const straightPart = run >= 3 ? 2 : close && !river ? 1 : 0;
  const score = flushPart + straightPart;

  const features: string[] = [];
  if (flushPart) features.push(`${COUNT[suited]} ${suit}`);
  if (run >= 3) features.push('straight possible');
  else if (straightPart) features.push('cards close together');
  if (paired) features.push('paired');
  return {
    kind: score >= 2 ? 'wet' : score === 1 ? 'medium' : 'dry',
    paired, suited,
    features: features.length ? features.join(', ') : river ? 'few strong hands possible' : 'few draws',
  };
}

// ── Implied odds ─────────────────────────────────────────────────────────────

export interface ImpliedOdds {
  /** Chips you must win on later streets, when you win, for the call to break even (0 = the price is already right) */
  needMore: number;
  /** The most you could still win from one opponent after calling */
  behind: number;
  /** Whether winning that much more is realistic */
  realistic: boolean;
}

/**
 * Break-even: equity × (pot + extra) = (1 − equity) × call, so
 * extra = call ÷ equity − (pot + call).
 */
export function impliedOdds(
  equityPct: number, callAmount: number, potAfterCall: number, behind: number, secondBest: boolean,
): ImpliedOdds {
  if (callAmount <= 0 || equityPct <= 0) return { needMore: 0, behind, realistic: callAmount <= 0 };
  const needMore = Math.max(0, Math.round(callAmount / (equityPct / 100) - potAfterCall));
  // You won't get paid every time: count on about a third of the stack, and no more than
  // one half-pot bet. Half that when your draw can hit and still lose.
  const discount = secondBest ? 0.5 : 1;
  const expect = Math.min(behind * 0.35, potAfterCall * 0.5) * discount;
  return { needMore, behind, realistic: needMore <= expect };
}

/** Why a strong draw can hit and still lose, or null if it's drawing to a hand near the best */
export function secondBestRisk(hole: Card[], board: Card[]): string | null {
  if (board.length < 3 || board.length >= 5) return null;
  if (flushDraw(hole, board)) {
    for (const suit of new Set(hole.map(c => c.suit))) {
      const mine = hole.filter(c => c.suit === suit).map(c => value(c.rank));
      const there = board.filter(c => c.suit === suit).map(c => value(c.rank));
      if (mine.length + there.length !== 4) continue;
      const top = Math.max(...mine);
      const higher = 14 - top - there.filter(v => v > top).length;
      if (higher >= 3) return `${higher} higher ${suit} are still out there, so your flush could lose to a bigger one`;
    }
    return null;
  }
  if (openEnded(hole, board) && (boardTexture(board)?.suited ?? 0) >= 3) {
    return 'the board already allows a flush, so your straight could lose to one';
  }
  return null;
}
