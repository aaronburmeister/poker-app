import { describe, it, expect } from 'vitest';
import type { PlayerAction, RoomOptions } from '@poker/shared';
import { GameEngine } from '../../../../server/src/GameEngine';
import { analyzeSpot } from '../advisor';
import { actionWords, limpToAct, seatLimp } from '../limping';

const OPTS: RoomOptions = {
  maxPlayers: 9, smallBlind: 10, bigBlind: 20, startingChips: 1000,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};
const CALL: PlayerAction = { type: 'CALL' }, FOLD: PlayerAction = { type: 'FOLD' };

/** Four-handed: CO acts first, then BTN, SB, BB */
function table(chips = 1000) {
  const engine = new GameEngine(
    [0, 1, 2, 3].map(i => ({ id: `p${i}`, name: `P${i}`, chips, isBot: false, seatIndex: i, isConnected: true })), OPTS,
  );
  engine.startHand();
  return {
    act: (a: PlayerAction) => { const id = engine.getCurrentPlayerId()!; engine.handleAction(id, a); return id; },
    now: () => {
      const id = engine.getCurrentPlayerId()!;
      const state = engine.getStateForPlayer(id);
      return { id, state, me: state.players.find(p => p.id === id)! };
    },
  };
}
const words = (t: ReturnType<typeof table>) => {
  const { state } = t.now();
  return state.handLog.filter(e => /call/.test(e.actionText)).map(e => actionWords(state.handLog, e));
};

describe('naming calls of the big blind', () => {
  it('is a limp first in, completing from the small blind, and neither in the big blind', () => {
    const t = table();
    const kind = () => { const { state, me } = t.now(); return limpToAct(state, me); };
    expect(kind()).toBe('limp');
    const limper = t.act(CALL);
    t.act(FOLD);
    expect(kind()).toBe('complete');
    t.act(CALL);
    expect(kind()).toBeNull();
    expect(words(t)).toEqual(['limps', 'completes']);
    expect(seatLimp(t.now().state.handLog, limper)).toBe('limp');
  });

  it('is an ordinary call once someone has raised, but earlier limps keep their name', () => {
    const t = table();
    t.act(CALL);
    t.act({ type: 'RAISE', amount: 80 });
    const { state, me } = t.now();
    expect(limpToAct(state, me)).toBeNull();
    t.act(CALL);
    t.act(FOLD);
    t.act(CALL); // the limper calls the raise
    const { state: flop } = t.now();
    const calls = flop.handLog.filter(e => e.actionText === 'calls').map(e => actionWords(flop.handLog, e));
    expect(calls).toEqual(['limps', 'calls', 'calls']);
  });

  it('is an ordinary all-in when it takes your whole stack', () => {
    const { state, me } = table(20).now();
    expect(limpToAct(state, me)).toBeNull();
  });

  it('uses the same word in the advice', () => {
    const t = table();
    t.act(CALL);
    const { state, me } = t.now();
    const rec = analyzeSpot(state, me, [{ rank: '9', suit: 'spades' }, { rank: '9', suit: 'hearts' }]).recommendation;
    expect(rec.callName).toBe(rec.action === 'CALL' ? 'LIMP' : undefined);
    const small = analyzeSpot(state, me, [{ rank: '6', suit: 'spades' }, { rank: '6', suit: 'hearts' }], 500).recommendation;
    expect(small).toMatchObject({ action: 'CALL', callName: 'LIMP' });
  });
});
