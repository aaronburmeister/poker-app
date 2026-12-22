import type { BotDifficulty, BotPersonalityChoice } from '@poker/shared';
import { BOT_DIFFICULTIES, PERSONALITIES } from '@poker/shared';

export type TournamentSpeed = 'slow' | 'standard' | 'turbo';

export interface SavedBot {
  name: string;
  difficulty: BotDifficulty;
  /** Random stays Random: a fresh secret personality each game */
  personality: BotPersonalityChoice;
}

/** What the Create and Join screens and the lobby fill in from your last game */
export interface LobbySetup {
  playerName: string;
  startingChips: number;
  maxPlayers: number;
  /** "small/big", e.g. "10/20" */
  startingBlinds: string;
  /** Hands between blind increases; 0 = never */
  blindIncreaseInterval: number;
  tournamentSpeed: TournamentSpeed;
  /** The bots at the table when you last pressed Start, in seat order */
  bots: SavedBot[];
}

export const DEFAULT_LOBBY_SETUP: LobbySetup = {
  playerName: '',
  startingChips: 1000,
  maxPlayers: 6,
  startingBlinds: '10/20',
  blindIncreaseInterval: 0,
  tournamentSpeed: 'standard',
  bots: [],
};

const KEY = 'poker.lobby';
const MAX_NAME_LENGTH = 20;
const SPEEDS: TournamentSpeed[] = ['slow', 'standard', 'turbo'];

function int(v: unknown, min: number, max: number): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
}

function name(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= MAX_NAME_LENGTH ? s : undefined;
}

/**
 * Read a stored setup, keeping each field only if it's valid and falling back to the
 * default otherwise, so an old or edited entry never breaks the forms.
 * `blindOptions` lists the starting blinds the Create screen offers.
 */
export function parseLobbySetup(raw: unknown, blindOptions: string[]): LobbySetup {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_LOBBY_SETUP;
  const bots = Array.isArray(o.bots) ? o.bots : [];
  return {
    playerName: name(o.playerName) ?? d.playerName,
    startingChips: int(o.startingChips, 100, 10_000_000) ?? d.startingChips,
    maxPlayers: int(o.maxPlayers, 2, 9) ?? d.maxPlayers,
    startingBlinds: typeof o.startingBlinds === 'string' && blindOptions.includes(o.startingBlinds)
      ? o.startingBlinds : d.startingBlinds,
    blindIncreaseInterval: int(o.blindIncreaseInterval, 0, 1000) ?? d.blindIncreaseInterval,
    tournamentSpeed: SPEEDS.includes(o.tournamentSpeed as TournamentSpeed)
      ? o.tournamentSpeed as TournamentSpeed : d.tournamentSpeed,
    bots: bots.slice(0, 8).flatMap(b => {
      const n = name((b as SavedBot)?.name);
      const difficulty = BOT_DIFFICULTIES.find(x => x.id === (b as SavedBot)?.difficulty)?.id;
      const personality = PERSONALITIES.find(x => x.id === (b as SavedBot)?.personality)?.id ?? 'random';
      return n && difficulty ? [{ name: n, difficulty, personality }] : [];
    }),
  };
}

/** The first saved bot whose name nobody at the table has yet */
export function nextSavedBot(saved: SavedBot[], namesAtTable: string[]): SavedBot | undefined {
  const taken = new Set(namesAtTable.map(n => n.toLowerCase()));
  return saved.find(b => !taken.has(b.name.toLowerCase()));
}

export function loadLobbySetup(blindOptions: string[]): LobbySetup {
  try {
    return parseLobbySetup(JSON.parse(localStorage.getItem(KEY) ?? '{}'), blindOptions);
  } catch {
    return { ...DEFAULT_LOBBY_SETUP };
  }
}

/** Save some fields, keeping the rest of what's stored */
export function saveLobbySetup(changes: Partial<LobbySetup>, blindOptions: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadLobbySetup(blindOptions), ...changes }));
  } catch {
    // Storage full or blocked (private browsing): nothing to remember, nothing breaks
  }
}
