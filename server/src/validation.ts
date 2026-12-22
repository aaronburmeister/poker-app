import type {
  BlindLevel, BotDifficulty, BotPersonalityChoice, BotPersonalityId, PlayerAction, PlayerPreferences, RoomOptions,
  SeatCredentials,
} from '@poker/shared';
import { BOT_DIFFICULTIES, PERSONALITIES } from '@poker/shared';

/**
 * Everything arriving over the socket is untrusted: these parse it into well-formed
 * values or throw an Error with a message fit to show the user.
 */

const MAX_NAME_LENGTH = 20;
const MAX_CHIPS = 10_000_000;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function int(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${field} must be a whole number between ${min} and ${max}`);
  }
  return v;
}

function str(v: unknown, field: string, maxLength = 64): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > maxLength) {
    throw new Error(`Invalid ${field}`);
  }
  return v;
}

export function parsePlayerName(v: unknown): string {
  const name = typeof v === 'string' ? v.trim() : '';
  if (!name) throw new Error('Name cannot be empty');
  if (name.length > MAX_NAME_LENGTH) throw new Error(`Name must be at most ${MAX_NAME_LENGTH} characters`);
  return name;
}

export function parseRoomCode(v: unknown): string {
  return str(v, 'room code', 6).toUpperCase();
}

export function parseId(v: unknown, field = 'id'): string {
  return str(v, field);
}

export function parseAction(v: unknown): PlayerAction {
  if (!isObject(v)) throw new Error('Invalid action');
  switch (v.type) {
    case 'FOLD':
    case 'CHECK':
    case 'CALL':
    case 'ALL_IN':
      return { type: v.type };
    case 'RAISE':
      return { type: 'RAISE', amount: int(v.amount, 'Raise amount', 1, MAX_CHIPS * 10) };
    default:
      throw new Error('Invalid action');
  }
}

function parseBlindLevel(v: unknown): BlindLevel {
  if (!isObject(v)) throw new Error('Invalid blind level');
  const small = int(v.small, 'Small blind', 1, MAX_CHIPS);
  const big = int(v.big, 'Big blind', 1, MAX_CHIPS);
  if (small > big) throw new Error('Small blind cannot exceed the big blind');
  return { small, big };
}

export function parseRoomOptions(v: unknown): RoomOptions {
  if (!isObject(v)) throw new Error('Invalid room options');
  const blindLevels = Array.isArray(v.blindLevels) ? v.blindLevels.map(parseBlindLevel) : [];
  if (blindLevels.length === 0 || blindLevels.length > 50) {
    throw new Error('Blind structure must have between 1 and 50 levels');
  }
  const startingChips = int(v.startingChips, 'Starting chips', 1, MAX_CHIPS);
  if (startingChips < blindLevels[0].big) {
    throw new Error('Starting chips must cover at least one big blind');
  }
  return {
    maxPlayers: int(v.maxPlayers, 'Max players', 2, 9),
    // The first level is authoritative; smallBlind/bigBlind mirror it
    smallBlind: blindLevels[0].small,
    bigBlind: blindLevels[0].big,
    startingChips,
    blindIncreaseInterval: int(v.blindIncreaseInterval, 'Blind increase interval', 0, 1000),
    blindLevels,
  };
}

export function parseDifficulty(v: unknown): BotDifficulty {
  const found = BOT_DIFFICULTIES.find(d => d.id === v);
  if (!found) throw new Error('Invalid bot difficulty');
  return found.id;
}

/** `add_bot` takes a difficulty, or `{ difficulty, name? }` */
export function parseAddBot(v: unknown): { difficulty: BotDifficulty; name?: string; personality: BotPersonalityChoice } {
  if (typeof v === 'string') return { difficulty: parseDifficulty(v), personality: 'random' };
  const o = (v ?? {}) as { difficulty?: unknown; name?: unknown; personality?: unknown };
  return {
    difficulty: parseDifficulty(o.difficulty),
    name: o.name === undefined ? undefined : parsePlayerName(o.name),
    personality: o.personality === undefined ? 'random' : parsePersonalityChoice(o.personality),
  };
}

/** A personality, or 'random' */
export function parsePersonalityChoice(v: unknown): BotPersonalityChoice {
  return v === 'random' ? 'random' : parsePersonality(v);
}

export function parsePersonality(v: unknown): BotPersonalityId {
  const found = PERSONALITIES.find(p => p.id === v);
  if (!found) throw new Error('Invalid personality');
  return found.id;
}

export function parsePreferences(v: unknown): PlayerPreferences {
  if (!isObject(v) || typeof v.revealAllHands !== 'boolean') throw new Error('Invalid preferences');
  return { revealAllHands: v.revealAllHands };
}

export function parseSeatCredentials(v: unknown): SeatCredentials {
  if (!isObject(v)) throw new Error('Invalid seat');
  return {
    roomCode: parseRoomCode(v.roomCode),
    playerId: parseId(v.playerId, 'player id'),
    token: parseId(v.token, 'token'),
  };
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
