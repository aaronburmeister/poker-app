import type { Card, GamePhase, GameState, HandLogEntry } from '@poker/shared';
import { analyzeSpot, type Recommendation } from './advisor';
import { limpOf, type LimpKind } from './limping';

/**
 * Post-hand review: what the Odds Assistant would have recommended at each of your
 * decisions, next to what you actually did.
 *
 * While a hand is played, `captureDecision` records the advice every time it's your
 * turn, along with how long the hand log was at that moment. When the hand ends,
 * `reviewDecisions` finds your next logged action after each of those points.
 */

/** Bets and raises are one kind: putting in more than the current bet */
export type ActionKind = 'FOLD' | 'CHECK' | 'CALL' | 'RAISE';

export interface DecisionSnapshot {
  handNumber: number;
  /** Hand-log length when the decision came up; your action is your next entry after it */
  logIndex: number;
  street: GamePhase;
  board: Card[];
  /** Pot before you acted, including bets already made this street */
  pot: number;
  callAmount: number;
  /** The bet to match, used to tell an all-in call from an all-in raise */
  currentBet: number;
  advice: Recommendation;
}

export interface ReviewedDecision {
  street: GamePhase;
  board: Card[];
  pot: number;
  callAmount: number;
  advice: Recommendation;
  /** Your logged action, or null if it couldn't be found */
  actual: { kind: ActionKind; text: string; amount?: number } | null;
  verdict: 'matched' | 'differed' | 'unknown';
  /** For raises the advice also sized: whether yours was inside the suggested range */
  sizingNote?: string;
}

/** Snapshot the advice if it's the viewer's turn to act, else null */
export function captureDecision(state: GameState): DecisionSnapshot | null {
  if (!state.isMyTurn) return null;
  const me = state.players.find(p => p.id === state.myPlayerId);
  if (!me || me.status !== 'active') return null;
  const cards = me.cards.filter((c): c is Card => c !== null);
  if (cards.length < 2) return null;

  const analysis = analyzeSpot(state, me, cards);
  return {
    handNumber: state.handNumber,
    logIndex: state.handLog.length,
    street: state.phase,
    board: [...state.communityCards],
    pot: analysis.currentPot,
    callAmount: analysis.callAmount,
    currentBet: state.currentBet,
    advice: analysis.recommendation,
  };
}

/** What a logged action was, or null for entries that aren't decisions (blinds, returns) */
export function classifyAction(entry: HandLogEntry, currentBet: number): ActionKind | null {
  switch (entry.actionText) {
    case 'folds': return 'FOLD';
    case 'checks': return 'CHECK';
    case 'calls': return 'CALL';
    case 'bets':
    case 'raises to': return 'RAISE';
    case 'goes all-in for': return (entry.amount ?? 0) > currentBet ? 'RAISE' : 'CALL';
    default: return null;
  }
}

function adviceKind(action: Recommendation['action']): ActionKind {
  return action === 'BET' ? 'RAISE' : action;
}

function fmt(n: number): string {
  return n.toLocaleString();
}

/** "Raised to 60", "Called 20", "Limped 20", "Went all-in for 1,000" */
export function describeAction(entry: HandLogEntry, limp: LimpKind | null = null): string {
  const amt = entry.amount !== undefined ? ` ${fmt(entry.amount)}` : '';
  switch (entry.actionText) {
    case 'folds': return 'Folded';
    case 'checks': return 'Checked';
    case 'calls': return `${limp === 'limp' ? 'Limped' : limp === 'complete' ? 'Completed' : 'Called'}${amt}`;
    case 'bets': return `Bet${amt}`;
    case 'raises to': return `Raised to${amt}`;
    case 'goes all-in for': return `Went all-in for${amt}`;
    default: return entry.actionText;
  }
}

function sizingNote(advice: Recommendation, amount: number | undefined): string | undefined {
  const s = advice.raiseSuggestion;
  if (!s || amount === undefined) return undefined;
  const range = s.min === s.max ? fmt(s.min) : `${fmt(s.min)}–${fmt(s.max)}`;
  if (amount < s.min) return `Smaller than the suggested ${range}.`;
  if (amount > s.max) return `Larger than the suggested ${range}.`;
  return `Within the suggested ${range}.`;
}

/** Pair each snapshot with your next logged action and compare it with the advice */
export function reviewDecisions(
  snapshots: DecisionSnapshot[],
  log: HandLogEntry[],
  myPlayerId: string,
): ReviewedDecision[] {
  return [...snapshots]
    .sort((a, b) => a.logIndex - b.logIndex)
    .map(snap => {
      const entry = log
        .slice(snap.logIndex)
        .find(e => e.playerId === myPlayerId && classifyAction(e, snap.currentBet) !== null);
      const kind = entry ? classifyAction(entry, snap.currentBet) : null;
      const base = {
        street: snap.street,
        board: snap.board,
        pot: snap.pot,
        callAmount: snap.callAmount,
        advice: snap.advice,
      };
      if (!entry || !kind) return { ...base, actual: null, verdict: 'unknown' as const };

      const matched = kind === adviceKind(snap.advice.action);
      return {
        ...base,
        actual: { kind, text: describeAction(entry, limpOf(log, entry)), amount: entry.amount },
        verdict: matched ? 'matched' as const : 'differed' as const,
        sizingNote: matched && kind === 'RAISE' ? sizingNote(snap.advice, entry.amount) : undefined,
      };
    });
}
