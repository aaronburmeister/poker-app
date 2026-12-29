import { randomBytes } from 'crypto';
import type {
  BotDifficulty, BotPersonalityChoice, BotPersonalityId, GameOverInfo, GameState, PlayerAction, PlayerPreferences,
  PlayerStats, RoomOptions, Standing,
} from '@poker/shared';
import { addStats, DEAL_MS, DEFAULT_BOT_DIFFICULTY, EMPTY_STATS, riverLuck, tallyHand } from '@poker/shared';
import { GameEngine } from './GameEngine';
import { BotPlayer } from './BotPlayer';
import { secureRandom } from './random';

interface RoomPlayer {
  id: string;
  name: string;
  socketId: string | null; // null for bots and disconnected humans
  isBot: boolean;
  chips: number;
  personality?: BotPersonalityId;
  /** The personality was dealt at random: hidden from everyone until the game ends */
  personalityRandom?: boolean;
  difficulty?: BotDifficulty;
  /** Secret that lets a human reclaim this seat after a refresh. Never sent to other players. */
  token: string;
  preferences: PlayerPreferences;
  /** Disconnected long enough to have been auto-acted for; acts instantly until they return */
  away: boolean;
}

export interface RoomTiming {
  /**
   * How long bots take, as the time of an average decision. Each decision's thinking time
   * (bot/timing.ts) is scaled by this ÷ 1200; quick folds are shorter, big calls longer.
   * Also the pause before a bot whose decision failed checks or folds.
   */
  botDelayMs: number;
  /** Extra time before the first bot of a hand acts, while the cards are dealt on screen */
  dealDelayMs: number;
  /** Pause after a hand everyone else folded before the next one is dealt */
  nextHandDelayMs: number;
  /** Longer pause after a showdown, to read the revealed hands and the winning five */
  showdownDelayMs: number;
  /**
   * Pause before each street when everyone is all-in and the board runs out: first to see
   * the hands, then after the flop, turn and river. 0 deals it all at once.
   */
  runoutDelayMs: number;
  /**
   * How long a disconnected player's turn waits for them before auto check/fold, while
   * other humans are playing. With no humans connected the game pauses instead.
   */
  disconnectGraceMs: number;
  /** Delay before auto-acting for a player already marked away */
  awayActDelayMs: number;
}

export const DEFAULT_TIMING: RoomTiming = {
  botDelayMs: 1200,
  dealDelayMs: DEAL_MS,
  nextHandDelayMs: 4000,
  showdownDelayMs: 7000,
  runoutDelayMs: 1500,
  disconnectGraceMs: 15_000,
  awayActDelayMs: 1000,
};

const ALL_PERSONALITY_IDS: BotPersonalityId[] = ['nit', 'calling_station', 'tag', 'lag', 'maniac'];

function randomPersonality(): BotPersonalityId {
  return ALL_PERSONALITY_IDS[Math.floor(secureRandom() * ALL_PERSONALITY_IDS.length)];
}

const BOT_NAMES = [
  'Alice', 'Bob', 'Charlie', 'Diana', 'Eddie', 'Fiona', 'George', 'Hannah',
  'Ivan', 'Julia', 'Kevin', 'Laura', 'Marcus', 'Nina', 'Oscar', 'Petra',
  'Quinn', 'Rosa', 'Sam', 'Tina', 'Ulric', 'Vera', 'Wyatt', 'Xena', 'Yusuf',
];
let botNameIdx = 0;

function generateId(): string {
  return randomBytes(6).toString('hex');
}

function generateToken(): string {
  return randomBytes(24).toString('hex');
}

const DEFAULT_PREFERENCES: PlayerPreferences = { revealAllHands: false };

export class GameRoom {
  readonly roomCode: string;
  readonly options: RoomOptions;
  private _hostId: string;
  private players: RoomPlayer[];
  private engine: GameEngine | null = null;
  private bot = new BotPlayer();
  private handNumber = 0;
  /** 1 for the first game in this room, +1 per rematch */
  private gameNumber = 0;
  private dealerPlayerId: string | null = null;
  /** The last event number used (GameState.events). Never restarts, even for a rematch. */
  private eventSeq = 0;
  private currentBlindLevelIndex = 0;
  /** Player ids in the order they busted out */
  private eliminationOrder: string[] = [];
  private gameOver: GameOverInfo | null = null;
  /** Session stats per player (VPIP, PFR, …), for the opponent HUD */
  private stats = new Map<string, PlayerStats>();
  /** The last hand whose actions were added to `stats` */
  private statsTalliedHand = 0;
  private readonly timing: RoomTiming;
  private nextHandTimer: ReturnType<typeof setTimeout> | null = null;
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private turnTimerKey: string | null = null;
  private runoutTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  /** Called after every state change; the server re-broadcasts state */
  onStateChange: (() => void) | null = null;

  constructor(
    roomCode: string,
    hostSocketId: string,
    hostName: string,
    options: RoomOptions,
    timing: Partial<RoomTiming> = {},
  ) {
    this.roomCode = roomCode;
    this.options = options;
    this.timing = { ...DEFAULT_TIMING, ...timing };

    this._hostId = generateId();
    this.players = [this.newHuman(this._hostId, hostSocketId, hostName)];
  }

  get hostId(): string { return this._hostId; }

  /** The host's reconnect token (the host is created with the room) */
  get hostToken(): string { return this.players.find(p => p.id === this._hostId)!.token; }

  // ─── Lobby ────────────────────────────────────────────────────────────────

  addPlayer(socketId: string, name: string): { playerId: string; token: string } {
    if (this.isGameInProgress()) throw new Error('Game already in progress');
    if (this.gameOver) throw new Error('This game has finished — ask the host to start a rematch');
    if (this.players.length >= this.options.maxPlayers) throw new Error('Room is full');

    const player = this.newHuman(generateId(), socketId, name);
    this.players.push(player);
    this.changed();
    return { playerId: player.id, token: player.token };
  }

  /** Add a bot, named `name` unless someone at the table already has that name */
  addBot(
    requesterId: string,
    difficulty: BotDifficulty = DEFAULT_BOT_DIFFICULTY,
    name?: string,
    personality: BotPersonalityChoice = 'random',
  ): void {
    this.assertHost(requesterId, 'add bots');
    this.assertInLobby('add bots');
    if (this.players.length >= this.options.maxPlayers) throw new Error('Room is full');

    const taken = new Set(this.players.map(p => p.name.toLowerCase()));
    if (!name || taken.has(name.toLowerCase())) name = this.nextBotName(taken);
    this.players.push({
      id: generateId(),
      name,
      socketId: null,
      isBot: true,
      chips: this.options.startingChips,
      personality: personality === 'random' ? randomPersonality() : personality,
      personalityRandom: personality === 'random',
      difficulty,
      token: '',
      preferences: DEFAULT_PREFERENCES,
      away: false,
    });
    this.changed();
  }

  /** The next name from the list that nobody at the table has */
  private nextBotName(taken: Set<string>): string {
    for (let i = 0; i < BOT_NAMES.length; i++) {
      const name = BOT_NAMES[botNameIdx++ % BOT_NAMES.length];
      if (!taken.has(name.toLowerCase())) return name;
    }
    return `Bot ${this.players.length + 1}`;
  }

  removeBot(requesterId: string, botId: string): void {
    this.assertHost(requesterId, 'remove bots');
    this.assertInLobby('remove bots');
    const idx = this.players.findIndex(p => p.id === botId && p.isBot);
    if (idx === -1) throw new Error('Bot not found');
    this.players.splice(idx, 1);
    this.changed();
  }

  renameBot(requesterId: string, botId: string, name: string): void {
    this.assertHost(requesterId, 'rename bots');
    this.assertInLobby('rename bots');
    const player = this.players.find(p => p.id === botId && p.isBot);
    if (!player) throw new Error('Bot not found');
    player.name = name;
    this.changed();
  }

  /** Set a personality, or 'random' to deal a new secret one (keeping it if it's already random) */
  setBotPersonality(requesterId: string, botId: string, choice: BotPersonalityChoice): void {
    this.assertHost(requesterId, 'change bot personalities');
    this.assertInLobby('change bot personalities');
    const player = this.players.find(p => p.id === botId && p.isBot);
    if (!player) throw new Error('Bot not found');
    if (choice === 'random' && player.personalityRandom) return;
    const personality = choice === 'random' ? randomPersonality() : choice;
    player.personalityRandom = choice === 'random';
    if (player.personality !== personality) {
      // Its old numbers describe a different player now
      this.stats.delete(botId);
    }
    player.personality = personality;
    this.changed();
  }

  setBotDifficulty(requesterId: string, botId: string, difficulty: BotDifficulty): void {
    this.assertHost(requesterId, 'change bot difficulty');
    this.assertInLobby('change bot difficulty');
    const player = this.players.find(p => p.id === botId && p.isBot);
    if (!player) throw new Error('Bot not found');
    player.difficulty = difficulty;
    this.changed();
  }

  setPreferences(playerId: string, preferences: PlayerPreferences): void {
    const p = this.players.find(p => p.id === playerId);
    if (!p || p.isBot) throw new Error('Player not found');
    p.preferences = preferences;
    this.changed();
  }

  // ─── Connections ──────────────────────────────────────────────────────────

  /** `socketId` guards against a stale socket's disconnect clobbering a newer connection */
  handleDisconnect(playerId: string, socketId: string): void {
    const p = this.players.find(p => p.id === playerId);
    if (!p || p.socketId !== socketId) return;
    p.socketId = null;
    this.engine?.setPlayerConnected(playerId, false);
    this.changed();
  }

  handleReconnect(playerId: string, token: string, socketId: string): void {
    const p = this.players.find(p => p.id === playerId && !p.isBot);
    if (!p || p.token !== token) throw new Error('Could not rejoin that seat');
    p.socketId = socketId;
    p.away = false;
    this.engine?.setPlayerConnected(playerId, true);
    this.changed();
  }

  /**
   * A player chose to leave. Outside a game their seat is freed; during a game their
   * hand is auto-played (check/fold) until they're blinded out.
   */
  leave(playerId: string): void {
    const p = this.players.find(p => p.id === playerId && !p.isBot);
    if (!p) return;

    if (this.isGameInProgress()) {
      p.socketId = null;
      p.away = true;
      this.engine?.setPlayerConnected(playerId, false);
    } else {
      this.players = this.players.filter(other => other.id !== playerId);
    }

    if (this._hostId === playerId) {
      const successor = this.players.find(o => !o.isBot && o.socketId !== null)
        ?? this.players.find(o => !o.isBot && o.id !== playerId);
      if (successor) this._hostId = successor.id;
    }
    this.changed();
  }

  hasConnectedHumans(): boolean {
    return this.players.some(p => !p.isBot && p.socketId !== null);
  }

  /** Whether anyone holds a seat, connected or not. Without that, nobody can come back to the room. */
  hasHumans(): boolean {
    return this.players.some(p => !p.isBot);
  }

  // ─── Game control ─────────────────────────────────────────────────────────

  startGame(requesterId: string): void {
    this.assertHost(requesterId, 'start the game');
    if (this.isGameInProgress()) throw new Error('Game already in progress');
    if (this.gameOver) throw new Error('This game is over — start a rematch first');
    if (this.players.length < 2) throw new Error('Need at least 2 players');
    this.gameNumber++;
    this.beginHand();
    this.changed();
  }

  /** After a finished game: everyone gets a fresh stack and returns to the lobby */
  rematch(requesterId: string): void {
    this.assertHost(requesterId, 'start a rematch');
    if (!this.gameOver) throw new Error('The game is not over yet');
    // Seat whoever is still here: bots and connected humans
    this.players = this.players.filter(p => p.isBot || p.socketId !== null);
    this.players.forEach(p => { p.chips = this.options.startingChips; p.away = false; });
    this.handNumber = 0;
    this.dealerPlayerId = null;
    this.currentBlindLevelIndex = 0;
    this.eliminationOrder = [];
    this.gameOver = null;
    // Stats carry over: a rematch is the same session, and bigger samples give better reads.
    // Hand numbers restart, though, so the tally marker does too.
    this.statsTalliedHand = 0;
    this.changed();
  }

  handleAction(playerId: string, action: PlayerAction): void {
    if (!this.engine) throw new Error('No game in progress');
    this.engine.handleAction(playerId, action);
    const p = this.players.find(p => p.id === playerId);
    if (p) p.away = false;
    this.changed();
  }

  // ─── State ────────────────────────────────────────────────────────────────

  getStateForPlayer(playerId: string): GameState {
    const viewer = this.players.find(p => p.id === playerId);
    if (!this.engine) return this.buildTablelessState(playerId);
    const state = this.engine.getStateForPlayer(playerId, viewer?.preferences);
    state.roomCode = this.roomCode;
    state.hostId = this._hostId;
    state.playerStats = Object.fromEntries(this.stats);
    state.gameNumber = this.gameNumber;
    return state;
  }

  getPlayerIds(): string[] {
    return this.players.map(p => p.id);
  }

  getSocketId(playerId: string): string | null {
    return this.players.find(p => p.id === playerId)?.socketId ?? null;
  }

  getPhase() {
    if (this.engine) return this.engine.getPhase();
    return this.gameOver ? 'finished' : 'waiting';
  }

  /** Stop all timers; the room must not be used afterwards */
  destroy(): void {
    this.destroyed = true;
    this.clearTurnTimer();
    this.clearRunoutTimer();
    this.clearNextHandTimer();
    this.onStateChange = null;
  }

  // ─── Internal: flow ───────────────────────────────────────────────────────

  /** After any change: make sure the right timer is pending, then notify listeners */
  private changed(): void {
    if (this.destroyed) return;
    if (this.engine) {
      const showdown = this.engine.getPhase() === 'showdown';
      if (showdown) this.tallyStats();
      if (!this.hasConnectedHumans()) {
        // Nobody is here: pause, so the bots don't play on and blind them out.
        // Reconnecting calls changed() again, which restarts the right timer.
        this.clearTurnTimer();
        this.clearRunoutTimer();
        this.clearNextHandTimer();
      } else if (this.engine.isRunningOut()) {
        this.clearTurnTimer();
        this.scheduleRunout();
      } else if (showdown) {
        this.clearTurnTimer();
        this.scheduleNextHand();
      } else {
        this.scheduleTurn();
      }
    }
    this.onStateChange?.();
  }

  /** Bots act after thinking it over; disconnected humans are auto-played after a grace period */
  private scheduleTurn(): void {
    const engine = this.engine!;
    const currentId = engine.getCurrentPlayerId();
    const player = currentId ? this.players.find(p => p.id === currentId) : undefined;
    if (!player || !currentId || (!player.isBot && player.socketId !== null)) {
      // Nobody to act, or a connected human — wait for them (cancels any auto-act
      // pending from before they reconnected)
      this.clearTurnTimer();
      return;
    }

    const key = engine.getTurnKey();
    if (this.turnTimer && this.turnTimerKey === key) return; // already scheduled for this decision
    this.clearTurnTimer();

    let delay: number;
    let act: () => void;
    if (player.isBot) {
      ({ delay, act } = this.planBotTurn(player));
      if (engine.isJustDealt()) delay += this.timing.dealDelayMs;
    } else {
      delay = player.away ? this.timing.awayActDelayMs : this.timing.disconnectGraceMs;
      act = () => { player.away = true; this.autoAct(currentId); };
    }

    this.turnTimerKey = key;
    this.turnTimer = setTimeout(() => {
      this.turnTimer = null;
      this.turnTimerKey = null;
      if (this.destroyed || this.engine?.getTurnKey() !== key) return;
      act();
      this.changed();
    }, delay);
  }

  /**
   * Decide a bot's move as its turn starts, then act once its thinking time has passed. The
   * state it decides from includes everyone's session stats, which Expert bots use to read
   * their opponents (the same numbers as the HUD). If the turn has moved on by then, the
   * timer does nothing (see scheduleTurn).
   */
  private planBotTurn(player: RoomPlayer): { delay: number; act: () => void } {
    const botId = player.id;
    try {
      const { action, thinkMs } = this.bot.think(
        this.getStateForPlayer(botId), botId, player.personality ?? 'tag', player.difficulty ?? DEFAULT_BOT_DIFFICULTY,
      );
      const delay = Math.round(thinkMs * this.timing.botDelayMs / DEFAULT_TIMING.botDelayMs);
      return { delay, act: () => this.applyBotAction(botId, action) };
    } catch (err) {
      console.error(`Bot ${botId} decision failed; falling back to check/fold:`, err);
      return { delay: this.timing.botDelayMs, act: () => this.autoAct(botId) };
    }
  }

  private applyBotAction(botId: string, action: PlayerAction): void {
    try {
      this.engine!.handleAction(botId, action);
    } catch (err) {
      console.error(`Bot ${botId} action failed; falling back to check/fold:`, err);
      this.autoAct(botId);
    }
  }

  /** Check if possible, otherwise fold — always legal for the player whose turn it is */
  private autoAct(playerId: string): void {
    const engine = this.engine!;
    try {
      engine.handleAction(playerId, { type: 'CHECK' });
    } catch {
      engine.handleAction(playerId, { type: 'FOLD' });
    }
  }

  /** Add the finished hand to everyone's session stats (once per hand) */
  private tallyStats(): void {
    const engine = this.engine!;
    if (engine.getHandNumber() === this.statsTalliedHand) return;
    this.statsTalliedHand = engine.getHandNumber();
    const dealtIn = engine.getDealtInIds();
    const tally = tallyHand(engine.getHandLog(), dealtIn);
    for (const [id, luck] of Object.entries(riverLuck(engine.getStateForPlayer(dealtIn[0])))) {
      if (luck.outcome === 'rescue') tally[id].riverRescues++;
      if (luck.outcome === 'badBeat') tally[id].badBeats++;
    }
    for (const [id, handStats] of Object.entries(tally)) {
      this.stats.set(id, addStats(this.stats.get(id) ?? EMPTY_STATS, handStats));
    }
  }

  private clearTurnTimer(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.turnTimerKey = null;
  }

  /** Deal the next street of an all-in board after a pause */
  private scheduleRunout(): void {
    if (this.runoutTimer) return;
    this.runoutTimer = setTimeout(() => {
      this.runoutTimer = null;
      if (this.destroyed) return;
      this.engine?.continueRunout();
      this.changed();
    }, this.timing.runoutDelayMs);
  }

  private clearRunoutTimer(): void {
    if (this.runoutTimer) clearTimeout(this.runoutTimer);
    this.runoutTimer = null;
  }

  private clearNextHandTimer(): void {
    if (this.nextHandTimer) clearTimeout(this.nextHandTimer);
    this.nextHandTimer = null;
  }

  private scheduleNextHand(): void {
    if (this.nextHandTimer) return;
    this.nextHandTimer = setTimeout(() => {
      this.nextHandTimer = null;
      if (this.destroyed) return;
      this.settleHand();
      this.beginHand();
      this.changed();
    }, this.engine?.wentToShowdown() ? this.timing.showdownDelayMs : this.timing.nextHandDelayMs);
  }

  /** Copy the finished hand's results back to the room */
  private settleHand(): void {
    if (!this.engine) return;
    const chips = this.engine.getChipCounts();
    this.handNumber = this.engine.getHandNumber();
    this.dealerPlayerId = this.engine.getDealerId();
    this.eventSeq = this.engine.getEventSeq();

    // Players who busted this hand, smallest starting stack first (they finish lower)
    const busted = this.players
      .filter(p => p.chips > 0 && chips[p.id] === 0)
      .sort((a, b) => a.chips - b.chips);
    this.eliminationOrder.push(...busted.map(p => p.id));

    this.players.forEach(p => {
      if (p.id in chips) p.chips = chips[p.id];
    });

    const interval = this.options.blindIncreaseInterval;
    if (interval > 0 && this.handNumber > 0 && this.handNumber % interval === 0) {
      this.currentBlindLevelIndex = Math.min(
        this.currentBlindLevelIndex + 1,
        this.options.blindLevels.length - 1,
      );
    }
    this.engine = null;
  }

  private beginHand(): void {
    const eligible = this.players.filter(p => p.chips > 0);
    if (eligible.length < 2) {
      this.finishGame(eligible[0]);
      return;
    }

    const level = this.currentLevel();
    this.engine = new GameEngine(
      eligible.map((p, i) => ({
        id: p.id,
        name: p.name,
        chips: p.chips,
        isBot: p.isBot,
        seatIndex: i,
        isConnected: p.socketId !== null || p.isBot,
      })),
      { ...this.options, smallBlind: level.small, bigBlind: level.big },
      {
        startingHandNumber: this.handNumber,
        startingDealerPlayerId: this.buttonAnchorId(eligible),
        pauseRunout: this.timing.runoutDelayMs > 0,
        startingEventSeq: this.eventSeq,
      },
    );
    this.engine.startHand();
  }

  /**
   * The engine moves the button one seat past this player. If last hand's dealer has
   * busted they're not at the table any more, so anchor on the closest remaining
   * player *before* them — the button then lands on the next seat after the old dealer.
   */
  private buttonAnchorId(eligible: RoomPlayer[]): string | undefined {
    if (!this.dealerPlayerId) return undefined;
    const dealerIdx = this.players.findIndex(p => p.id === this.dealerPlayerId);
    if (dealerIdx < 0) return undefined;
    const eligibleIds = new Set(eligible.map(p => p.id));
    const n = this.players.length;
    for (let i = 0; i < n; i++) {
      const candidate = this.players[(dealerIdx - i + n) % n];
      if (eligibleIds.has(candidate.id)) return candidate.id;
    }
    return undefined;
  }

  private finishGame(winner: RoomPlayer | undefined): void {
    this.engine = null;
    this.clearTurnTimer();
    if (!winner) return;

    const order = [winner.id, ...[...this.eliminationOrder].reverse()];
    const standings: Standing[] = order
      .map(id => this.players.find(p => p.id === id))
      .filter((p): p is RoomPlayer => p !== undefined)
      .map((p, i) => ({ playerId: p.id, name: p.name, place: i + 1 }));
    this.gameOver = { winnerId: winner.id, winnerName: winner.name, standings };
  }

  // ─── Internal: helpers ────────────────────────────────────────────────────

  private newHuman(id: string, socketId: string, name: string): RoomPlayer {
    return {
      id,
      name,
      socketId,
      isBot: false,
      chips: this.options.startingChips,
      token: generateToken(),
      preferences: { ...DEFAULT_PREFERENCES },
      away: false,
    };
  }

  private isGameInProgress(): boolean {
    return this.engine !== null;
  }

  /** Host-only actions. If the host has disconnected, any connected human may stand in. */
  private assertHost(requesterId: string, what: string): void {
    if (requesterId === this._hostId) return;
    const host = this.players.find(p => p.id === this._hostId);
    const requester = this.players.find(p => p.id === requesterId);
    const hostAway = !host || host.socketId === null;
    if (hostAway && requester && !requester.isBot && requester.socketId !== null) {
      this._hostId = requesterId;
      return;
    }
    throw new Error(`Only the host can ${what}`);
  }

  private assertInLobby(what: string): void {
    if (this.isGameInProgress() || this.gameOver) throw new Error(`Cannot ${what} during a game`);
  }

  private currentLevel() {
    const levels = this.options.blindLevels;
    if (levels.length === 0) return { small: this.options.smallBlind, big: this.options.bigBlind };
    return levels[Math.min(this.currentBlindLevelIndex, levels.length - 1)];
  }

  private buildTablelessState(viewerId: string): GameState {
    const level = this.currentLevel();
    return {
      roomCode: this.roomCode,
      hostId: this._hostId,
      phase: this.gameOver ? 'finished' : 'waiting',
      players: this.players.map((p, i) => ({
        id: p.id,
        name: p.name,
        chips: p.chips,
        bet: 0,
        totalBetThisHand: 0,
        status: 'sitting-out',
        isBot: p.isBot,
        isConnected: p.socketId !== null || p.isBot,
        seatIndex: i,
        cards: [],
        isDealer: false,
        isSmallBlind: false,
        isBigBlind: false,
        // A random personality stays secret until the game-over screen
        personality: p.personalityRandom && !this.gameOver ? undefined : p.personality,
        personalityRandom: p.isBot ? !!p.personalityRandom : undefined,
        difficulty: p.difficulty,
      })),
      communityCards: [],
      pots: [],
      currentPlayerIndex: 0,
      dealerIndex: 0,
      smallBlindAmount: level.small,
      bigBlindAmount: level.big,
      currentBet: 0,
      minRaise: level.big * 2,
      myPlayerId: viewerId,
      isMyTurn: false,
      canRaise: false,
      handNumber: this.handNumber,
      gameNumber: this.gameNumber,
      roundActions: {},
      handLog: [],
      events: [],
      showdownHands: {},
      gameOver: this.gameOver ?? undefined,
      playerStats: Object.fromEntries(this.stats),
    };
  }
}
