import type { LastAction, PlayerState, Position } from '@poker/shared';
import { POSITION_NAMES } from '@poker/shared';
import { GUIDE_BY_ID, guideFor } from '../learning/positionGuide';
import { CardComponent } from './CardComponent';

interface Props {
  player: PlayerState;
  isCurrentTurn: boolean;
  isSelf: boolean;
  lastAction?: LastAction;
  headsUp: boolean;
}

function badgeVariant(position: Position): string {
  if (position === 'BTN') return 'button';
  if (position === 'SB' || position === 'BB') return 'blind';
  return 'seat';
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

function formatActionLabel(action: LastAction): string {
  const amt = action.amount !== undefined ? ` ${action.amount.toLocaleString()}` : '';
  switch (action.actionText) {
    case 'checks':       return 'CHECKED';
    case 'calls':        return `CALLED${amt}`;
    case 'bets':         return `BET${amt}`;
    case 'raises to':    return `RAISED TO${amt}`;
    case 'goes all-in for': return `ALL IN${amt}`;
    default:             return action.actionText.toUpperCase();
  }
}

export function PlayerSeat({ player, isCurrentTurn, isSelf, lastAction, headsUp }: Props) {
  const isFolded = player.status === 'folded';
  const isAllIn = player.status === 'all-in';
  const isOut = player.status === 'sitting-out';

  let statusLabel = '';
  if (isFolded) statusLabel = 'FOLDED';
  else if (isAllIn) statusLabel = 'ALL IN';
  else if (isOut) statusLabel = 'OUT';

  const isLastActor = lastAction?.playerId === player.id;
  // Don't show action label when a permanent status badge already covers it
  const actionLabel = isLastActor && !isFolded && !isOut ? formatActionLabel(lastAction!) : null;

  const position = player.position;
  const positionTip = position
    ? `${POSITION_NAMES[position]}${headsUp && position === 'BTN' ? ' (also the small blind)' : ''}: ` +
      GUIDE_BY_ID[guideFor(position, headsUp)].summary
    : undefined;

  return (
    <div
      className={[
        'player-seat',
        isCurrentTurn ? 'player-seat--active' : '',
        isSelf ? 'player-seat--self' : '',
        isFolded ? 'player-seat--folded' : '',
        isOut ? 'player-seat--out' : '',
      ].filter(Boolean).join(' ')}
    >
      {position && (
        <div className={`position-badge position-badge--${badgeVariant(position)}`} title={positionTip}>
          {position}
        </div>
      )}

      <div className="player-cards">
        {player.cards.length === 0 ? (
          <>
            <CardComponent card={null} faceDown small />
            <CardComponent card={null} faceDown small />
          </>
        ) : (
          player.cards.map((c, i) => (
            <CardComponent key={i} card={c} faceDown={c === null} small />
          ))
        )}
      </div>

      <div className="player-info">
        <div className="player-name">
          {player.name}
          {player.isBot && <span className="bot-tag"> 🤖</span>}
          {!player.isConnected && <span className="offline-tag"> ⚪</span>}
        </div>
        <div className="player-chips">{fmtChips(player.chips)}</div>
        {statusLabel && <div className="player-status">{statusLabel}</div>}
        {actionLabel && <div className="player-action-label">{actionLabel}</div>}
      </div>

      {player.bet > 0 && (
        <div className="player-bet">{fmtChips(player.bet)}</div>
      )}
    </div>
  );
}
