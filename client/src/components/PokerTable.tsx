import { useState } from 'react';
import type { GameState, PlayerState } from '@poker/shared';
import { handKey } from '@poker/shared';
import { CardComponent } from './CardComponent';
import { PlayerSeat } from './PlayerSeat';
import { ActionPanel } from './ActionPanel';
import { HandHistoryPanel, type CompletedHand } from './HandHistoryPanel';
import { HandRankingsGuide } from './HandRankingsGuide';
import { SettingsModal } from './SettingsModal';
import type { Settings } from '../settings';
import { OddsPanel } from './OddsPanel';
import { PositionGuide } from './PositionGuide';
import { PlayerStatsModal } from './PlayerStatsModal';
import { SessionSummaryCard } from './SessionSummaryCard';
import type { SessionData } from '../learning/sessionSummary';
import { guideFor, type GuideId } from '../learning/positionGuide';

interface Props {
  state: GameState;
  handHistory: CompletedHand[];
  settings: Settings;
  onSettingsChange: (s: Settings) => void;
  session: SessionData | null;
}

function fmtChips(n: number): string {
  return n.toLocaleString();
}

function totalPot(state: GameState): number {
  return state.pots.reduce((s, p) => s + p.amount, 0);
}

function seatCoordinates(players: PlayerState[], myId: string): { x: number; y: number }[] {
  const n = players.length;
  const myIdx = players.findIndex(p => p.id === myId);
  const cx = 50, cy = 50, rx = 42, ry = 38;

  return players.map((_, i) => {
    const offset = myIdx >= 0 ? myIdx : 0;
    const angle = (2 * Math.PI * (i - offset)) / n - Math.PI / 2;
    return {
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
    };
  });
}

export function PokerTable({ state, handHistory, settings, onSettingsChange, session }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState<GuideId | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);
  const seatCoords = seatCoordinates(state.players, state.myPlayerId);
  const pot = totalPot(state);

  const headsUp = state.players.length === 2;
  const me = state.players.find(p => p.id === state.myPlayerId);
  const mySection = me?.position ? guideFor(me.position, headsUp) : undefined;
  const myCards = me?.cards.filter(c => c !== null) ?? [];
  const myHand = myCards.length === 2 ? handKey(myCards) : null;

  return (
    <div className="table-container">
      {/* Felt table */}
      <div className="felt-table">
        <div className="board-center">
          <div className="community-cards">
            {Array.from({ length: 5 }).map((_, i) => (
              <CardComponent key={i} card={state.communityCards[i] ?? null} faceDown={i >= state.communityCards.length} animDelay={i * 100} />
            ))}
          </div>
          {pot > 0 && <div className="pot-display">Pot: {fmtChips(pot)}</div>}
          {state.phase === 'showdown' && state.winners && (
            <div className="winners-display">
              {state.winners.map((w, i) => (
                <div key={i} className="winner-line">
                  🏆 {w.playerName} wins {fmtChips(w.amount)}
                  {w.handDescription ? ` — ${w.handDescription}` : ''}
                </div>
              ))}
            </div>
          )}
        </div>

        {state.players.map((player, i) => (
          <div
            key={player.id}
            className="seat-wrapper"
            style={{ left: `${seatCoords[i].x}%`, top: `${seatCoords[i].y}%` }}
          >
            <PlayerSeat
              player={player}
              isCurrentTurn={i === state.currentPlayerIndex && state.phase !== 'showdown' && state.phase !== 'waiting'}
              isSelf={player.id === state.myPlayerId}
              lastAction={state.roundActions[player.id]}
              headsUp={headsUp}
              stats={settings.showStats ? state.playerStats?.[player.id] : undefined}
              onOpenStats={() => setStatsOpen(true)}
            />
          </div>
        ))}
      </div>

      {/* Action controls + odds panel */}
      {/* Keyed per decision so the raise slider resets to the new minimum each turn */}
      <ActionPanel
        key={`${state.handNumber}-${state.phase}-${state.currentPlayerIndex}-${state.currentBet}`}
        state={state}
      />
      {settings.showOdds && <OddsPanel state={state} onOpenPositionGuide={setGuideOpen} />}

      {/* Phase indicator */}
      <div className="phase-indicator">
        {state.phase.charAt(0).toUpperCase() + state.phase.slice(1)}
        {' · '}Hand #{state.handNumber}
        {' · '}Blinds {state.smallBlindAmount}/{state.bigBlindAmount}
      </div>

      {/* Settings button */}
      <button className="settings-btn" onClick={() => setSettingsOpen(true)}>⚙</button>
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={onSettingsChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Hand history panel */}
      <HandHistoryPanel history={handHistory} />

      {/* Reference guides */}
      <div className="guide-buttons">
        <button className="rankings-btn" onClick={() => setSessionOpen(true)}>
          Session
        </button>
        <button className="rankings-btn" onClick={() => setStatsOpen(true)}>
          Player Stats
        </button>
        <button className="rankings-btn" onClick={() => setGuideOpen(mySection ?? 'BTN')}>
          Position Guide
        </button>
        <HandRankingsGuide />
      </div>
      {statsOpen && <PlayerStatsModal state={state} onClose={() => setStatsOpen(false)} />}
      {sessionOpen && (
        <div className="rankings-overlay" onClick={() => setSessionOpen(false)}>
          <div className="rankings-modal session-modal" onClick={e => e.stopPropagation()}>
            <div className="rankings-header">
              <span className="rankings-title">Your session</span>
              <button className="rankings-close" onClick={() => setSessionOpen(false)} aria-label="Close session summary">✕</button>
            </div>
            <SessionSummaryCard session={session} />
          </div>
        </div>
      )}
      {guideOpen && (
        <PositionGuide
          selected={guideOpen}
          onSelect={setGuideOpen}
          onClose={() => setGuideOpen(null)}
          mySection={mySection}
          myHand={myHand}
        />
      )}
    </div>
  );
}
