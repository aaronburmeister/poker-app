import { useState } from 'react';
import type { GameState, PlayerAction } from '@poker/shared';
import { socket } from '../socket';
import { clampTyped, defaultSize, sizeOptions, sizingSpot } from '../betting/betSizing';

interface Props {
  state: GameState;
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

/**
 * Fold / check / call / raise. Raise (or Bet) opens the sizing panel in place of the
 * buttons: standard sizes for the street, All-in and Custom (a number field). A size
 * button bets at once; Back returns to the three choices.
 * Remount (via `key`) for each new decision so it starts closed.
 */
export function ActionPanel({ state }: Props) {
  const me = state.players.find(p => p.id === state.myPlayerId);
  const [sizing, setSizing] = useState(false);
  const [custom, setCustom] = useState(false);
  const [typed, setTyped] = useState('');

  if (!state.isMyTurn || !me || me.status !== 'active') return null;

  const callAmount = Math.max(0, state.currentBet - me.bet);
  const allInTotal = me.bet + me.chips;
  const canCheck = callAmount === 0;
  const callIsAllIn = callAmount >= me.chips;
  const canCall = callAmount > 0 && !callIsAllIn;
  // Raising needs chips beyond the call, and the betting must be open to us
  const canRaise = state.canRaise && allInTotal > state.currentBet;
  // When the minimum raise is more than we have, the only raise is all-in
  const canSize = canRaise && state.minRaise < allInTotal;
  const verb = state.currentBet === 0 ? 'Bet' : 'Raise';
  const raiseLabel = state.currentBet === 0 ? 'Bet' : 'Raise to';

  function send(action: PlayerAction) {
    socket.emit('player_action', action);
  }

  function bet(amount: number) {
    send(amount >= allInTotal ? { type: 'ALL_IN' } : { type: 'RAISE', amount });
  }

  if (sizing && canSize) {
    const spot = sizingSpot(state, me);
    const options = sizeOptions(spot);
    const typedAmount = clampTyped(typed, spot);

    const openCustom = () => {
      // Start the field at the standard size, so it can be nudged from there
      setTyped(String(defaultSize(spot, options)?.amount ?? state.minRaise));
      setCustom(true);
    };

    return (
      <div className="action-panel action-panel--sizing">
        <div className="bet-sizes" role="group" aria-label={`${verb} size`}>
          {options.map(o => (
            <button key={o.id} className="size-btn" title={o.hint} onClick={() => bet(o.amount)}>
              {o.label}
              <span className="size-btn-amount">{fmtChips(o.amount)}</span>
            </button>
          ))}
          <button className="size-btn size-btn--allin" title="Your whole stack" onClick={() => send({ type: 'ALL_IN' })}>
            All-in
            <span className="size-btn-amount">{fmtChips(me.chips)}</span>
          </button>
          <button
            className={`size-btn ${custom ? 'size-btn--picked' : ''}`}
            aria-pressed={custom}
            title="Type an amount"
            onClick={() => (custom ? setCustom(false) : openCustom())}
          >
            Custom
            <span className="size-btn-amount">…</span>
          </button>
        </div>

        {custom && (
          <div className="bet-custom">
            <input
              type="number"
              inputMode="numeric"
              min={state.minRaise}
              max={allInTotal}
              step={state.smallBlindAmount || 1}
              value={typed}
              onChange={e => setTyped(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && typedAmount !== null) bet(typedAmount);
                if (e.key === 'Escape') setCustom(false);
              }}
              onFocus={e => e.target.select()}
              aria-label={`${raiseLabel} amount`}
              autoFocus
            />
            <span className="bet-custom-range">
              {fmtChips(state.minRaise)} – {fmtChips(allInTotal)}
            </span>
          </div>
        )}

        <div className="bet-sizing-footer">
          <button className="btn btn-secondary" onClick={() => { setSizing(false); setCustom(false); }}>
            ‹ Back
          </button>
          {custom && (
            <button
              className={`btn ${typedAmount !== null && typedAmount >= allInTotal ? 'btn-warning' : 'btn-primary'}`}
              disabled={typedAmount === null}
              onClick={() => typedAmount !== null && bet(typedAmount)}
            >
              {typedAmount === null ? verb
                : typedAmount >= allInTotal ? `All in ${fmtChips(me.chips)}`
                : `${raiseLabel} ${fmtChips(typedAmount)}`}
            </button>
          )}
        </div>
      </div>
    );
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

      {canSize && (
        <button className="btn btn-primary" onClick={() => setSizing(true)} aria-haspopup="true">
          {verb}…
        </button>
      )}

      {/* No room to size: the only raise is all-in, or calling already puts you all-in */}
      {((canRaise && !canSize) || callIsAllIn) && (
        <button className="btn btn-warning" onClick={() => send({ type: 'ALL_IN' })}>
          {callIsAllIn ? 'Call all-in' : 'All In'} ({fmtChips(me.chips)})
        </button>
      )}
    </div>
  );
}
