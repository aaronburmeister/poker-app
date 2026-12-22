import type { Card, GameState, PlayerAction, PlayerState, Position } from '@poker/shared';
import { handKey, openingRangeFor, rangeFraction, REFERENCE_RANGES } from '@poker/shared';
import { preflopEquity } from './equity';
import { inTop, topRange } from './handRanking';
import type { PreflopProfile } from './profiles';

/**
 * Preflop decisions from ranges. Every choice is "is my hand in the top X% for this
 * spot?", where X starts from the personality and narrows with the price, the number of
 * players in, and how many raises came before. Calls that risk a big part of the stack
 * are priced with Monte Carlo equity against the range the raise represents.
 */

/** At or below this many big blinds (effective), play push-or-fold */
export const SHORT_STACK_BB = 15;
/** A call that costs at least this share of the remaining stack is priced with equity */
const BIG_CALL_SHARE = 0.25;
/** A raise that would put in at least this share of the stack goes all-in instead */
const COMMIT_SHARE = 0.4;

export interface PreflopSpot {
  /** Raises so far: 0 unopened (or limped), 1 an open raise, 2 a 3-bet, … */
  raises: number;
  /** Players who limped before any raise */
  limpers: number;
  lastRaiserId?: string;
  /** What the last raise made the bet */
  lastRaiseTo: number;
  /** The pot just before the last raise (blinds included) */
  potBeforeLastRaise: number;
  /** Who has called the last raise */
  callersSinceRaise: string[];
  /** Everything in the pot now, bets on this street included */
  pot: number;
}

/** Replay this hand's preflop actions from the log */
export function readPreflop(state: GameState): PreflopSpot {
  const put = new Map<string, number>();
  const potNow = () => [...put.values()].reduce((s, v) => s + v, 0);
  const spot: PreflopSpot = {
    raises: 0, limpers: 0, lastRaiseTo: state.bigBlindAmount,
    potBeforeLastRaise: 0, callersSinceRaise: [], pot: 0,
  };
  let level = 0;

  for (const e of state.handLog) {
    if (e.street !== 'preflop' || !e.playerId) continue;
    const id = e.playerId;
    const amount = e.amount ?? 0;
    switch (e.actionText) {
      case 'posts small blind':
      case 'posts big blind':
        put.set(id, amount);
        level = Math.max(level, amount);
        break;
      case 'calls':
        put.set(id, (put.get(id) ?? 0) + amount);
        if (spot.raises === 0) spot.limpers++;
        else spot.callersSinceRaise.push(id);
        break;
      case 'bets':
      case 'raises to':
      case 'goes all-in for':
        if (amount > level) {
          spot.potBeforeLastRaise = potNow();
          spot.raises++;
          spot.lastRaiserId = id;
          spot.lastRaiseTo = amount;
          spot.callersSinceRaise = [];
          level = amount;
        } else if (spot.raises === 0) {
          spot.limpers++;
        } else {
          spot.callersSinceRaise.push(id);
        }
        put.set(id, amount);
        break;
    }
  }
  spot.pot = state.players.reduce((s, p) => s + p.totalBetThisHand, 0);
  return spot;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

const widthCache = new Map<string, number>();

/** Share of hands the Position Guide opens from a seat (the big blind gets a stand-in) */
export function seatWidth(position: Position | undefined, headsUp: boolean): number {
  const cacheKey = `${position}:${headsUp}`;
  let w = widthCache.get(cacheKey);
  if (w === undefined) {
    const chart = position ? openingRangeFor(position, headsUp) : null;
    w = rangeFraction((chart ?? (headsUp ? REFERENCE_RANGES.BB_DEFEND : REFERENCE_RANGES.CO)).hands);
    widthCache.set(cacheKey, w);
  }
  return w;
}

/**
 * A raise this big relative to the pot narrows (or, if small, widens) the range it
 * represents. 2 × the pot is the norm: 2.5–3 BB into the blinds, a 3× 3-bet, a 2.3× 4-bet.
 */
function sizeFactor(spot: PreflopSpot): number {
  const ratio = spot.lastRaiseTo / Math.max(1, spot.potBeforeLastRaise);
  return clamp(Math.sqrt(2 / ratio), 0.35, 1.2);
}

/** The share of hands the last raiser is assumed to hold */
function raiserWidth(state: GameState, spot: PreflopSpot, headsUp: boolean): number {
  const raiser = state.players.find(p => p.id === spot.lastRaiserId);
  const base = spot.raises === 1 ? seatWidth(raiser?.position, headsUp)
    : spot.raises === 2 ? 0.08
    : spot.raises === 3 ? 0.04
    : 0.025;
  let size = sizeFactor(spot);
  // Shoving a short stack is routine, not a sign of a monster
  if (raiser?.status === 'all-in' && spot.lastRaiseTo <= SHORT_STACK_BB * state.bigBlindAmount) {
    size = Math.max(size, 0.8);
  }
  return clamp(base * size, 0.02, 1);
}

function allIn(me: PlayerState, state: GameState): PlayerAction {
  const total = me.bet + me.chips;
  if (total <= state.currentBet) return { type: 'CALL' };
  return { type: 'RAISE', amount: total };
}

/** Raise so the bet becomes about `target`, but at least a legal raise; all-in when committing */
function raiseTo(me: PlayerState, state: GameState, target: number): PlayerAction {
  const total = me.bet + me.chips;
  if (total <= state.currentBet) return { type: 'CALL' };
  const bb = state.bigBlindAmount;
  let amount = Math.max(state.minRaise, Math.round(target / bb * 2) * bb / 2);
  if (amount >= total * COMMIT_SHARE) amount = total;
  return { type: 'RAISE', amount: Math.min(amount, total) };
}

/** The usual open size for a seat, in big blinds */
function openSizeBB(position: Position | undefined, headsUp: boolean): number {
  if (headsUp || position === 'CO' || position === 'BTN') return 2.5;
  return 3;
}

/** Natural mixing at the edges of a range: widths wobble ±10% from decision to decision */
function wobble(width: number): number {
  return width * (0.9 + 0.2 * Math.random());
}

export function decidePreflop(
  state: GameState, me: PlayerState, cards: Card[], profile: PreflopProfile,
): PlayerAction {
  const key = handKey(cards);
  const bb = state.bigBlindAmount;
  const spot = readPreflop(state);
  const headsUp = state.players.filter(p => p.status !== 'sitting-out').length === 2;
  const callAmount = state.currentBet - me.bet;
  const free = callAmount <= 0;

  const opponents = state.players.filter(p => p.id !== me.id && (p.status === 'active' || p.status === 'all-in'));
  const biggestOther = Math.max(0, ...opponents.map(p => p.chips + p.bet));
  const effectiveBB = Math.min(me.chips + me.bet, biggestOther) / bb;
  const short = effectiveBB <= SHORT_STACK_BB;

  const chart = seatWidth(me.position, headsUp) * profile.openScale;
  const raiseWidth = wobble(Math.min(profile.openRaiseCap, chart));
  const playWidth = wobble(Math.max(chart, profile.limpWidth));

  // ── Nobody has raised ──────────────────────────────────────────────────────
  if (spot.raises === 0) {
    if (short) {
      // Push or fold: the shorter the stack, the wider the shove
      const push = Math.min(1, raiseWidth * Math.sqrt(SHORT_STACK_BB / Math.max(effectiveBB, 2)) * 0.75);
      if (inTop(key, push)) return allIn(me, state);
      if (free) return { type: 'CHECK' };
      // Only passive styles limp a short stack; everyone else shoves or folds
      const passive = profile.openRaiseCap < 0.5;
      return passive && profile.limpWidth > 0 && inTop(key, playWidth) ? { type: 'CALL' } : { type: 'FOLD' };
    }
    const size = openSizeBB(me.position, headsUp) * profile.sizeScale;
    if (spot.limpers === 0) {
      if (inTop(key, raiseWidth)) return raiseTo(me, state, size * bb);
      if (free) return { type: 'CHECK' };
      return inTop(key, playWidth) ? { type: 'CALL' } : { type: 'FOLD' };
    }
    // Limpers in: raise a little tighter and bigger (isolate), limp behind with the rest
    if (inTop(key, raiseWidth * 0.75)) return raiseTo(me, state, (size + spot.limpers) * bb);
    if (free) return { type: 'CHECK' };
    // Completing from the small blind costs only half a big blind
    const limpBehind = me.position === 'SB' ? playWidth * 1.3 : playWidth;
    return inTop(key, limpBehind) ? { type: 'CALL' } : { type: 'FOLD' };
  }

  // ── Facing a raise ─────────────────────────────────────────────────────────
  if (free) return { type: 'CHECK' };
  let reraise: number;
  let cont: number;
  if (spot.raises === 1) {
    reraise = profile.threeBet;
    cont = me.position === 'BB' ? profile.bbDefend
      : me.position === 'SB' ? profile.coldCall * 0.8
      : profile.coldCall;
    // Defend wider against late-position opens, tighter against early ones
    const raiser = state.players.find(p => p.id === spot.lastRaiserId);
    const opener = clamp(Math.sqrt(seatWidth(raiser?.position, headsUp) / 0.27), 0.75, 1.35);
    reraise *= opener;
    cont *= opener;
  } else if (spot.raises === 2) {
    reraise = profile.fourBet;
    cont = profile.callThreeBet;
  } else {
    reraise = profile.fiveBet;
    cont = profile.callFourBet;
  }
  // A bigger raise represents more; each caller already in means another range to beat
  const size = sizeFactor(spot);
  const callers = spot.callersSinceRaise.length;
  cont *= size * 0.8 ** callers;
  reraise *= Math.max(0.6, size) * 0.85 ** callers;
  reraise = wobble(reraise);
  cont = Math.max(wobble(cont), reraise);

  const anyoneAllIn = opponents.some(p => p.status === 'all-in');
  const bigCall = callAmount >= me.chips * BIG_CALL_SHARE;
  if (short || bigCall || anyoneAllIn) {
    return priceBigDecision(state, me, cards, profile, spot, headsUp, { key, reraise, cont });
  }

  if (inTop(key, reraise)) {
    const outOfPosition = me.position === 'SB' || me.position === 'BB';
    const mult = spot.raises === 1 ? (outOfPosition ? 3.5 : 3) : 2.3;
    return raiseTo(me, state, (spot.lastRaiseTo * (mult + callers)) * profile.sizeScale);
  }
  return inTop(key, cont) ? { type: 'CALL' } : { type: 'FOLD' };
}

/**
 * A call or re-raise that puts much of the stack at risk: compare equity against the
 * ranges still in the pot with the price. Re-raise all-in with the re-raising range when
 * the numbers allow, call when the price is right, otherwise fold.
 */
function priceBigDecision(
  state: GameState, me: PlayerState, cards: Card[], profile: PreflopProfile,
  spot: PreflopSpot, headsUp: boolean, r: { key: string; reraise: number; cont: number },
): PlayerAction {
  const raiser = raiserWidth(state, spot, headsUp);
  // Callers of the raise have a somewhat wider range than the raiser
  const caller = Math.min(0.3, raiser * 1.6);
  const widths = [raiser, ...spot.callersSinceRaise.map(() => caller)];
  // All-in players from earlier raises are in the pot too
  for (const p of state.players) {
    if (p.status === 'all-in' && p.id !== spot.lastRaiserId && p.id !== me.id
        && !spot.callersSinceRaise.includes(p.id)) {
      widths.push(caller);
    }
  }
  const equity = preflopEquity(cards, widths, topRange);

  const callAmount = Math.min(state.currentBet - me.bet, me.chips);
  const callPrice = callAmount / (spot.pot + callAmount);

  // Re-raising all-in: what we add, against what the last raiser must add to call
  const myTotal = me.bet + me.chips;
  const lastRaiser = state.players.find(p => p.id === spot.lastRaiserId);
  const canReraise = state.canRaise && myTotal > state.currentBet && lastRaiser?.status !== 'all-in';
  if (canReraise && inTop(r.key, Math.max(r.reraise, r.cont * 0.5))) {
    const theirAdd = lastRaiser ? Math.min(lastRaiser.chips, myTotal - lastRaiser.bet) : 0;
    const jamPrice = me.chips / (spot.pot + me.chips + Math.max(0, theirAdd));
    if (equity >= jamPrice * profile.callMargin - profile.foldEquity) return allIn(me, state);
  }
  if (equity >= callPrice * profile.callMargin && inTop(r.key, Math.max(r.cont, 0.5))) {
    return { type: 'CALL' };
  }
  return { type: 'FOLD' };
}
