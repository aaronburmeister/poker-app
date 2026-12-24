import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BotPersonalityId, Card, PlayerAction, Rank, RoomOptions, Suit } from '@poker/shared';
import { GameEngine } from '../GameEngine';
import { Deck } from '../Deck';
import { BotPlayer } from '../BotPlayer';
import { flushDraw, hasDraw, openEnded } from '../bot/draws';
import { combosOfRange } from '../bot/equity';
import { topRange } from '../bot/handRanking';
import { narrow, readHand } from '../bot/reads';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const ALL: BotPersonalityId[] = ['nit', 'calling_station', 'tag', 'lag', 'maniac'];

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(mulberry32(11)); });
afterEach(() => { vi.restoreAllMocks(); });

const SUIT: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const card = (t: string): Card => ({ rank: t[0] as Rank, suit: SUIT[t[1]] });
const cards = (s: string): Card[] => s.split(' ').map(card);

type Act = 'check' | 'call' | 'fold' | 'shove' | number;

/**
 * A real hand with a stacked deck. `holes` are in player order (p1, p2, …); the first
 * hand's button is p2, so p1 is the big blind heads-up. `script` is played in order as
 * [player, action], with a number meaning bet or raise to that many chips.
 */
function play(holes: string[], board: string, script: [string, Act][], init: { chips?: number; hand?: number } = {}) {
  const n = holes.length;
  const ids = holes.map((_, i) => `p${i + 1}`);
  const dealOrder = Array.from({ length: n }, (_, i) => (2 + i) % n);
  const h = holes.map(cards);
  const top = [...dealOrder.map(i => h[i][0]), ...dealOrder.map(i => h[i][1]), ...cards(board)];
  const engine = new GameEngine(
    ids.map((id, i) => ({ id, name: id, chips: init.chips ?? 1000, isBot: true, seatIndex: i, isConnected: true })),
    OPTS,
    { createDeck: () => Deck.withTopCards(top), startingHandNumber: init.hand },
  );
  engine.startHand();
  for (const [id, act] of script) {
    expect(engine.getCurrentPlayerId(), `script expects ${id} to act`).toBe(id);
    engine.handleAction(id,
      act === 'check' ? { type: 'CHECK' }
      : act === 'call' ? { type: 'CALL' }
      : act === 'fold' ? { type: 'FOLD' }
      : act === 'shove' ? { type: 'ALL_IN' }
      : { type: 'RAISE', amount: act });
  }
  return engine;
}

function decide(engine: GameEngine, personality: BotPersonalityId, bot = new BotPlayer()): PlayerAction {
  const id = engine.getCurrentPlayerId()!;
  return bot.decide(engine.getStateForPlayer(id), id, personality);
}

/** Heads-up: p2 (button) raises to 60, p1 (big blind) calls. p1 acts first after the flop. */
const RAISED_CALLED: [string, Act][] = [['p2', 60], ['p1', 'call']];

describe('draws', () => {
  it('finds flush draws and open-ended straight draws that use a hole card', () => {
    expect(flushDraw(cards('Ah 5h'), cards('Kh 9h 2c'))).toBe(true);
    expect(flushDraw(cards('Ac 5d'), cards('Kh 9h 2h'))).toBe(false); // the board's draw, not ours
    expect(openEnded(cards('9c 8d'), cards('7h 6s Kc'))).toBe(true);
    expect(openEnded(cards('2c 3d'), cards('4h 5s Kc'))).toBe(true);  // an ace or a six
    expect(openEnded(cards('Ac Kd'), cards('Qh Js 3c'))).toBe(false); // only a ten completes it
    expect(openEnded(cards('Ac 2d'), cards('3h 4s 9c'))).toBe(false); // only a five
    expect(openEnded(cards('9c 8d'), cards('7h 6s 5c'))).toBe(false); // already a straight
  });

  it('has no draws on the river', () => {
    expect(hasDraw(cards('Ah 5h'), cards('Kh 9h 2c 3d 7s'))).toBe(false);
  });
});

describe('reading opponents', () => {
  it('reads preflop ranges and postflop bets from the hand log', () => {
    const e = play(['As Ad', 'Ks Kd'], 'Qh 7c 2d 9s 4h', [...RAISED_CALLED, ['p1', 80]]);
    const read = readHand(e.getStateForPlayer('p2'));
    expect(read.preflopWidth.get('p2')).toBeGreaterThan(0.6); // heads-up button opens wide
    expect(read.preflopWidth.get('p1')).toBe(0.45);           // big blind defending
    expect(read.actions.get('p1')).toEqual([{ street: 'flop', kind: 'bet', sizeOfPot: 80 / 120 }]);
    expect(read.streetRaises).toBe(1);
  });

  it('a bet keeps the strong hands and some draws, and drops most air', () => {
    const board = cards('Kh 7h 2c');
    const range = combosOfRange(topRange(0.3));
    const kept = narrow(range, board, { street: 'flop', kind: 'bet', sizeOfPot: 1 });
    const keys = (cs: typeof kept) => new Set(cs.map(([a, b]) => a.rank + b.rank));
    expect(kept.length).toBeLessThan(range.length * 0.6);
    expect(keys(kept)).toContain('KK');
    // Every combo of top pair with an ace kicker stays; most of the hands that missed go
    const ak = (cs: typeof kept) => cs.filter(([a, b]) => a.rank === 'A' && b.rank === 'K').length;
    expect(ak(kept)).toBe(ak(range));
    const missed = (cs: typeof kept) => cs.filter(c => !hasDraw(c, board)
      && !c.some(x => ['K', '7', '2'].includes(x.rank)) && c[0].rank !== c[1].rank).length;
    expect(missed(kept)).toBeLessThan(missed(range) * 0.35);
  });
});

describe('hand strength after the flop', () => {
  it('nobody folds two pair to a pot-sized bet', () => {
    for (const p of ALL) {
      const e = play(['Qs Jd', 'Kc 7d'], 'Kh 7s 2c 9d 4h', [...RAISED_CALLED, ['p1', 120]]);
      expect(decide(e, p).type, p).not.toBe('FOLD');
    }
  });

  it('a Nit does not fold a set', () => {
    const e = play(['Qs Jd', '7c 7d'], 'Kh 7s 2c 9d 4h', [...RAISED_CALLED, ['p1', 120]]);
    expect(decide(e, 'nit').type).not.toBe('FOLD');
  });

  it('a pair on the board is not top pair', () => {
    // The board pairs kings; 4-3 has nothing of its own against a pot-sized bet
    for (const p of ['nit', 'tag', 'lag'] as BotPersonalityId[]) {
      const e = play(['As Qd', '4c 3d'], 'Kh Ks 9c Jd 8h', [...RAISED_CALLED, ['p1', 120]]);
      expect(decide(e, p).type, p).toBe('FOLD');
    }
  });
});

describe('pricing calls', () => {
  it('a flush draw calls a half-pot bet', () => {
    for (const p of ALL) {
      const e = play(['Qs Jd', 'Ah 5h'], 'Kh 9h 2c 3d 7s', [...RAISED_CALLED, ['p1', 60]]);
      expect(decide(e, p).type, p).not.toBe('FOLD');
    }
  });

  it('a gutshot folds to an all-in overbet on the flop', () => {
    for (const p of ALL) {
      const e = play(['Qs Jd', 'Ac 4d'], 'Kh 3s 2c 9d 7s', [...RAISED_CALLED, ['p1', 'shove']]);
      expect(decide(e, p).type, p).toBe('FOLD');
    }
  });

  it('nobody calls a river bet with nothing (bluffs are bets, never calls)', () => {
    for (const p of ALL) {
      const e = play(['Qs Jd', '4c 3d'], 'Ah Kc 9d 7s 2h', [
        ...RAISED_CALLED, ['p1', 'check'], ['p2', 'check'], ['p1', 'check'], ['p2', 'check'], ['p1', 120],
      ]);
      expect(decide(e, p).type, p).toBe('FOLD');
    }
  });
});

describe('bluffing', () => {
  it('commits to a bluff for the whole hand', () => {
    // Heads-up, checked to the button with ace-high and no draw on flop and turn
    for (const p of ['tag', 'lag', 'maniac'] as BotPersonalityId[]) {
      let bluffs = 0;
      for (let hand = 1; hand <= 40; hand++) {
        const bot = new BotPlayer();
        const flop = play(['Qs Jd', 'Ac 6d'], 'Kh 8s 3c 2d 9h', [...RAISED_CALLED, ['p1', 'check']], { hand });
        const onFlop = decide(flop, p, bot).type;
        const flopBet: Act = onFlop === 'RAISE' ? 80 : 'check';
        const turn = play(['Qs Jd', 'Ac 6d'], 'Kh 8s 3c 2d 9h', [
          ...RAISED_CALLED, ['p1', 'check'], ['p2', flopBet],
          ...(onFlop === 'RAISE' ? [['p1', 'call'] as [string, Act]] : []),
          ['p1', 'check'],
        ], { hand });
        const onTurn = decide(turn, p, bot).type;
        expect(onTurn, `${p} hand ${hand}`).toBe(onFlop === 'RAISE' ? 'RAISE' : 'CHECK');
        if (onFlop === 'RAISE') bluffs++;
      }
      expect(bluffs, p).toBeGreaterThan(0);
    }
  });

  it('never bluffs with nothing into three opponents', () => {
    for (const p of ALL) {
      for (let hand = 1; hand <= 20; hand++) {
        // 4-handed: p2 button, p3 small blind, p4 big blind, p1 first to act preflop
        const e = play(['5c 4d', 'Qs Jd', 'Th 9d', '6s 6d'], 'Ah Kc 8d 3s 2h', [
          ['p1', 'call'], ['p2', 'call'], ['p3', 'call'], ['p4', 'check'],
          ['p3', 'check'], ['p4', 'check'], ['p1', 'check'],
        ], { hand });
        // p2 holds Q-J: no pair, no draw on A-K-8
        expect(decide(e, p).type, `${p} hand ${hand}`).toBe('CHECK');
      }
    }
  });
});

describe('playing for stacks', () => {
  /** 120 in the pot and `chips` − 60 behind on the flop; p1 is first to act */
  const flopBets = (hole: string, chips: number, runs = 60) => Array.from({ length: runs }, (_, i) => {
    const e = play([hole, 'Qs Jd'], 'Kh 7s 2c 9d 4h', RAISED_CALLED, { chips, hand: i + 1 });
    const action = decide(e, 'maniac');
    return action.type === 'RAISE' ? action.amount! : 0;
  });

  it('a pot-sized bet is not inflated to all-in while real money is left behind', () => {
    // 280 behind: betting the 120 pot is 43% of the stack, which used to become a 280 shove
    const bets = flopBets('Kc Kd', 340).filter(b => b > 0);
    expect(bets.length).toBeGreaterThan(30);
    expect(Math.max(...bets)).toBe(120);
  });

  it('goes all-in when almost nothing would be left behind', () => {
    // 150 behind a 120 pot: a pot-sized bet would leave 30
    const bets = flopBets('Kc Kd', 210).filter(b => b > 0);
    expect(bets.length).toBeGreaterThan(30);
    expect(new Set(bets)).toEqual(new Set([150]));
  });

  it('mostly gives up bluffs that would play for the stack', () => {
    const share = (chips: number) => flopBets('5d 3h', chips, 200).filter(b => b > 0).length / 200;
    const deep = share(1000);
    const stackAtRisk = share(340);
    expect(deep).toBeGreaterThan(0.5);
    expect(stackAtRisk).toBeLessThan(deep * 0.6);
    expect(stackAtRisk).toBeGreaterThan(0); // still possible, so a shove isn't always the nuts
  });
});

describe('raising wars', () => {
  it('no street after the flop goes past a re-raise, even between Maniacs', () => {
    const bot = new BotPlayer();
    const ids = ['maniac#0', 'maniac#1', 'maniac#2', 'maniac#3'];
    let streets = 0;
    for (let h = 0; h < 150; h++) {
      const engine = new GameEngine(
        ids.map((id, i) => ({ id, name: id, chips: 1000, isBot: true, seatIndex: i, isConnected: true })), OPTS,
      );
      engine.startHand();
      for (let guard = 0; guard < 300 && engine.getCurrentPlayerId(); guard++) {
        const id = engine.getCurrentPlayerId()!;
        engine.handleAction(id, bot.decide(engine.getStateForPlayer(id), id, 'maniac'));
      }
      let street = '', level = 0, raises = 0;
      for (const e of engine.getHandLog()) {
        if (e.street !== street) { street = e.street; level = 0; raises = 0; }
        if (street === 'preflop' || !e.playerId || e.amount === undefined) continue;
        if (['bets', 'raises to', 'goes all-in for'].includes(e.actionText) && e.amount > level) {
          level = e.amount;
          raises++;
          expect(raises).toBeLessThanOrEqual(3);
          if (raises === 1) streets++;
        }
      }
    }
    expect(streets).toBeGreaterThan(50);
  });
});
