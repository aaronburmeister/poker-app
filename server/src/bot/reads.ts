import type { Card, GameState } from '@poker/shared';
import { cardId, combosOfRange, type Combo } from './equity';
import { hasDraw } from './draws';
import { scoreHand } from './fastEval';
import { topRange } from './handRanking';
import { seatWidth } from './preflop';

/**
 * What a bot can work out about each opponent's hand from the betting alone: a preflop
 * range from how they entered the pot, narrowed by every bet, raise and call since.
 * Bots don't know other players' personalities here: everyone is read the same way.
 */

type Street = 'flop' | 'turn' | 'river';
const BOARD_SIZE: Record<Street, number> = { flop: 3, turn: 4, river: 5 };

export interface PostflopAction {
  street: Street;
  kind: 'bet' | 'raise' | 'call';
  /** Chips this action added, as a share of the pot before it */
  sizeOfPot: number;
}

export interface HandRead {
  /** Each player's assumed preflop range, as a top share of hands (0–1) */
  preflopWidth: Map<string, number>;
  /** Each player's bets, raises and calls after the flop, in order */
  actions: Map<string, PostflopAction[]>;
  /** Bets plus raises so far on the current street */
  streetRaises: number;
}

/** Replay the hand log */
export function readHand(state: GameState): HandRead {
  const headsUp = state.players.filter(p => p.status !== 'sitting-out').length === 2;
  const position = new Map(state.players.map(p => [p.id, p.position]));
  const put = new Map<string, number>();       // chips in this hand
  const streetPut = new Map<string, number>(); // chips in on this street
  const pot = () => [...put.values()].reduce((s, v) => s + v, 0);
  const add = (id: string, chips: number) => {
    put.set(id, (put.get(id) ?? 0) + chips);
    streetPut.set(id, (streetPut.get(id) ?? 0) + chips);
  };

  const preflopWidth = new Map<string, number>();
  const actions = new Map<string, PostflopAction[]>();
  let street = 'preflop';
  let level = 0;
  let raises = 0;

  for (const e of state.handLog) {
    if (e.street !== street) {
      street = e.street;
      streetPut.clear();
      level = 0;
      raises = 0;
    }
    if (!e.playerId) continue;
    const id = e.playerId;
    const amount = e.amount ?? 0;
    const already = streetPut.get(id) ?? 0;

    let kind: 'raise' | 'call' | null = null;
    switch (e.actionText) {
      case 'posts small blind':
      case 'posts big blind':
        add(id, amount);
        level = Math.max(level, amount);
        // Until they act, a blind could hold anything
        preflopWidth.set(id, 1);
        continue;
      case 'calls':
        kind = 'call';
        break;
      case 'bets':
      case 'raises to':
      case 'goes all-in for':
        kind = amount > level ? 'raise' : 'call';
        break;
      default:
        continue;
    }

    const added = kind === 'call' && e.actionText === 'calls' ? amount : amount - already;
    const potBefore = pot();
    add(id, added);

    if (street === 'preflop') {
      if (kind === 'raise') {
        raises++;
        preflopWidth.set(id, raises === 1 ? seatWidth(position.get(id), headsUp)
          : raises === 2 ? 0.08 : raises === 3 ? 0.04 : 0.025);
      } else if (raises === 0) {
        // Limped; the small blind completing is wider
        preflopWidth.set(id, position.get(id) === 'SB' ? 0.6 : 0.45);
      } else {
        preflopWidth.set(id, raises === 1 ? (position.get(id) === 'BB' ? 0.45 : 0.2)
          : raises === 2 ? 0.08 : 0.04);
      }
    } else {
      const list = actions.get(id) ?? [];
      list.push({
        street: street as Street,
        kind: kind === 'raise' ? (level === 0 ? 'bet' : 'raise') : 'call',
        sizeOfPot: added / Math.max(1, potBefore),
      });
      actions.set(id, list);
      if (kind === 'raise') raises++;
    }
    if (kind === 'raise') level = amount;
  }

  return { preflopWidth, actions, streetRaises: street === state.phase ? raises : 0 };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Keep the part of a range that would take this action on this board. A bet keeps the
 * strongest made hands (fewer, the bigger the bet) plus most draws and some bluffs; a
 * raise keeps fewer still; a call drops the weakest hands but keeps draws.
 */
export function narrow(combos: Combo[], board: Card[], action: PostflopAction): Combo[] {
  if (combos.length < 12) return combos;
  const scored = combos
    .map(c => ({ c, score: scoreHand([...c, ...board]), draw: hasDraw(c, board) }))
    .sort((a, b) => b.score - a.score);

  const betKeep = clamp(0.5 * Math.sqrt(0.66 / Math.max(0.1, action.sizeOfPot)), 0.2, 0.75);
  const keep = action.kind === 'call' ? 0.7 : action.kind === 'bet' ? betKeep : betKeep * 0.6;
  const cut = Math.ceil(keep * scored.length);

  const out: Combo[] = [];
  scored.forEach((x, i) => {
    if (i < cut) out.push(x.c);
    // Draws mostly stay in, whatever the action
    else if (x.draw && (action.kind === 'call' || i % 5 < 3)) out.push(x.c);
    // An evenly spread slice of weaker hands: bluffs (a quarter) and floats (a third)
    else if (i % (action.kind === 'call' ? 3 : 4) === 0) out.push(x.c);
  });
  return out;
}

/** The combos an opponent might hold now, given everything they've done this hand */
export function opponentCombos(state: GameState, opponentId: string, read: HandRead, myCards: Card[]): Combo[] {
  const known = new Set([...myCards, ...state.communityCards].map(cardId));
  let combos = combosOfRange(topRange(read.preflopWidth.get(opponentId) ?? 1))
    .filter(([a, b]) => !known.has(cardId(a)) && !known.has(cardId(b)));
  for (const action of read.actions.get(opponentId) ?? []) {
    combos = narrow(combos, state.communityCards.slice(0, BOARD_SIZE[action.street]), action);
  }
  return combos;
}
