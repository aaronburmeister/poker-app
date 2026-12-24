import type { GamePhase, GameState } from '@poker/shared';
import { baselineVpip, EMPTY_STATS, MIN_HANDS_FOR_READ, PERSONALITIES, readStyle, statLine } from '@poker/shared';
import {
  fmtAf, fmtPct, STAT_DEFINITIONS, STATS_INTRO_GAME_OVER, STATS_INTRO_IN_GAME, STYLE_COLOR, STYLE_GUIDE,
} from '../learning/statsGuide';

interface Props {
  state: GameState;
  onClose: () => void;
  /** Show the app's style read for each player. Only after the game: during play, the learner reads them. */
  showReads?: boolean;
}

const IN_HAND: GamePhase[] = ['preflop', 'flop', 'turn', 'river', 'showdown'];

export function PlayerStatsModal({ state, onClose, showReads = false }: Props) {
  // During a game, quote the benchmark for the current table size
  const inHand = IN_HAND.includes(state.phase);
  const dealtIn = state.players.filter(p => p.position).length;
  const typicalNow = inHand && dealtIn >= 2 ? Math.round(baselineVpip(dealtIn) * 100) : null;

  return (
    <div className="rankings-overlay" onClick={onClose}>
      <div className="rankings-modal stats-modal" onClick={e => e.stopPropagation()}>
        <div className="rankings-header">
          <span className="rankings-title">Player Stats</span>
          <button className="rankings-close" onClick={onClose} aria-label="Close player stats">✕</button>
        </div>

        <p className="stats-intro">{showReads ? STATS_INTRO_GAME_OVER : STATS_INTRO_IN_GAME}</p>

        <table className="stats-table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Hands</th>
              <th title="Voluntarily put money in pot">VPIP</th>
              <th title="Preflop raise">PFR</th>
              <th title="Aggression factor after the flop">AF</th>
              <th title="Went to showdown, after seeing the flop">WTSD</th>
              <th title="River rescues (+) and bad beats (−)">Luck</th>
              {showReads && <th>Plays like</th>}
            </tr>
          </thead>
          <tbody>
            {state.players.map(p => {
              const stats = state.playerStats?.[p.id] ?? EMPTY_STATS;
              const line = statLine(stats);
              const style = showReads ? readStyle(stats) : null;
              return (
                <tr key={p.id} className={p.id === state.myPlayerId ? 'stats-row--me' : ''}>
                  <td>{p.name}{p.id === state.myPlayerId && <span className="stats-you"> (you)</span>}</td>
                  <td>{line.hands}</td>
                  <td title={line.typicalVpipPct !== null ? `A solid player would play about ${Math.round(line.typicalVpipPct)}% at these table sizes` : undefined}>
                    {fmtPct(line.vpipPct)}
                  </td>
                  <td>{fmtPct(line.pfrPct)}</td>
                  <td>{fmtAf(line.af)}</td>
                  <td>{fmtPct(line.wtsdPct)}</td>
                  <td className="stats-luck">{stats.showdowns > 0 ? `+${stats.riverRescues} −${stats.badBeats}` : '–'}</td>
                  {showReads && (
                    <td>
                      {style
                        ? <span style={{ color: STYLE_COLOR[style] }}>{PERSONALITIES.find(x => x.id === style)!.name}</span>
                        : <span className="stats-muted">{MIN_HANDS_FOR_READ - line.hands} more hands</span>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="stats-muted stats-note">
          {typicalNow !== null
            ? `At this table size, a solid player's VPIP is about ${typicalNow}%. `
            : 'A solid player\'s VPIP is about 20–25% at 6 players, and higher at shorter tables. '}
          Bot labels describe how a bot is meant to play; if the numbers say otherwise, trust the numbers.
        </p>

        <div className="stats-section-title">What the numbers mean</div>
        <dl className="stats-defs">
          {STAT_DEFINITIONS.map(d => (
            <div key={d.name} className="stats-def">
              <dt><strong>{d.name}</strong> <span className="stats-muted">{d.full}</span></dt>
              <dd>{d.text}</dd>
            </div>
          ))}
        </dl>

        <div className="stats-section-title">Spotting and playing each style</div>
        <div className="stats-styles">
          {PERSONALITIES.map(p => (
            <div key={p.id} className="stats-style">
              <div className="stats-style-name" style={{ color: STYLE_COLOR[p.id] }}>{p.name}</div>
              <div><span className="stats-muted">Spot it: </span>{STYLE_GUIDE[p.id].spot}</div>
              <div><span className="stats-muted">Play against it: </span>{STYLE_GUIDE[p.id].counter}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
