import { useState } from 'react';
import type { GameState, PlayerStats } from '@poker/shared';
import { MIN_HANDS_FOR_READ, PERSONALITIES, readStyle, statLine } from '@poker/shared';
import { socket } from '../socket';
import { PlayerStatsModal } from './PlayerStatsModal';
import { SessionSummaryCard } from './SessionSummaryCard';
import type { SessionData } from '../learning/sessionSummary';
import { fmtAf, fmtPct, STYLE_COLOR } from '../learning/statsGuide';

interface Props {
  state: GameState;
  onLeave: () => void;
  session: SessionData | null;
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

const personalityName = (id: string | undefined) => PERSONALITIES.find(p => p.id === id)?.name;

/** "VPIP 24% · PFR 18% · AF 2.1 · WTSD 28% · 63 hands", then the style read */
function StandingStats({ stats, botPersonality, dealtAtRandom }: {
  stats: PlayerStats | undefined;
  botPersonality?: string;
  /** The bot's personality was Random, so this is the reveal */
  dealtAtRandom?: boolean;
}) {
  if (!stats || stats.hands === 0) return <div className="standing-stats stats-muted">No hands played</div>;
  const line = statLine(stats);
  const style = readStyle(stats);
  const label = personalityName(botPersonality);
  return (
    <div className="standing-stats">
      <div>
        VPIP {fmtPct(line.vpipPct)} · PFR {fmtPct(line.pfrPct)} · AF {fmtAf(line.af)} · WTSD {fmtPct(line.wtsdPct)}
        <span className="stats-muted"> · {line.hands} hand{line.hands === 1 ? '' : 's'}</span>
      </div>
      <div>
        {style ? (
          <>Played like a <strong style={{ color: STYLE_COLOR[style] }}>{personalityName(style)}</strong></>
        ) : (
          <span className="stats-muted">Too few hands for a read ({MIN_HANDS_FOR_READ} needed)</span>
        )}
        {label && (
          <span className="stats-muted">
            {' '}· {dealtAtRandom ? 'was secretly a' : 'bot set to'} {label}{style && personalityName(style) === label ? ' ✓' : ''}
          </span>
        )}
      </div>
    </div>
  );
}

export function GameOver({ state, onLeave, session }: Props) {
  const [error, setError] = useState('');
  const [statsOpen, setStatsOpen] = useState(false);
  const info = state.gameOver;
  if (!info) return null;

  const isHost = state.hostId === state.myPlayerId;
  const iWon = info.winnerId === state.myPlayerId;

  function rematch() {
    setError('');
    socket.emit('rematch', result => {
      if (!result.success) setError(result.error ?? 'Could not start a rematch');
    });
  }

  return (
    <div className="menu-container game-over">
      <h1 className="menu-title">{iWon ? 'You win!' : 'Game over'}</h1>
      <p className="menu-subtitle">🏆 {info.winnerName} has all the chips</p>
      <SessionSummaryCard session={session} />
      <div className="lobby-box">
        <ol className="standings">
          {info.standings.map(s => {
            const player = state.players.find(p => p.id === s.playerId);
            return (
              <li
                key={s.playerId}
                className={`standing ${s.place === 1 ? 'standing--winner' : ''} ${s.playerId === state.myPlayerId ? 'standing--me' : ''}`}
              >
                <span className="standing-place">{ordinal(s.place)}</span>
                <div className="standing-body">
                  <span className="standing-name">
                    {s.name}{s.playerId === state.myPlayerId && <span className="stats-you"> (you)</span>}
                  </span>
                  <StandingStats
                    stats={state.playerStats?.[s.playerId]}
                    botPersonality={player?.isBot ? player.personality : undefined}
                    dealtAtRandom={player?.isBot && player.personalityRandom}
                  />
                </div>
              </li>
            );
          })}
        </ol>
        <button className="btn btn-sm btn-ghost stats-explain-btn" onClick={() => setStatsOpen(true)}>
          What do these numbers mean?
        </button>
        {!isHost && <p className="lobby-hint">Waiting for the host to start a rematch…</p>}
        <div className="lobby-actions">
          <button className="btn btn-ghost" onClick={onLeave}>Leave table</button>
          {isHost && <button className="btn btn-primary" onClick={rematch}>Rematch</button>}
        </div>
        {error && <p className="form-error">{error}</p>}
      </div>
      {statsOpen && <PlayerStatsModal state={state} onClose={() => setStatsOpen(false)} showReads />}
    </div>
  );
}
