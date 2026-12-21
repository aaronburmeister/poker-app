import { useEffect, useRef, useState } from 'react';
import type { GameState } from '@poker/shared';
import { socket } from './socket';
import { MainMenu } from './components/MainMenu';
import { PokerTable } from './components/PokerTable';
import { GameOver } from './components/GameOver';
import type { CompletedHand } from './components/HandHistoryPanel';
import { loadSettings, saveSettings, type Settings } from './settings';
import { clearSeat, loadSeat } from './session';
import { captureDecision, reviewDecisions, type DecisionSnapshot } from './learning/handReview';

export default function App() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [handHistory, setHandHistory] = useState<CompletedHand[]>([]);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const lastSavedHand = useRef<number>(0);
  /** Advice snapshots for your decisions this hand, keyed by hand number and log position */
  const decisions = useRef(new Map<string, DecisionSnapshot>());

  useEffect(() => { saveSettings(settings); }, [settings]);

  useEffect(() => {
    // Every (re)connection — page refresh or dropped network — reclaims our seat if we had one
    function onConnect() {
      const seat = loadSeat();
      if (!seat) return;
      socket.emit('rejoin_room', seat, result => {
        if (!result.success) {
          clearSeat();
          setGameState(null);
          setError('Your previous game is no longer available.');
        }
      });
    }

    socket.on('connect', onConnect);
    socket.on('game_state', state => {
      if (state.phase === 'waiting') {
        // Lobby (new game or rematch): hand numbers start over
        lastSavedHand.current = 0;
        decisions.current.clear();
        setHandHistory(prev => (prev.length ? [] : prev));
      }
      // Record what the Odds Assistant would advise each time it's our turn
      const snapshot = captureDecision(state);
      if (snapshot) decisions.current.set(`${snapshot.handNumber}:${snapshot.logIndex}`, snapshot);

      // Capture completed hand at showdown, before state is overwritten
      if (
        state.phase === 'showdown' &&
        state.winners &&
        state.handNumber > lastSavedHand.current
      ) {
        lastSavedHand.current = state.handNumber;
        const me = state.players.find(p => p.id === state.myPlayerId);
        const myCards = me?.cards.filter((c): c is NonNullable<typeof c> => c !== null) ?? [];
        const mySnapshots = [...decisions.current.values()].filter(d => d.handNumber === state.handNumber);
        decisions.current.clear();
        setHandHistory(prev => [
          {
            handNumber: state.handNumber,
            log: state.handLog,
            winners: state.winners!,
            communityCards: state.communityCards,
            showdownHands: state.showdownHands,
            eliminatedPlayers: state.eliminatedThisHand ?? [],
            myCards: myCards.length === 2 ? myCards : undefined,
            myPosition: me?.position,
            review: reviewDecisions(mySnapshots, state.handLog, state.myPlayerId),
          },
          ...prev,
        ]);
      }
      setGameState(state);
      setError(null);
    });
    socket.on('error', msg => setError(msg));

    if (loadSeat() && !socket.connected) socket.connect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('game_state');
      socket.off('error');
    };
  }, []);

  // The server decides which cards we can see, so it needs our reveal preference
  const roomCode = gameState?.roomCode;
  const myPlayerId = gameState?.myPlayerId;
  useEffect(() => {
    if (roomCode && myPlayerId) {
      socket.emit('set_preferences', { revealAllHands: settings.revealAllHands });
    }
  }, [roomCode, myPlayerId, settings.revealAllHands]);

  function leaveTable() {
    socket.emit('leave_room');
    clearSeat();
    lastSavedHand.current = 0;
    setHandHistory([]);
    setGameState(null);
  }

  const phase = gameState?.phase;

  return (
    <div className="app">
      {error && (
        <div className="error-banner" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {!gameState || phase === 'waiting' ? (
        <MainMenu gameState={gameState} onLeave={leaveTable} />
      ) : phase === 'finished' ? (
        <GameOver state={gameState} onLeave={leaveTable} />
      ) : (
        <PokerTable state={gameState} handHistory={handHistory} settings={settings} onSettingsChange={setSettings} />
      )}
    </div>
  );
}
