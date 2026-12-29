import type { GameEvent } from './gameEvents';
import type { Position } from './positions';
import type { PlayerStats } from './stats';

// 'T' = Ten (two-char rank avoided for type safety; display layer renders it as "10")
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';

export interface Card {
  rank: Rank;
  suit: Suit;
}

export type PlayerStatus = 'active' | 'folded' | 'all-in' | 'sitting-out';

export interface PlayerState {
  id: string;
  name: string;
  chips: number;
  bet: number;
  totalBetThisHand: number;
  status: PlayerStatus;
  isBot: boolean;
  isConnected: boolean;
  seatIndex: number;
  /** null entries are face-down cards (opponent's hidden hole cards) */
  cards: (Card | null)[];
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  /** Seat position for the current hand (absent in the lobby and for players not dealt in) */
  position?: Position;
  /** Only set for bot players. Hidden (absent) in the lobby when it was dealt at random. */
  personality?: BotPersonalityId;
  /** Only set for bot players: the personality was dealt at random, and stays secret until the game ends */
  personalityRandom?: boolean;
  /** Only set for bot players, in the lobby */
  difficulty?: BotDifficulty;
}

/**
 * 'waiting'  — lobby, before the first hand
 * 'finished' — one player has all the chips; see GameState.gameOver
 */
export type GamePhase = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'finished';

export interface PotInfo {
  amount: number;
  eligiblePlayerIds: string[];
}

export interface WinnerInfo {
  playerId: string;
  playerName: string;
  amount: number;
  handDescription?: string;
  cards?: Card[];
}

export interface LastAction {
  playerId: string;
  actionText: string;
  amount?: number;
}

export interface HandLogEntry {
  street: GamePhase;
  /** Absent for street markers */
  playerId?: string;
  playerName: string;
  actionText: string;
  amount?: number;
  /** If true, only the street header is rendered — no action row (used for all-in board run-outs) */
  isStreetMarker?: boolean;
}

export interface ShowdownHandInfo {
  playerName: string;
  cards: Card[];
  /** Absent when the hand ended before the flop (no 5-card hand to describe) */
  handDescription?: string;
  /** True for a hand that was folded — only sent to viewers with `revealAllHands` on */
  folded?: boolean;
}

/** Per-player settings the server needs to know about */
export interface PlayerPreferences {
  /**
   * Show every player's hole cards when a hand ends — including folded hands and
   * uncontested winners. Not standard poker; a learning aid.
   */
  revealAllHands: boolean;
}

export interface Standing {
  playerId: string;
  name: string;
  /** 1 = winner */
  place: number;
}

export interface GameOverInfo {
  winnerId: string;
  winnerName: string;
  standings: Standing[];
}

export interface GameState {
  roomCode: string;
  phase: GamePhase;
  players: PlayerState[];
  communityCards: Card[];
  pots: PotInfo[];
  /** Index into players[] whose turn it is */
  currentPlayerIndex: number;
  dealerIndex: number;
  smallBlindAmount: number;
  bigBlindAmount: number;
  /** Highest bet placed this round — what a caller must match */
  currentBet: number;
  /** Minimum total-bet amount for a legal raise */
  minRaise: number;
  myPlayerId: string;
  hostId: string;
  isMyTurn: boolean;
  /**
   * Whether the viewer may raise when it's their turn. False when an all-in for less
   * than a full raise didn't reopen the betting for them — they can only call or fold.
   */
  canRaise: boolean;
  /**
   * Everyone left is all-in (or has nobody to bet against), so the rest of the board is
   * being dealt one street at a time. Nobody can act, and live hands are face up.
   */
  runout?: boolean;
  winners?: WinnerInfo[];
  handNumber: number;
  /**
   * Which game this is in the room: 1 for the first, +1 for each rematch (0 in the lobby
   * before the first game). With handNumber, identifies a hand across rematches.
   */
  gameNumber: number;
  lastAction?: LastAction;
  /** Actions taken by each player this betting round — cleared when the street advances */
  roundActions: Record<string, LastAction>;
  /** Full action log for the current hand — use at showdown to save history */
  handLog: HandLogEntry[];
  /** Everything that has happened this hand, in order (empty outside a game). See GameEvent. */
  events: GameEvent[];
  /**
   * Hands revealed when the hand ended, keyed by playerId: live hands at a contested
   * showdown, plus (with `revealAllHands`) folded hands and uncontested winners.
   */
  showdownHands?: Record<string, ShowdownHandInfo>;
  /** Players who entered this hand and finished with 0 chips */
  eliminatedThisHand?: string[];
  /** Set when phase === 'finished' */
  gameOver?: GameOverInfo;
  /** Session stats for everyone at the table, keyed by playerId (updated as each hand ends) */
  playerStats?: Record<string, PlayerStats>;
}

export interface BlindLevel {
  small: number;
  big: number;
}

export interface RoomOptions {
  maxPlayers: number;
  /** Starting small blind (mirrors blindLevels[0].small) */
  smallBlind: number;
  /** Starting big blind (mirrors blindLevels[0].big) */
  bigBlind: number;
  startingChips: number;
  /** How many hands between blind increases; 0 = blinds never increase */
  blindIncreaseInterval: number;
  /**
   * Ordered list of blind levels for the tournament structure.
   * The server advances through this array each time the interval triggers.
   * Must contain at least one entry (the starting level).
   */
  blindLevels: BlindLevel[];
}

/** How well a bot plays its personality: which skills it has (see BOT_DIFFICULTIES) */
export type BotDifficulty = 'easy' | 'medium' | 'hard';

export interface BotDifficultyInfo {
  id: BotDifficulty;
  name: string;
  description: string;
}

export const BOT_DIFFICULTIES: BotDifficultyInfo[] = [
  {
    id: 'easy',
    name: 'Beginner',
    description: 'Plays its own cards: ignores position and bet sizes, chases draws at any price, and gives up on bluffs. Its timing gives its hand away: quick when weak, slow before betting a strong hand.',
  },
  {
    id: 'medium',
    name: 'Intermediate',
    description: 'Solid fundamentals: plays by position, reads bet sizes, prices every call, and follows through on bluffs. Plays everyone the same way.',
  },
  {
    id: 'hard',
    name: 'Expert',
    description: 'Everything an Intermediate does, plus it reads each opponent from their stats and adjusts: calls aggressive players down lighter, value bets calling stations, steals from tight players. No timing tells.',
  },
];

export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'medium';

export type BotPersonalityId = 'nit' | 'calling_station' | 'tag' | 'lag' | 'maniac';
/** What the host picks in the lobby: a personality, or Random (dealt in secret, shown when the game ends) */
export type BotPersonalityChoice = BotPersonalityId | 'random';

export interface BotPersonality {
  id: BotPersonalityId;
  name: string;
  description: string;
}

export const PERSONALITIES: BotPersonality[] = [
  {
    id: 'nit',
    name: 'Nit',
    description: 'Nit (Tight-Passive): Only plays premium hands and almost never bets or raises. If a Nit enters the pot, they almost certainly have a strong hand.',
  },
  {
    id: 'calling_station',
    name: 'Calling Station',
    description: 'Calling Station (Loose-Passive): Calls nearly any bet regardless of hand strength or pot odds, but rarely raises. Value-bet them relentlessly; bluffing is almost always wasted.',
  },
  {
    id: 'tag',
    name: 'TAG',
    description: 'TAG (Tight-Aggressive): Plays a narrow range of strong hands but bets and raises aggressively when they enter the pot. Considered the most fundamentally sound style.',
  },
  {
    id: 'lag',
    name: 'LAG',
    description: 'LAG (Loose-Aggressive): Plays a wide range of hands and applies constant pressure with frequent bets, raises, and bluffs. Difficult to read; powerful when used with skill.',
  },
  {
    id: 'maniac',
    name: 'Maniac',
    description: 'Maniac (Ultra Loose-Aggressive): Raises and re-raises with almost any hand, bluffs constantly, and uses oversized bets. Volatile and unpredictable; patient opponents can exploit them.',
  },
];

export type PlayerAction =
  | { type: 'FOLD' }
  | { type: 'CHECK' }
  | { type: 'CALL' }
  | { type: 'RAISE'; amount: number }
  | { type: 'ALL_IN' };
