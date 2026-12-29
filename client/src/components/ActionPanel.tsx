import { useMemo, useRef, useState } from 'react';
import type { Card, GameState, PlayerAction } from '@poker/shared';
import { socket } from '../socket';
import { clampTyped, defaultSize, middleOf, sizeOptions, sizingSpot, suggestedIds } from '../betting/betSizing';
import { analyzeSpot } from '../learning/advisor';
import { limpToAct } from '../learning/limping';
import { KeyShortcuts } from './KeyShortcuts';

interface Props {
  state: GameState;
  /** The Odds Assistant is on: mark the sizes it suggests */
  showAdvice?: boolean;
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

/** Keys this soon after your turn starts were meant for something before it */
const TURN_GUARD_MS = 300;
/** Keys this soon after an action are a double press */
const REPEAT_GUARD_MS = 500;

/** The shortcut's letter, on the button (hidden on touch screens) */
function KeyHint({ children }: { children: string }) {
  return <span className="key-hint" aria-hidden="true">{children}</span>;
}

/**
 * Fold / check / call / raise. Raise (or Bet) opens the sizing panel in place of the
 * buttons: standard sizes for the street, All-in and Custom (a number field). A size
 * button bets at once; Back returns to the three choices. With the Odds Assistant on,
 * sizes it suggests are marked with a star.
 * Keys do what the visible buttons do: F folds, C checks or calls, R opens the sizes and Esc
 * goes back. None of them can put you all-in; that always takes a click.
 * Remount (via `key`) for each new decision so it starts closed.
 */
export function ActionPanel({ state, showAdvice = false }: Props) {
  const me = state.players.find(p => p.id === state.myPlayerId);
  const [sizing, setSizing] = useState(false);
  const [custom, setCustom] = useState(false);
  const [typed, setTyped] = useState('');
  const keysFrom = useRef(performance.now() + TURN_GUARD_MS);

  const suggestion = useMemo(() => {
    const cards = me?.cards.filter((c): c is Card => c !== null) ?? [];
    if (!sizing || !showAdvice || !me || cards.length < 2) return undefined;
    return analyzeSpot(state, me, cards).recommendation.raiseSuggestion;
  }, [sizing, showAdvice, state, me]);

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
  const limp = limpToAct(state, me);
  const callLabel = limp === 'limp' ? 'Limp' : limp === 'complete' ? 'Complete' : 'Call';
  const raiseLabel = state.currentBet === 0 ? 'Bet' : 'Raise to';

  function send(action: PlayerAction) {
    socket.emit('player_action', action);
  }

  /** Send an action from the keyboard, unless the key was pressed too soon to be meant for this */
  function sendByKey(action: PlayerAction) {
    if (performance.now() < keysFrom.current) return;
    keysFrom.current = performance.now() + REPEAT_GUARD_MS;
    send(action);
  }

  function closeSizing() {
    setSizing(false);
    setCustom(false);
  }

  function bet(amount: number) {
    send(amount >= allInTotal ? { type: 'ALL_IN' } : { type: 'RAISE', amount });
  }

  if (sizing && canSize) {
    const spot = sizingSpot(state, me);
    const options = sizeOptions(spot);
    const typedAmount = clampTyped(typed, spot);
    const marked = suggestion ? suggestedIds(options, suggestion, state.smallBlindAmount) : new Set<string>();
    const markAllIn = suggestion !== undefined && suggestion.max >= allInTotal;
    // Between two buttons: Custom starts there
    const markCustom = suggestion !== undefined && marked.size === 0 && !markAllIn;
    const star = <span className="size-btn-star" aria-label="Suggested by the Odds Assistant">★</span>;

    const openCustom = () => {
      // Start the field at the suggested or standard size, so it can be nudged from there
      setTyped(String(suggestion ? middleOf(suggestion, state.smallBlindAmount) : defaultSize(spot, options)?.amount ?? state.minRaise));
      setCustom(true);
    };

    return (
      <div className="action-panel action-panel--sizing">
        <KeyShortcuts actions={{ escape: closeSizing }} />
        {suggestion && (
          <div className="bet-suggestion">
            ★ Odds Assistant: {suggestion.min >= allInTotal ? 'all-in'
              : suggestion.min === suggestion.max ? fmtChips(suggestion.min)
              : `${fmtChips(suggestion.min)}–${fmtChips(suggestion.max)}`}
          </div>
        )}
        <div className="bet-sizes" role="group" aria-label={`${verb} size`}>
          {options.map(o => (
            <button key={o.id} className="size-btn" title={o.hint} onClick={() => bet(o.amount)}>
              {marked.has(o.id) && star}
              {o.label}
              <span className="size-btn-amount">{fmtChips(o.amount)}</span>
            </button>
          ))}
          <button className="size-btn size-btn--allin" title="Your whole stack" onClick={() => send({ type: 'ALL_IN' })}>
            {markAllIn && star}
            All-in
            <span className="size-btn-amount">{fmtChips(me.chips)}</span>
          </button>
          <button
            className={`size-btn ${custom ? 'size-btn--picked' : ''}`}
            aria-pressed={custom}
            title="Type an amount"
            onClick={() => (custom ? setCustom(false) : openCustom())}
          >
            {markCustom && star}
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
          <button className="btn btn-secondary" aria-keyshortcuts="Escape" onClick={closeSizing}>
            ‹ Back<KeyHint>Esc</KeyHint>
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

  const shortcuts: Record<string, () => void> = {};
  if (canCheck) shortcuts.c = () => sendByKey({ type: 'CHECK' });
  else shortcuts.f = () => sendByKey({ type: 'FOLD' });
  if (canCall) shortcuts.c = () => sendByKey({ type: 'CALL' });
  if (canSize) shortcuts.r = () => setSizing(true);

  return (
    <div className="action-panel">
      <KeyShortcuts actions={shortcuts} />
      {/* Folding when you could check for free is never right */}
      {!canCheck && (
        <button className="btn btn-danger" aria-keyshortcuts="F" onClick={() => send({ type: 'FOLD' })}>
          Fold<KeyHint>F</KeyHint>
        </button>
      )}

      {canCheck && (
        <button className="btn btn-secondary" aria-keyshortcuts="C" onClick={() => send({ type: 'CHECK' })}>
          Check<KeyHint>C</KeyHint>
        </button>
      )}

      {canCall && (
        <button
          className="btn btn-secondary"
          title={limp === 'limp' ? 'Call just the big blind, without raising'
            : limp === 'complete' ? 'Top up your small blind to the big blind' : undefined}
          aria-keyshortcuts="C"
          onClick={() => send({ type: 'CALL' })}
        >
          {callLabel} {fmtChips(callAmount)}<KeyHint>C</KeyHint>
        </button>
      )}

      {canSize && (
        <button className="btn btn-primary" aria-keyshortcuts="R" onClick={() => setSizing(true)} aria-haspopup="true">
          {verb}…<KeyHint>R</KeyHint>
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
