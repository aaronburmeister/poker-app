import type { Card, Combo, GameState, HandLogEntry, PlayerState, PostflopAction } from '@poker/shared';
import { cardId, combosOfRange, expandRange, narrowByActions, readHand, seatWidth, topRange } from '@poker/shared';
import { isFullRaise, strengthLevel } from './preflopAction';

/**
 * Which hands each opponent is likely to hold, worked out from what they've done this
 * hand: a starting range from their preflop action, then narrowed by every bet, raise and
 * call since. It assumes solid opponents; it doesn't use their stats or personality.
 */

export interface OpponentRange {
  id: string;
  name: string;
  combos: Combo[];
  /** Share of all possible hands they could still hold, 0–1 */
  share: number;
  /** What they've done, e.g. "raised, bet the flop"; empty if nothing yet */
  story: string;
  /** Has put chips in by choice this hand */
  entered: boolean;
}

/** Ranges for re-raises. The advice names these same hands (see preflopAction.ts). */
const RERAISE_RANGE = {
  threeBet: expandRange('99+, AJs+, KQs, AQo+'),
  // A 3-bet to 55 big blinds or more: stronger than usual, but not only QQ+ and AK
  bigThreeBet: expandRange('TT+, AQs+, AKo'),
  fourBet: expandRange('QQ+, AKs, AKo'),
};
const ANY_TWO = topRange(1);

/** A raise all-in for at most this many big blinds is a routine short-stack shove */
export const SHORT_SHOVE_BB = 15;

/** The preflop range each player has shown, by player id; players who haven't acted are absent */
function preflopRanges(state: GameState): Map<string, Set<string>> {
  const bb = state.bigBlindAmount;
  const headsUp = state.players.filter(p => p.status !== 'sitting-out').length === 2;
  const seat = new Map(state.players.map(p => [p.id, p.position]));
  const ranges = new Map<string, Set<string>>();
  let level = bb;
  let lastRaiseSize = bb;
  let raises = 0;

  for (const e of state.handLog) {
    if (e.street !== 'preflop' || !e.playerId) continue;
    const amount = e.amount ?? 0;
    const allIn = e.actionText === 'goes all-in for';
    if ((allIn || e.actionText === 'raises to' || e.actionText === 'bets') && amount > level) {
      const size = amount - level;
      level = amount;
      if (!isFullRaise(raises, size, lastRaiseSize)) {
        // A short stack going in for a bit more than the raise: about as wide as a call
        ranges.set(e.playerId, topRange(headsUp ? 0.4 : 0.25));
        continue;
      }
      lastRaiseSize = Math.max(lastRaiseSize, size);
      raises++;
      ranges.set(e.playerId, raiserRange(raises, amount, allIn, seatWidth(seat.get(e.playerId), headsUp), headsUp, bb));
    } else if (allIn || e.actionText === 'calls') {
      const position = seat.get(e.playerId);
      const width = raises === 0 ? (position === 'SB' ? 0.6 : 0.45)
        : raises === 1 ? (position === 'BB' ? 0.45 : 0.2)
        : raises === 2 ? 0.08 : 0.04;
      ranges.set(e.playerId, topRange(headsUp ? Math.min(1, width * 1.6) : width));
    }
  }
  return ranges;
}

function raiserRange(
  raises: number, amount: number, allIn: boolean, openWidth: number, headsUp: boolean, bb: number,
): Set<string> {
  const level = strengthLevel(raises, amount, bb);
  if (raises === 1) {
    if (allIn && amount <= SHORT_SHOVE_BB * bb) return topRange(openWidth * 0.8);
    // The bigger the open, the fewer hands play it
    return topRange(openWidth * (level === 1 ? 1 : level === 2 ? 0.6 : 0.4));
  }
  // Heads-up, everyone re-raises wider
  if (headsUp) return topRange(level === 2 ? 0.16 : 0.07);
  if (raises >= 3) return RERAISE_RANGE.fourBet;
  return level >= 4 ? RERAISE_RANGE.bigThreeBet : RERAISE_RANGE.threeBet;
}

/** "raised, bet the flop, called the turn" */
function storyOf(log: HandLogEntry[], id: string): string {
  const parts: string[] = [];
  let street = '';
  let level = 0;
  let raises = 0;
  let lastRaiseSize = 0;
  for (const e of log) {
    if (e.street !== street) { street = e.street; level = 0; raises = 0; lastRaiseSize = 0; }
    if (!e.playerId) continue;
    const amount = e.amount ?? 0;
    if (e.actionText.startsWith('posts')) { level = lastRaiseSize = Math.max(level, amount); continue; }
    const call = e.actionText === 'calls' || (e.actionText === 'goes all-in for' && amount <= level);
    const raise = !call && ['bets', 'raises to', 'goes all-in for'].includes(e.actionText);
    if (!call && !raise) continue;
    let short = false;
    if (raise) {
      const size = amount - level;
      short = !isFullRaise(raises, size, lastRaiseSize);
      if (!short) raises++;
      lastRaiseSize = Math.max(lastRaiseSize, size);
      level = amount;
    }
    if (e.playerId !== id) continue;
    if (short) {
      parts.push(street === 'preflop' ? 'went all-in for a little more than the raise' : `went all-in on the ${street}`);
    } else if (street === 'preflop') {
      parts.push(call ? (raises === 0 ? 'limped' : raises === 1 ? 'called a raise' : 'called a re-raise')
        : raises === 1 ? 'raised' : raises === 2 ? '3-bet' : raises === 3 ? '4-bet' : '5-bet');
    } else {
      parts.push(`${call ? 'called' : raises === 1 ? 'bet' : 'raised'} the ${street}`);
    }
  }
  return parts.join(', ');
}

/**
 * The opponents that matter for this decision. Once someone has raised before the flop,
 * players who haven't put chips in by choice are left out: most of them will fold.
 */
export function readOpponents(
  state: GameState, me: PlayerState, myCards: Card[], preflopRaises: number,
): { inPot: OpponentRange[]; toAct: number } {
  const board = state.communityCards;
  const known = new Set([...myCards, ...board].map(cardId));
  const preflop = preflopRanges(state);
  const { actions } = readHand(state, new Map());
  const unseen = 52 - known.size;
  const possible = (unseen * (unseen - 1)) / 2;

  const all = state.players
    .filter(p => p.id !== me.id && (p.status === 'active' || p.status === 'all-in'))
    .map((p): OpponentRange => {
      const start = combosOfRange(preflop.get(p.id) ?? ANY_TWO).filter(c => !c.some(x => known.has(cardId(x))));
      const combos = narrowByActions(start, board, actions.get(p.id) ?? []);
      return {
        id: p.id, name: p.name, combos, share: combos.length / possible,
        story: storyOf(state.handLog, p.id), entered: preflop.has(p.id),
      };
    });
  if (board.length > 0 || preflopRaises === 0) return { inPot: all, toAct: 0 };
  // A blind who is all-in can't fold
  const allIn = new Set(state.players.filter(p => p.status === 'all-in').map(p => p.id));
  const inPot = all.filter(o => o.entered || allIn.has(o.id));
  return { inPot, toAct: all.length - inPot.length };
}

/** The part of each range that would call a bet or raise of `sizeOfPot`; all-in players stay as they are */
export function callingRanges(state: GameState, opponents: OpponentRange[], sizeOfPot: number): Combo[][] {
  const street = state.phase as PostflopAction['street'];
  return opponents.map(o => {
    const p = state.players.find(x => x.id === o.id);
    if (!p || p.status !== 'active' || p.chips === 0) return o.combos;
    return narrowByActions(o.combos, state.communityCards, [{ street, kind: 'call', sizeOfPot }]);
  });
}
