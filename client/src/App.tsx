import { useEffect, useRef, useState } from 'react';
import type { GameState } from '@poker/shared';
import { socket } from './socket';
import { MainMenu } from './components/MainMenu';
import { PokerTable } from './components/PokerTable';
import { GameOver } from './components/GameOver';
import type { CompletedHand } from './components/HandHistoryPanel';
import { loadSettings, saveSettings, type Settings } from './settings';
import { clearSeat, loadSeat } from './session';

export default function App() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [handHistory, setHandHistory] = useState<CompletedHand[]>([]);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const lastSavedHand = useRef<number>(0);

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
        setHandHistory(prev => (prev.length ? [] : prev));
      }
      // Capture completed hand at showdown, before state is overwritten
      if (
        state.phase === 'showdown' &&
        state.winners &&
        state.handNumber > lastSavedHand.current
      ) {
        lastSavedHand.current = state.handNumber;
        setHandHistory(prev => [
          {
            handNumber: state.handNumber,
            log: state.handLog,
            winners: state.winners!,
            communityCards: state.communityCards,
            showdownHands: state.showdownHands,
            eliminatedPlayers: state.eliminatedThisHand ?? [],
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
