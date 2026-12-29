import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameState } from '@poker/shared';
import { handKey } from '@poker/shared';
import { CardComponent } from './CardComponent';
import { PlayerSeat } from './PlayerSeat';
import { ActionPanel } from './ActionPanel';
import { HandHistoryList, HandHistoryPanel, type CompletedHand } from './HandHistoryPanel';
import { HandRankingsGuide, HandRankingsModal } from './HandRankingsGuide';
import { SettingsModal } from './SettingsModal';
import type { Settings } from '../settings';
import { OddsPanel } from './OddsPanel';
import { PositionGuide } from './PositionGuide';
import { PlayerStatsModal } from './PlayerStatsModal';
import { SessionSummaryCard } from './SessionSummaryCard';
import type { SessionData } from '../learning/sessionSummary';
import { guideFor, type GuideId } from '../learning/positionGuide';
import { seatLimp } from '../learning/limping';
import { glowFor, showdownWinnerIds, winningCardKeys } from '../learning/winningCards';
import { runoutHands, winLabels } from '../learning/winChance';
import { useTableMotion } from '../animation/useTableMotion';
import { DEFAULT_ASPECT, seatSpots, type BetLimits } from '../layout/tableLayout';
import { COMPACT_QUERY, PORTRAIT_QUERY, useMediaQuery } from '../layout/useMediaQuery';

interface Props {
  state: GameState;
  /** Events up to this number happened before we (re)connected, so they aren't animated */
  seenSeq: number;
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

/**
 * The element's width ÷ height, kept up to date as it resizes. `layout` changes when the
 * table is rebuilt (phone ↔ desktop), so the observer moves to the new element.
 */
function useAspect(ref: React.RefObject<HTMLElement | null>, fallback: number, layout: string): number {
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setAspect(Math.round((width / height) * 100) / 100);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, layout]);
  return aspect ?? fallback;
}

/** Room around the board for a bet chip, in pixels */
const CHIP_MARGIN = { x: 18, y: 10 };

/** An opponent's seat in pixels: face-down cards and a full name box, with stats and a status line */
const SEAT_SIZE = { desktop: { w: 124, h: 158 }, compact: { w: 72, h: 88 } };

/** What bets stay clear of (see BetLimits), kept up to date as the table or board resizes */
function useBetLimits(
  feltRef: React.RefObject<HTMLElement | null>,
  boardRef: React.RefObject<HTMLElement | null>,
  layout: 'desktop' | 'compact',
): BetLimits | undefined {
  const [limits, setLimits] = useState<BetLimits>();
  useEffect(() => {
    const felt = feltRef.current, board = boardRef.current;
    if (!felt || !board) return;
    const measure = () => {
      const fw = felt.clientWidth, fh = felt.clientHeight;
      if (!fw || !fh) return;
      // Rounded so small changes don't re-render the table
      const round = (n: number) => Math.round(n * 2) / 2;
      const pctX = (px: number) => round((px / fw) * 100), pctY = (px: number) => round((px / fh) * 100);
      const top = board.getBoundingClientRect().top - felt.getBoundingClientRect().top - felt.clientTop;
      const seat = SEAT_SIZE[layout];
      const next: BetLimits = {
        board: {
          hx: pctX(board.offsetWidth / 2 + CHIP_MARGIN.x),
          top: pctY(top - CHIP_MARGIN.y),
          bottom: pctY(top + board.offsetHeight + CHIP_MARGIN.y),
        },
        seat: { hx: pctX(seat.w / 2 + CHIP_MARGIN.x), hy: pctY(seat.h / 2 + CHIP_MARGIN.y) },
      };
      setLimits(l => (JSON.stringify(l) === JSON.stringify(next) ? l : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(felt);
    observer.observe(board);
    // The pot and winner lines under the board push it up on a desktop
    observer.observe(board.parentElement!);
    return () => observer.disconnect();
  }, [feltRef, boardRef, layout]);
  return limits;
}

function phaseName(state: GameState): string {
  return state.phase.charAt(0).toUpperCase() + state.phase.slice(1);
}

export function PokerTable({ state, seenSeq, handHistory, settings, onSettingsChange, session }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState<GuideId | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);
  // Phone-only panels
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rankingsOpen, setRankingsOpen] = useState(false);
  const [oddsExpanded, setOddsExpanded] = useState(false);

  const compact = useMediaQuery(COMPACT_QUERY);
  const portrait = useMediaQuery(PORTRAIT_QUERY);
  const tall = compact && portrait;

  const feltRef = useRef<HTMLDivElement>(null);
  const shape = tall ? 'tall' : compact ? 'landscape' : 'wide';
  const layout = compact ? 'compact' : 'desktop';
  const aspect = useAspect(feltRef, DEFAULT_ASPECT[shape], layout);
  const boardRef = useRef<HTMLDivElement>(null);
  const betLimits = useBetLimits(feltRef, boardRef, layout);
  const myIndex = state.players.findIndex(p => p.id === state.myPlayerId);
  const spots = seatSpots(state.players.length, myIndex, shape, aspect, betLimits);
  // Drawn from the top of the screen down: where seats crowd, a player's cards then cover the
  // bottom of the name box above, rather than that box covering their cards
  const drawOrder = spots.map((_, i) => i).sort((a, b) => spots[a].seat.y - spots[b].seat.y);
  const pot = totalPot(state);

  const motionLayerRef = useRef<HTMLDivElement>(null);
  useTableMotion(state, seenSeq, feltRef, motionLayerRef, id =>
    (compact && id === state.myPlayerId ? null : spots[state.players.findIndex(p => p.id === id)].bet));

  const headsUp = state.players.length === 2;
  const me = state.players[myIndex];
  const mySection = me?.position ? guideFor(me.position, headsUp) : undefined;
  const myCards = me?.cards.filter(c => c !== null) ?? [];
  const myHand = myCards.length === 2 ? handKey(myCards) : null;

  // Everyone all-in: each live seat shows its chance of winning. Worked out once per street.
  const liveHands = runoutHands(state);
  const runoutKey = liveHands && JSON.stringify([liveHands, state.communityCards]);
  const winChances = useMemo(
    () => (liveHands ? winLabels(liveHands, state.communityCards) : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runoutKey],
  );

  /** Close the phone menu and open one of the panels it lists */
  function fromMenu(open: () => void) {
    setMenuOpen(false);
    open();
  }

  const guideButtons = [
    { label: 'Session', open: () => setSessionOpen(true) },
    { label: 'Player Stats', open: () => setStatsOpen(true) },
    { label: 'Position Guide', open: () => setGuideOpen(mySection ?? 'BTN') },
  ];

  const winners = state.phase === 'showdown' && state.winners && (
    <div className="winners-display">
      {state.winners.map((w, i) => (
        <div key={i} className="winner-line">
          🏆 {w.playerName} wins {fmtChips(w.amount)}
          {w.handDescription ? ` — ${w.handDescription}` : ''}
        </div>
      ))}
    </div>
  );
  // At a showdown the winning five light up and the cards that didn't play fade
  const winKeys = state.phase === 'showdown' ? winningCardKeys(state.winners) : null;
  const winnerIds = showdownWinnerIds(state.winners);

  // On a phone, results go in the dock: under the board they would cover the revealed hands
  const winnersInDock = compact;

  const table = (
    <div
      ref={feltRef}
      className={[
        'felt-table',
        state.players.length >= 7 ? 'felt-table--crowded' : '',
        state.phase === 'showdown' ? 'felt-table--showdown' : '',
      ].filter(Boolean).join(' ')}
    >
      <div className="board-center">
        <div className="community-cards" ref={boardRef}>
          {Array.from({ length: 5 }).map((_, i) => (
            <CardComponent
              key={i}
              card={state.communityCards[i] ?? null}
              faceDown={i >= state.communityCards.length}
              // The flop's three cards turn one after another; the turn and river at once
              animDelay={i < 3 ? i * 100 : 0}
              glow={glowFor(state.communityCards[i] ?? null, winKeys, true)}
            />
          ))}
        </div>
        {pot > 0 && <div className="pot-display">Pot: {fmtChips(pot)}</div>}
        {!winnersInDock && winners}
      </div>

      {drawOrder.map(i => [state.players[i], i] as const).map(([player, i]) => (
        <div
          key={player.id}
          data-seat={player.id}
          // Left-hand seats put their badge on the left, out toward the rim
          className={[
            'seat-wrapper',
            spots[i].seat.x < 45 ? 'seat-wrapper--left' : '',
            player.id === state.myPlayerId ? 'seat-wrapper--self' : '',
          ].filter(Boolean).join(' ')}
          style={{ left: `${spots[i].seat.x}%`, top: `${spots[i].seat.y}%` }}
        >
          <PlayerSeat
            player={player}
            isCurrentTurn={i === state.currentPlayerIndex && !state.runout && state.phase !== 'showdown' && state.phase !== 'waiting'}
            isSelf={player.id === state.myPlayerId}
            lastAction={state.roundActions[player.id]}
            limp={state.phase === 'preflop' ? seatLimp(state.handLog, player.id) : null}
            headsUp={headsUp}
            stats={settings.showStats ? state.playerStats?.[player.id] : undefined}
            onOpenStats={() => setStatsOpen(true)}
            sideBet={compact && player.id === state.myPlayerId && player.bet > 0 ? player.bet : undefined}
            winLabel={winChances[player.id]}
            glowFor={card => glowFor(card, winKeys, winnerIds.has(player.id))}
          />
        </div>
      ))}

      {/* Bets sit between each seat and the pot. On a phone, yours sits beside your name instead:
          between you and the pot is where your big cards are. */}
      {state.players.map((player, i) => player.bet > 0 && !(compact && player.id === state.myPlayerId) && (
        <div
          key={player.id}
          data-bet={player.id}
          className="player-bet"
          style={{ left: `${spots[i].bet.x}%`, top: `${spots[i].bet.y}%` }}
        >
          {fmtChips(player.bet)}
        </div>
      ))}
      <div className="motion-layer" ref={motionLayerRef} aria-hidden="true" />
    </div>
  );

  // Keyed per decision so the raise slider resets to the new minimum each turn
  const actions = (
    <ActionPanel
      key={`${state.handNumber}-${state.phase}-${state.currentPlayerIndex}-${state.currentBet}`}
      state={state}
      showAdvice={settings.showOdds}
    />
  );

  return (
    <div className={['table-container', compact ? 'table-container--compact' : '', tall ? 'table-container--tall' : ''].filter(Boolean).join(' ')}>
      {compact ? (
        <>
          <div className="table-topbar">
            <button className="topbar-btn" onClick={() => setSettingsOpen(true)} aria-label="Settings">⚙</button>
            <span className="topbar-phase">
              {phaseName(state)} · #{state.handNumber} · {state.smallBlindAmount}/{state.bigBlindAmount}
            </span>
            <button className="topbar-btn" onClick={() => setMenuOpen(true)} aria-label="Menu">☰</button>
          </div>
          <div className="felt-area">{table}</div>
          <div className="table-dock">
            {settings.showOdds && (
              <OddsPanel
                state={state}
                onOpenPositionGuide={setGuideOpen}
                compact
                expanded={oddsExpanded}
                onToggle={() => setOddsExpanded(e => !e)}
              />
            )}
            {winnersInDock && winners}
            {actions}
          </div>
        </>
      ) : (
        <>
          {table}
          {actions}
          {settings.showOdds && <OddsPanel state={state} onOpenPositionGuide={setGuideOpen} />}

          <div className="phase-indicator">
            {phaseName(state)}
            {' · '}Hand #{state.handNumber}
            {' · '}Blinds {state.smallBlindAmount}/{state.bigBlindAmount}
          </div>
          <button className="settings-btn" onClick={() => setSettingsOpen(true)} aria-label="Settings">⚙</button>
          <HandHistoryPanel history={handHistory} />
          <div className="guide-buttons">
            {guideButtons.map(b => (
              <button key={b.label} className="rankings-btn" onClick={b.open}>{b.label}</button>
            ))}
            <HandRankingsGuide />
          </div>
        </>
      )}

      {menuOpen && (
        <div className="rankings-overlay sheet-overlay" onClick={() => setMenuOpen(false)}>
          <div className="table-menu" onClick={e => e.stopPropagation()}>
            <button className="table-menu-item" onClick={() => fromMenu(() => setHistoryOpen(true))}>
              📋 Hand history {handHistory.length > 0 && `(${handHistory.length})`}
            </button>
            {guideButtons.map(b => (
              <button key={b.label} className="table-menu-item" onClick={() => fromMenu(b.open)}>{b.label}</button>
            ))}
            <button className="table-menu-item" onClick={() => fromMenu(() => setRankingsOpen(true))}>Hand Rankings</button>
            <button className="table-menu-item table-menu-close" onClick={() => setMenuOpen(false)}>Close</button>
          </div>
        </div>
      )}
      {historyOpen && (
        <div className="rankings-overlay" onClick={() => setHistoryOpen(false)}>
          <div className="rankings-modal history-modal" onClick={e => e.stopPropagation()}>
            <div className="rankings-header">
              <span className="rankings-title">Hand history</span>
              <button className="rankings-close" onClick={() => setHistoryOpen(false)} aria-label="Close hand history">✕</button>
            </div>
            <HandHistoryList history={handHistory} />
          </div>
        </div>
      )}
      {rankingsOpen && <HandRankingsModal onClose={() => setRankingsOpen(false)} />}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={onSettingsChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}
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
