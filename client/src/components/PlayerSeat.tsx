import type { Card, LastAction, PlayerState, PlayerStats, Position } from '@poker/shared';
import { POSITION_NAMES, statLine } from '@poker/shared';
import { fmtAf, fmtPct } from '../learning/statsGuide';
import { GUIDE_BY_ID, guideFor } from '../learning/positionGuide';
import type { LimpKind } from '../learning/limping';
import type { CardGlow } from '../learning/winningCards';
import { CardComponent } from './CardComponent';

interface Props {
  player: PlayerState;
  isCurrentTurn: boolean;
  isSelf: boolean;
  lastAction?: LastAction;
  /** Their call was just the big blind: show LIMPED or COMPLETED */
  limp?: LimpKind | null;
  headsUp: boolean;
  /** Session stats, shown as a HUD line when given */
  stats?: PlayerStats;
  onOpenStats?: () => void;
  /** Your bet, shown just right of your name box (phones) */
  sideBet?: number;
  /** Chance of winning, shown in place of ALL IN while the board runs out */
  winLabel?: string;
  /** Showdown highlight for each hole card */
  glowFor?: (card: Card | null) => CardGlow;
}

/**
 * "38/11 · 42h": VPIP/PFR and the sample size. No style label during play — reading the
 * player is the learner's job; the game-over screen shows the app's read.
 */
function StatsHud({ stats, onOpen }: { stats: PlayerStats; onOpen?: () => void }) {
  const line = statLine(stats);
  const tip = `VPIP ${fmtPct(line.vpipPct)} · PFR ${fmtPct(line.pfrPct)} · AF ${fmtAf(line.af)} · ` +
    `WTSD ${fmtPct(line.wtsdPct)} over ${line.hands} hand${line.hands === 1 ? '' : 's'}. Click for details.`;
  return (
    <button className="player-hud" title={tip} onClick={onOpen}>
      {Math.round(line.vpipPct ?? 0)}/{Math.round(line.pfrPct ?? 0)}
      <span className="player-hud-hands"> · {line.hands}h</span>
    </button>
  );
}

function badgeVariant(position: Position): string {
  if (position === 'BTN') return 'button';
  if (position === 'SB' || position === 'BB') return 'blind';
  return 'seat';
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

function formatActionLabel(action: LastAction, limp?: LimpKind | null): string {
  const amt = action.amount !== undefined ? ` ${action.amount.toLocaleString()}` : '';
  switch (action.actionText) {
    case 'checks':       return 'CHECKED';
    case 'calls':        return `${limp === 'limp' ? 'LIMPED' : limp === 'complete' ? 'COMPLETED' : 'CALLED'}${amt}`;
    case 'bets':         return `BET${amt}`;
    case 'raises to':    return `RAISED TO${amt}`;
    case 'goes all-in for': return `ALL IN${amt}`;
    default:             return action.actionText.toUpperCase();
  }
}

export function PlayerSeat({ player, isCurrentTurn, isSelf, lastAction, limp, headsUp, stats, onOpenStats, sideBet, winLabel, glowFor }: Props) {
  const isFolded = player.status === 'folded';
  const isAllIn = player.status === 'all-in';
  const isOut = player.status === 'sitting-out';

  let statusLabel = '';
  if (isFolded) statusLabel = 'FOLDED';
  else if (isAllIn) statusLabel = 'ALL IN';
  else if (isOut) statusLabel = 'OUT';

  const isLastActor = lastAction?.playerId === player.id;
  // Don't show action label when a permanent status badge already covers it
  const actionLabel = isLastActor && !isFolded && !isOut ? formatActionLabel(lastAction!, limp) : null;

  const position = player.position;
  const positionTip = position
    ? `${POSITION_NAMES[position]}${headsUp && position === 'BTN' ? ' (also the small blind)' : ''}: ` +
      GUIDE_BY_ID[guideFor(position, headsUp)].summary
    : undefined;

  const badge = position && (
    <div className={`position-badge position-badge--${badgeVariant(position)}`} title={positionTip}>
      {position}
    </div>
  );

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
      <div className="player-cards">
        {player.cards.length === 0 ? (
          <>
            <CardComponent card={null} faceDown small />
            <CardComponent card={null} faceDown small />
          </>
        ) : (
          player.cards.map((c, i) => (
            <CardComponent key={i} card={c} faceDown={c === null} small glow={glowFor?.(c)} />
          ))
        )}
        {/* Bottom outer corner: the one part of a hand with no rank or suit you need to read.
            Yours sits beside your name instead, as neighbours crowd in on your cards. */}
        {!isSelf && badge}
      </div>

      <div className="player-info">
        {isSelf && badge}
        {sideBet !== undefined && <div className="player-bet player-bet--side">{fmtChips(sideBet)}</div>}
        <div className="player-name">
          {player.name}
          {player.isBot && <span className="bot-tag"> 🤖</span>}
          {!player.isConnected && <span className="offline-tag"> ⚪</span>}
        </div>
        <div className="player-chips">{fmtChips(player.chips)}</div>
        {stats && stats.hands > 0 && <StatsHud stats={stats} onOpen={onOpenStats} />}
        {winLabel
          ? <div key={winLabel} className="player-win-chance">{winLabel}</div>
          : statusLabel && <div className="player-status">{statusLabel}</div>}
        {actionLabel && <div className="player-action-label">{actionLabel}</div>}
      </div>
    </div>
  );
}
