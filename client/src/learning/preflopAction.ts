import type { HandLogEntry } from '@poker/shared';

/** What has happened before the flop, read from the hand log */
export interface PreflopAction {
  /** 0 = only blinds and limps, 1 = an open raise, 2 = a 3-bet, 3 = a 4-bet, … */
  raises: number;
  /** You have already called or raised this hand (posting a blind doesn't count) */
  iEntered: boolean;
  /** Who made the latest full raise */
  raiserId: string | null;
}

/** An all-in that raises by less than a full raise: the betting level goes up, but it's no re-raise */
export function isFullRaise(raises: number, size: number, lastRaiseSize: number): boolean {
  return raises === 0 || size >= lastRaiseSize;
}

/**
 * Count the raises from the log. The size of the bet can't tell you: a standard 3-bet is
 * about 7.5 big blinds, and so is a large open over a few limpers. A short all-in that
 * isn't a full raise doesn't count as another raise.
 */
export function readPreflopAction(log: HandLogEntry[], bigBlind: number, myId: string): PreflopAction {
  let level = bigBlind;
  let lastRaiseSize = bigBlind;
  let raises = 0;
  let iEntered = false;
  let raiserId: string | null = null;
  for (const e of log) {
    if (e.street !== 'preflop' || !e.playerId) continue;
    const voluntary = ['calls', 'bets', 'raises to', 'goes all-in for'].includes(e.actionText);
    if (!voluntary) continue;
    if (e.playerId === myId) iEntered = true;
    if (e.actionText === 'calls') continue;
    const amount = e.amount ?? 0;
    if (amount <= level) continue; // an all-in call
    const size = amount - level;
    if (isFullRaise(raises, size, lastRaiseSize)) { raises++; raiserId = e.playerId; }
    lastRaiseSize = Math.max(lastRaiseSize, size);
    level = amount;
  }
  return { raises, iEntered, raiserId };
}

/**
 * How strong a range the betting represents, on the same scale as `raises`. A very big
 * raise says as much as an extra re-raise: an open shove for 50 big blinds is no ordinary
 * open. Normal sizes don't add anything.
 */
export function strengthLevel(raises: number, currentBet: number, bigBlind: number): number {
  if (raises === 0) return 0;
  const bb = currentBet / bigBlind;
  const bySize = bb <= 8 ? 1 : bb < 22 ? 2 : bb < 55 ? 3 : 4;
  return Math.min(4, Math.max(raises, bySize));
}

/** "a 3-bet", "a very big raise", … for the raise you're facing */
export function raiseName(raises: number, level: number): string {
  if (raises <= 1) return level >= 2 ? 'a very big raise' : 'a raise';
  const name = raises === 2 ? '3-bet' : raises === 3 ? '4-bet' : '5-bet';
  return level > raises ? `a very big ${name}` : `a ${name}`;
}

export interface ReraiseInput {
  /** "AKs", "97o", "TT" */
  handKey: string;
  tier: 'Premium' | 'Strong' | 'Playable' | 'Speculative' | 'Weak';
  raises: number;
  /** From strengthLevel: 2 or more here */
  level: number;
  iEntered: boolean;
  headsUp: boolean;
  /** Win chance against the hands they're likely to hold, in percent */
  equityPct: number;
  /** Equity needed to call, in percent */
  potOddsPct: number;
  /** How many hands the raiser could hold, in percent */
  raiserPct: number | null;
}

export interface ReraiseAdvice {
  action: 'RAISE' | 'CALL' | 'FOLD';
  reason: string;
  /** A raise here should be all-in */
  jam?: boolean;
}

/** The hands to expect, matching the ranges the equity uses (see opponentRanges.ts) */
function rangeText(raises: number, level: number, headsUp: boolean, raiserPct: number | null): string {
  // One huge open isn't as strong as a real 4-bet, and heads-up everyone re-raises wider
  if (raises === 1) return raiserPct === null ? 'strong hands' : `about the best ${Math.max(1, Math.round(raiserPct))}% of hands`;
  if (headsUp) return 'strong hands, though wider than at a full table';
  if (raises >= 3) return 'QQ+ and AK';
  return level >= 4 ? 'TT+, AQs and AK' : '99+, AQ+, AJs and KQs';
}

const CALL_3BET = new Set(['JJ', 'TT', '99', 'AQs', 'AQo', 'AJs', 'KQs']);
const COLD_CALL_3BET = new Set(['JJ', 'AQs']);

/** Advice against a 3-bet or more, or one raise so big it means the same */
export function reraiseAdvice(i: ReraiseInput): ReraiseAdvice {
  const { handKey: h, level } = i;
  const facing = raiseName(i.raises, level);
  const need = Math.round(i.potOddsPct);
  const have = Math.round(i.equityPct);
  const aces = h === 'AA' || h === 'KK';
  const ak = h === 'AKs' || h === 'AKo';
  const range = rangeText(i.raises, level, i.headsUp, i.raiserPct);

  // So cheap that almost anything with a real chance can call
  const bargain: ReraiseAdvice | null = i.equityPct * 0.6 >= i.potOddsPct
    ? { action: 'CALL', reason: `Against ${facing}, expect ${range}, so ${h} is behind. But the price is very good: it wins about ${have}% of the time and you only need ${need}%. Call, and give up if you miss the flop.` }
    : null;

  if (level >= 3) {
    if (aces) return { action: 'RAISE', jam: true, reason: `${h} — get all the money in. Against ${facing}, expect ${range}, and ${h} still wins about ${have}% of the time.` };
    // This much of the stack is at stake, so the price decides (with a margin for the betting to come)
    if (i.tier === 'Premium' && i.equityPct >= i.potOddsPct / 0.9) {
      return { action: 'CALL', reason: `Against ${facing}, expect ${range}. ${h} wins about ${have}% of the time against those, and you need ${need}%. Re-raising would mostly fold out the hands you beat.` };
    }
    if (bargain) return bargain;
    return { action: 'FOLD', reason: i.equityPct >= i.potOddsPct
      ? `Facing ${facing}, expect ${range}. ${h} has the price on paper (${have}% against ${need}%), but it's hard to play after the flop with more betting to come.`
      : `Facing ${facing}, expect ${range}. ${h} wins only about ${have}% of the time against those, and you need ${need}%.` };
  }

  // Level 2: a 3-bet
  if (aces || h === 'QQ' || ak) {
    return { action: 'RAISE', reason: `${h} — re-raise for value. Against ${facing}, expect ${range}, and ${h} wins about ${have}% of the time against those.` };
  }
  // Someone raised and someone else re-raised before you put money in
  if (i.raises >= 2 && !i.iEntered && !i.headsUp) {
    if (COLD_CALL_3BET.has(h)) {
      return { action: 'CALL', reason: `Two players have shown strength, but ${h} is good enough to see a flop. Re-raising would mostly get called by better hands.` };
    }
    if (bargain) return bargain;
    return { action: 'FOLD', reason: `A raise and a re-raise before you: two players are showing strength and you have nothing invested. Fold ${h}.` };
  }
  // Even a good hand needs to win often enough for the price, with a margin for later streets
  const worthIt = i.equityPct >= i.potOddsPct / 0.9;
  if (CALL_3BET.has(h) && worthIt) {
    return { action: 'CALL', reason: `${h} is strong enough to call ${facing}, but re-raising would mostly get called by better hands. See the flop and reassess.` };
  }
  if (i.headsUp && worthIt && i.tier !== 'Weak') {
    return { action: 'CALL', reason: `Heads-up, players ${i.raises > 1 ? 're-raise' : 'raise'} with many more hands, so ${h} is worth a call: it wins about ${have}% of the time and you need ${need}%.` };
  }
  if (i.potOddsPct <= 22 && worthIt && (i.tier === 'Strong' || i.tier === 'Playable' || h.length === 2)) {
    return { action: 'CALL', reason: `The price is good: you only need ${need}%, and ${h} wins about ${have}% of the time. See a flop.` };
  }
  if (bargain) return bargain;
  return { action: 'FOLD', reason: `Facing ${facing}, expect ${range}. ${h} wins about ${have}% of the time and you need ${need}%${
    i.equityPct >= i.potOddsPct ? ', which is too thin with more betting to come' : ''}. Fold and wait for a better spot.` };
}
