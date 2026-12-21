import { useState } from 'react';
import type { GameState, PlayerAction } from '@poker/shared';
import { socket } from '../socket';

interface Props {
  state: GameState;
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

/**
 * Remount (via `key`) for each new decision so the slider starts at the minimum raise.
 */
export function ActionPanel({ state }: Props) {
  const me = state.players.find(p => p.id === state.myPlayerId);
  const [raiseInput, setRaiseInput] = useState<number | null>(null);

  if (!state.isMyTurn || !me || me.status !== 'active') return null;

  const callAmount = Math.max(0, state.currentBet - me.bet);
  const allInTotal = me.bet + me.chips;
  const canCheck = callAmount === 0;
  const callIsAllIn = callAmount >= me.chips;
  const canCall = callAmount > 0 && !callIsAllIn;
  // Raising needs chips beyond the call, and the betting must be open to us
  const canRaise = state.canRaise && allInTotal > state.currentBet;
  // When the minimum raise is more than we have, the only raise is all-in
  const showRaiseSlider = canRaise && state.minRaise < allInTotal;
  const raiseTo = clamp(raiseInput ?? state.minRaise, state.minRaise, allInTotal);
  const raiseLabel = state.currentBet === 0 ? 'Bet' : 'Raise to';

  function send(action: PlayerAction) {
    socket.emit('player_action', action);
  }

  return (
    <div className="action-panel">
      {/* Folding when you could check for free is never right */}
      {!canCheck && (
        <button className="btn btn-danger" onClick={() => send({ type: 'FOLD' })}>
          Fold
        </button>
      )}

      {canCheck && (
        <button className="btn btn-secondary" onClick={() => send({ type: 'CHECK' })}>
          Check
        </button>
      )}

      {canCall && (
        <button className="btn btn-secondary" onClick={() => send({ type: 'CALL' })}>
          Call {fmtChips(callAmount)}
        </button>
      )}

      {showRaiseSlider && (
        <div className="raise-controls">
          <input
            type="range"
            min={state.minRaise}
            max={allInTotal}
            step={state.bigBlindAmount}
            value={raiseTo}
            onChange={e => setRaiseInput(Number(e.target.value))}
            aria-label="Raise amount"
          />
          <button
            className="btn btn-primary"
            onClick={() => send({ type: 'RAISE', amount: raiseTo })}
          >
            {raiseLabel} {fmtChips(raiseTo)}
          </button>
        </div>
      )}

      {(canRaise || callIsAllIn) && (
        <button className="btn btn-warning" onClick={() => send({ type: 'ALL_IN' })}>
          {callIsAllIn ? 'Call all-in' : 'All In'} ({fmtChips(me.chips)})
        </button>
      )}
    </div>
  );
}
