import { useState, FormEvent } from 'react';
import type { BlindLevel, BotDifficulty, BotPersonalityChoice, GameState, RoomOptions, SeatAck } from '@poker/shared';
import { BOT_DIFFICULTIES, DEFAULT_BOT_DIFFICULTY, PERSONALITIES } from '@poker/shared';
import { socket } from '../socket';
import { saveSeat } from '../session';
import { loadLobbySetup, nextSavedBot, saveLobbySetup, type SavedBot, type TournamentSpeed } from '../lobbyMemory';
import { DrillMode } from './DrillMode';

// ── Blind structure data ──────────────────────────────────────────────────────

const SLOW_LEVELS: BlindLevel[] = [
  { small: 10, big: 20 }, { small: 15, big: 30 }, { small: 20, big: 40 },
  { small: 25, big: 50 }, { small: 40, big: 80 }, { small: 50, big: 100 },
  { small: 75, big: 150 }, { small: 100, big: 200 }, { small: 150, big: 300 },
  { small: 200, big: 400 }, { small: 300, big: 600 }, { small: 500, big: 1000 },
];
const STANDARD_LEVELS: BlindLevel[] = [
  { small: 10, big: 20 }, { small: 20, big: 40 }, { small: 25, big: 50 },
  { small: 50, big: 100 }, { small: 100, big: 200 }, { small: 150, big: 300 },
  { small: 300, big: 600 }, { small: 500, big: 1000 },
];
const TURBO_LEVELS: BlindLevel[] = [
  { small: 10, big: 20 }, { small: 25, big: 50 }, { small: 75, big: 150 },
  { small: 100, big: 200 }, { small: 200, big: 400 }, { small: 500, big: 1000 },
];
const SPEED_LEVELS: Record<TournamentSpeed, BlindLevel[]> = {
  slow: SLOW_LEVELS, standard: STANDARD_LEVELS, turbo: TURBO_LEVELS,
};
const SPEED_LABELS: Record<TournamentSpeed, string> = {
  slow: 'Slow — gradual steps, long game',
  standard: 'Standard — balanced progression',
  turbo: 'Turbo — large jumps, fast finish',
};

const STARTING_BLIND_OPTIONS = [
  { label: '10 / 20', small: 10, big: 20 },
  { label: '25 / 50', small: 25, big: 50 },
  { label: '100 / 200', small: 100, big: 200 },
];

const BLIND_KEYS = STARTING_BLIND_OPTIONS.map(o => `${o.small}/${o.big}`);

function computeBlindLevels(small: number, big: number, speed: TournamentSpeed, interval: number): BlindLevel[] {
  if (interval === 0) return [{ small, big }];
  const levels = SPEED_LEVELS[speed];
  const startIdx = levels.findIndex(l => l.small === small && l.big === big);
  return startIdx >= 0 ? levels.slice(startIdx) : [{ small, big }];
}

interface Props {
  gameState: GameState | null;
  onLeave: () => void;
}

/** Room options from the setup remembered from your last game (or the defaults) */
function optionsFrom(setup: ReturnType<typeof loadLobbySetup>): RoomOptions {
  const [small, big] = setup.startingBlinds.split('/').map(Number);
  return {
    maxPlayers: setup.maxPlayers,
    smallBlind: small,
    bigBlind: big,
    startingChips: setup.startingChips,
    blindIncreaseInterval: setup.blindIncreaseInterval,
    blindLevels: computeBlindLevels(small, big, setup.tournamentSpeed, setup.blindIncreaseInterval),
  };
}

type Screen = 'home' | 'create' | 'join' | 'drills';

const RANDOM_DESCRIPTION =
  'Random: dealt a secret personality. Read it from how the bot plays; it is revealed when the game ends.';

export function MainMenu({ gameState, onLeave }: Props) {
  // Your name, the table setup and the bots from last time, filled back in
  const [saved] = useState(() => loadLobbySetup(BLIND_KEYS));
  const [savedBots, setSavedBots] = useState<SavedBot[]>(saved.bots);
  const [screen, setScreen] = useState<Screen>('home');
  const [playerName, setPlayerName] = useState(saved.playerName);
  const [roomCode, setRoomCode] = useState('');
  const [options, setOptions] = useState<RoomOptions>(() => optionsFrom(saved));
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  const [renamingBotId, setRenamingBotId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [startingBlindsKey, setStartingBlindsKey] = useState(saved.startingBlinds);
  const [tournamentSpeed, setTournamentSpeed] = useState<TournamentSpeed>(saved.tournamentSpeed);

  function updateBlindSelection(blindKey: string, speed: TournamentSpeed, interval: number) {
    const found = STARTING_BLIND_OPTIONS.find(o => `${o.small}/${o.big}` === blindKey)
      ?? STARTING_BLIND_OPTIONS[0];
    setOptions(o => ({
      ...o,
      smallBlind: found.small,
      bigBlind: found.big,
      blindLevels: computeBlindLevels(found.small, found.big, speed, interval),
    }));
  }

  // Whenever the server says we're in a lobby, show it
  const inLobby = gameState?.phase === 'waiting';
  const isHost = inLobby && gameState?.myPlayerId === gameState?.hostId;

  function connect() {
    if (!socket.connected) socket.connect();
  }

  /** Remember the seat so a refresh can reclaim it */
  function onSeated(fallbackError: string) {
    return (result: SeatAck) => {
      setLoading(false);
      if (result.success && result.roomCode && result.playerId && result.token) {
        saveSeat({ roomCode: result.roomCode, playerId: result.playerId, token: result.token });
      } else {
        setLocalError(result.error ?? fallbackError);
      }
    };
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!playerName.trim()) return;
    saveLobbySetup({
      playerName: playerName.trim(),
      startingChips: options.startingChips,
      maxPlayers: options.maxPlayers,
      startingBlinds: startingBlindsKey,
      blindIncreaseInterval: options.blindIncreaseInterval,
      tournamentSpeed,
    }, BLIND_KEYS);
    connect();
    setLoading(true);
    setLocalError('');
    socket.emit('create_room', { playerName: playerName.trim(), options }, onSeated('Failed to create room'));
  }

  function handleJoin(e: FormEvent) {
    e.preventDefault();
    if (!playerName.trim() || !roomCode.trim()) return;
    saveLobbySetup({ playerName: playerName.trim() }, BLIND_KEYS);
    connect();
    setLoading(true);
    setLocalError('');
    socket.emit(
      'join_room',
      { roomCode: roomCode.trim().toUpperCase(), playerName: playerName.trim() },
      onSeated('Failed to join room'),
    );
  }

  function handleStartGame() {
    // Remember this lineup, so next time "+ Add Bot" brings the same bots back
    const bots = (gameState?.players ?? [])
      .filter(p => p.isBot)
      .map(p => ({
        name: p.name,
        difficulty: p.difficulty ?? DEFAULT_BOT_DIFFICULTY,
        personality: (p.personalityRandom || !p.personality ? 'random' : p.personality) as BotPersonalityChoice,
      }));
    saveLobbySetup({ bots }, BLIND_KEYS);
    setSavedBots(bots);
    socket.emit('start_game', result => {
      if (!result.success) setLocalError(result.error ?? 'Failed to start game');
    });
  }

  function handleAddBot(next: SavedBot | undefined) {
    socket.emit('add_bot', next ?? DEFAULT_BOT_DIFFICULTY);
  }

  function handleRemoveBot(botId: string) {
    socket.emit('remove_bot', botId);
  }

  function startRename(botId: string, currentName: string) {
    setRenamingBotId(botId);
    setRenameValue(currentName);
  }

  function commitRename(botId: string) {
    const trimmed = renameValue.trim();
    if (trimmed) socket.emit('rename_bot', { botId, name: trimmed });
    setRenamingBotId(null);
  }

  function handleSetDifficulty(botId: string, difficulty: BotDifficulty) {
    socket.emit('set_bot_difficulty', { botId, difficulty });
  }

  function handleSetPersonality(botId: string, personality: BotPersonalityChoice) {
    socket.emit('set_bot_personality', { botId, personality });
  }

  // ── Lobby screen ──────────────────────────────────────────────────────────
  if (inLobby && gameState) {
    const nextBot = nextSavedBot(savedBots, gameState.players.map(p => p.name));
    return (
      <div className="menu-container">
        <h1 className="menu-title">Texas Hold'em</h1>
        <div className="lobby-box">
          <div className="lobby-code">
            Room Code: <span className="code-badge">{gameState.roomCode}</span>
          </div>
          <p className="lobby-hint">Share this code with friends to join.</p>
          <ul className="lobby-players">
            {gameState.players.map(p => (
              <li key={p.id} className="lobby-player">
                {/* Name row */}
                <div className="lobby-player-top">
                  {p.isBot && isHost && renamingBotId === p.id ? (
                    <form
                      className="rename-form"
                      onSubmit={e => { e.preventDefault(); commitRename(p.id); }}
                    >
                      <input
                        className="rename-input"
                        value={renameValue}
                        onChange={e => setRenameValue(e.target.value)}
                        maxLength={20}
                        autoFocus
                      />
                      <button type="submit" className="btn btn-sm btn-primary">✓</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRenamingBotId(null)}>✕</button>
                    </form>
                  ) : (
                    <>
                      <span>{p.name}{p.isBot && ' 🤖'}</span>
                      <div className="lobby-player-actions">
                        {p.isBot && isHost && (
                          <>
                            <button className="btn btn-sm btn-ghost" onClick={() => startRename(p.id, p.name)}>Rename</button>
                            <button className="btn btn-sm btn-danger" onClick={() => handleRemoveBot(p.id)}>Remove</button>
                          </>
                        )}
                        {!p.isBot && p.id === gameState.hostId && (
                          <span className="host-badge">HOST</span>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Difficulty and personality (bots only), e.g. "Beginner TAG" */}
                {p.isBot && (() => {
                  const difficulty = BOT_DIFFICULTIES.find(d => d.id === (p.difficulty ?? DEFAULT_BOT_DIFFICULTY));
                  const random = p.personalityRandom || !p.personality;
                  const personality = random ? undefined : PERSONALITIES.find(pers => pers.id === p.personality);
                  return (
                    <div className="bot-selects">
                      <select
                        className="personality-select"
                        aria-label="Difficulty"
                        title={difficulty?.description}
                        value={p.difficulty ?? DEFAULT_BOT_DIFFICULTY}
                        disabled={!isHost}
                        onChange={e => handleSetDifficulty(p.id, e.target.value as BotDifficulty)}
                      >
                        {BOT_DIFFICULTIES.map(d => (
                          <option key={d.id} value={d.id} title={d.description}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      <select
                        className="personality-select"
                        aria-label="Personality"
                        title={personality?.description ?? RANDOM_DESCRIPTION}
                        value={random ? 'random' : p.personality}
                        disabled={!isHost}
                        onChange={e => handleSetPersonality(p.id, e.target.value as BotPersonalityChoice)}
                      >
                        <option value="random" title={RANDOM_DESCRIPTION}>Random</option>
                        {PERSONALITIES.map(pers => (
                          <option key={pers.id} value={pers.id} title={pers.description}>
                            {pers.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })()}
              </li>
            ))}
          </ul>
          <div className="lobby-actions">
            <button className="btn btn-ghost" onClick={() => { setScreen('home'); onLeave(); }}>
              Leave
            </button>
            {isHost && (
              <button
                className="btn btn-secondary"
                onClick={() => handleAddBot(nextBot)}
                title={nextBot ? `${nextBot.name} played with you last game` : undefined}
              >
                + Add {nextBot?.name ?? 'Bot'}
              </button>
            )}
            {isHost && (
              <button
                className="btn btn-primary"
                onClick={handleStartGame}
                disabled={gameState.players.length < 2}
              >
                Start Game
              </button>
            )}
          </div>
          {!isHost && <p className="lobby-hint">Waiting for the host to start the game…</p>}
          {localError && <p className="form-error">{localError}</p>}
        </div>
      </div>
    );
  }

  // ── Practice drills (no table needed) ─────────────────────────────────────
  if (screen === 'drills') {
    return <DrillMode onExit={() => setScreen('home')} />;
  }

  // ── Home screen ───────────────────────────────────────────────────────────
  if (screen === 'home') {
    return (
      <div className="menu-container">
        <h1 className="menu-title">♠ Poker</h1>
        <p className="menu-subtitle">Texas Hold'em</p>
        <div className="menu-buttons">
          <button className="btn btn-primary btn-large" onClick={() => setScreen('create')}>
            Create Game
          </button>
          <button className="btn btn-secondary btn-large" onClick={() => setScreen('join')}>
            Join Game
          </button>
          <button className="btn btn-ghost btn-large" onClick={() => setScreen('drills')}>
            Practice Drills
          </button>
        </div>
      </div>
    );
  }

  // ── Create screen ─────────────────────────────────────────────────────────
  if (screen === 'create') {
    return (
      <div className="menu-container">
        <h1 className="menu-title">Create Game</h1>
        <form className="menu-form" onSubmit={handleCreate}>

          {/* Player Details */}
          <div className="form-section-title">Player Details</div>
          <label>
            Your name
            <input
              value={playerName}
              onChange={e => setPlayerName(e.target.value)}
              placeholder="Enter name"
              maxLength={20}
              required
            />
          </label>

          {/* Table Settings */}
          <div className="form-section-title">Table Settings</div>
          <label>
            Starting chips
            <input
              type="number"
              value={options.startingChips}
              onChange={e => setOptions(o => ({ ...o, startingChips: Number(e.target.value) }))}
              min={100}
              step={100}
            />
          </label>
          <label>
            Max players
            <input
              type="number"
              value={options.maxPlayers}
              onChange={e => setOptions(o => ({ ...o, maxPlayers: Number(e.target.value) }))}
              min={2}
              max={9}
            />
          </label>

          {/* Tournament Structure */}
          <div className="form-section-title">Tournament Structure</div>
          <label>
            Starting blinds
            <select
              value={startingBlindsKey}
              onChange={e => {
                const key = e.target.value;
                setStartingBlindsKey(key);
                updateBlindSelection(key, tournamentSpeed, options.blindIncreaseInterval);
              }}
            >
              {STARTING_BLIND_OPTIONS.map(o => (
                <option key={o.label} value={`${o.small}/${o.big}`}>{o.label}</option>
              ))}
            </select>
          </label>
          <label>
            Increase blinds every (hands)
            <input
              type="number"
              value={options.blindIncreaseInterval}
              onChange={e => {
                const interval = Number(e.target.value);
                setOptions(o => ({ ...o, blindIncreaseInterval: interval }));
                updateBlindSelection(startingBlindsKey, tournamentSpeed, interval);
              }}
              min={0}
              step={1}
              placeholder="0 = never"
            />
          </label>
          {options.blindIncreaseInterval > 0 && (
            <label>
              Tournament speed
              <select
                value={tournamentSpeed}
                onChange={e => {
                  const speed = e.target.value as TournamentSpeed;
                  setTournamentSpeed(speed);
                  updateBlindSelection(startingBlindsKey, speed, options.blindIncreaseInterval);
                }}
              >
                {(Object.keys(SPEED_LABELS) as TournamentSpeed[]).map(s => (
                  <option key={s} value={s}>{SPEED_LABELS[s]}</option>
                ))}
              </select>
            </label>
          )}

          {localError && <p className="form-error">{localError}</p>}
          <div className="form-row">
            <button type="button" className="btn btn-ghost" onClick={() => setScreen('home')}>
              Back
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ── Join screen ───────────────────────────────────────────────────────────
  return (
    <div className="menu-container">
      <h1 className="menu-title">Join Game</h1>
      <form className="menu-form" onSubmit={handleJoin}>
        <label>
          Your name
          <input
            value={playerName}
            onChange={e => setPlayerName(e.target.value)}
            placeholder="Enter name"
            maxLength={20}
            required
          />
        </label>
        <label>
          Room code
          <input
            value={roomCode}
            onChange={e => setRoomCode(e.target.value.toUpperCase())}
            placeholder="XXXXXX"
            maxLength={6}
            style={{ textTransform: 'uppercase', letterSpacing: '0.15em' }}
            required
          />
        </label>
        {localError && <p className="form-error">{localError}</p>}
        <div className="form-row">
          <button type="button" className="btn btn-ghost" onClick={() => setScreen('home')}>
            Back
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Joining…' : 'Join'}
          </button>
        </div>
      </form>
    </div>
  );
}
