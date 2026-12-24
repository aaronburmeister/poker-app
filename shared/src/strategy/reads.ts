import type { Card, GameState } from '../types';
import { cardId, combosOfRange, type Combo } from './equity';
import { hasDraw } from './draws';
import { scoreHand } from './fastEval';
import { seatWidth, topRange } from './handRanking';
import { modelsFor, NEUTRAL, type OpponentModel } from './opponentModel';

/**
 * What a bot can work out about each opponent's hand: a preflop range from how they
 * entered the pot, narrowed by every bet, raise and call since. Each read is adjusted by
 * the player's session stats (see opponentModel.ts): a loose player's call is wider, an
 * aggressive player's bet holds more bluffs. Bots never see personality settings.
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
export function readHand(state: GameState, models: Map<string, OpponentModel> = modelsFor(state)): HandRead {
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
      // Widths for a solid player, scaled by how often this one raises or plays a hand
      const m = models.get(id) ?? NEUTRAL;
      let width: number;
      if (kind === 'raise') {
        raises++;
        width = (raises === 1 ? seatWidth(position.get(id), headsUp)
          : raises === 2 ? 0.08 : raises === 3 ? 0.04 : 0.025) * m.raises;
      } else if (raises === 0) {
        // Limped; the small blind completing is wider
        width = (position.get(id) === 'SB' ? 0.6 : 0.45) * m.loose;
      } else {
        width = (raises === 1 ? (position.get(id) === 'BB' ? 0.45 : 0.2)
          : raises === 2 ? 0.08 : 0.04) * m.loose;
      }
      preflopWidth.set(id, clamp(width, 0.02, 1));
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

/** Picks an evenly spread `share` (0–1) of the items it's asked about */
function spreader(share: number): () => boolean {
  let acc = 0.5;
  return () => {
    acc += share;
    if (acc < 1) return false;
    acc -= 1;
    return true;
  };
}

/**
 * Keep the part of a range that would take this action on this board. A bet keeps the
 * strongest made hands (fewer, the bigger the bet) plus most draws and some bluffs; a
 * raise keeps fewer still; a call drops the weakest hands but keeps draws.
 *
 * For a solid player, a quarter of the weaker hands stay in a betting range as bluffs and
 * a third stay in a calling range as floats. An aggressive player bluffs more, and bets
 * more of their made hands; one who calls everything (callsDown) calls with more.
 */
export function narrow(
  combos: Combo[], board: Card[], action: PostflopAction, model: OpponentModel = NEUTRAL,
): Combo[] {
  if (combos.length < 12) return combos;
  const scored = combos
    .map(c => ({ c, score: scoreHand([...c, ...board]), draw: hasDraw(c, board) }))
    .sort((a, b) => b.score - a.score);

  const betKeep = clamp(
    0.5 * Math.sqrt(0.66 / Math.max(0.1, action.sizeOfPot)) * clamp(Math.sqrt(model.aggression), 0.7, 1.4),
    0.2, 0.9,
  );
  const call = action.kind === 'call';
  const keep = call ? clamp(0.7 * Math.sqrt(model.callsDown), 0.5, 0.92)
    : action.kind === 'bet' ? betKeep : betKeep * 0.6;
  const cut = Math.ceil(keep * scored.length);
  const keepDraw = spreader(call ? 1 : 0.6);
  const keepWeak = spreader(call ? clamp(0.33 * model.callsDown, 0.1, 0.8) : clamp(0.25 * model.aggression, 0.06, 0.6));

  const out: Combo[] = [];
  scored.forEach((x, i) => {
    if (i < cut) out.push(x.c);
    else if (x.draw ? keepDraw() : keepWeak()) out.push(x.c);
  });
  return out;
}

/** The combos an opponent might hold now, given everything they've done this hand */
export function opponentCombos(
  state: GameState, opponentId: string, read: HandRead, myCards: Card[], model: OpponentModel = NEUTRAL,
): Combo[] {
  const known = new Set([...myCards, ...state.communityCards].map(cardId));
  const combos = combosOfRange(topRange(read.preflopWidth.get(opponentId) ?? 1))
    .filter(([a, b]) => !known.has(cardId(a)) && !known.has(cardId(b)));
  return narrowByActions(combos, state.communityCards, read.actions.get(opponentId) ?? [], model);
}

/** Narrow a range by everything a player did after the flop, on the board as it was then */
export function narrowByActions(
  combos: Combo[], board: Card[], actions: PostflopAction[], model: OpponentModel = NEUTRAL,
): Combo[] {
  return actions.reduce((c, a) => narrow(c, board.slice(0, BOARD_SIZE[a.street]), a, model), combos);
}
