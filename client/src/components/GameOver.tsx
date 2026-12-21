import { useState } from 'react';
import type { GameState } from '@poker/shared';
import { socket } from '../socket';

interface Props {
  state: GameState;
  onLeave: () => void;
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

export function GameOver({ state, onLeave }: Props) {
  const [error, setError] = useState('');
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
    <div className="menu-container">
      <h1 className="menu-title">{iWon ? 'You win!' : 'Game over'}</h1>
      <p className="menu-subtitle">🏆 {info.winnerName} has all the chips</p>
      <div className="lobby-box">
        <ol className="standings">
          {info.standings.map(s => (
            <li
              key={s.playerId}
              className={`standing ${s.place === 1 ? 'standing--winner' : ''} ${s.playerId === state.myPlayerId ? 'standing--me' : ''}`}
            >
              <span className="standing-place">{ordinal(s.place)}</span>
              <span className="standing-name">{s.name}</span>
            </li>
          ))}
        </ol>
        {!isHost && <p className="lobby-hint">Waiting for the host to start a rematch…</p>}
        <div className="lobby-actions">
          <button className="btn btn-ghost" onClick={onLeave}>Leave table</button>
          {isHost && <button className="btn btn-primary" onClick={rematch}>Rematch</button>}
        </div>
        {error && <p className="form-error">{error}</p>}
      </div>
    </div>
  );
}
