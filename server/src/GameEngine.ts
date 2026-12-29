import type {
  Card, GameEvent, GameEventBody, GamePhase, GameState, HandLogEntry, PlayerAction,
  PlayerState, PlayerStatus, Position, PotInfo, RoomOptions, ShowdownHandInfo, WinnerInfo,
} from '@poker/shared';
import { tablePositions } from '@poker/shared';
import { Deck } from './Deck';
import { getBestHand, compareHands } from './HandEvaluator';

interface InternalPlayer {
  id: string;
  name: string;
  chips: number;
  holeCards: Card[];
  bet: number;
  totalBetThisHand: number;
  status: PlayerStatus;
  isBot: boolean;
  seatIndex: number;
  isConnected: boolean;
}

export interface EngineInit {
  /** handNumber is incremented when each hand starts */
  startingHandNumber?: number;
  /** The button moves one seat past this player (skipping empty stacks) when the hand starts */
  startingDealerPlayerId?: string;
  /** Override the deck, e.g. to stack it in tests */
  createDeck?: () => Deck;
  /**
   * Stop before each street of an all-in runout, so the caller can pace it with
   * continueRunout(). Off by default: the board runs out at once.
   */
  pauseRunout?: boolean;
  /** The last event number used in this room; this hand's events count on from it */
  startingEventSeq?: number;
}

export interface ViewOptions {
  /** Reveal every player's hole cards when the hand ends, including folded hands */
  revealAllHands?: boolean;
}

const BETTING_PHASES: ReadonlySet<GamePhase> = new Set(['preflop', 'flop', 'turn', 'river']);

export class GameEngine {
  private players: InternalPlayer[];
  private deck: Deck;
  private readonly createDeck: () => Deck;
  private communityCards: Card[];
  private phase: GamePhase;
  private dealerIndex: number;
  private smallBlindIndex: number;
  private bigBlindIndex: number;
  private currentPlayerIndex: number;
  private playersToAct: Set<string>;
  private readonly pauseRunout: boolean;
  private runout: boolean;
  private currentBet: number;
  /** Size of the last *full* raise this street — the minimum raise increment */
  private lastRaiseSize: number;
  /**
   * The bet level each player matched the last time they acted this street.
   * Used to decide whether an incomplete all-in raise reopened the betting for them.
   */
  private lastActedAtBet: Map<string, number>;
  private readonly smallBlindAmount: number;
  private readonly bigBlindAmount: number;
  private handNumber: number;
  private actionCount: number;
  private winners: WinnerInfo[] | undefined;
  private lastAction: GameState['lastAction'];
  private roundActions: Map<string, NonNullable<GameState['lastAction']>>;
  private handLog: HandLogEntry[];
  /** This hand's events, for GameState.events */
  private events: GameEvent[];
  private eventSeq: number;
  /** Every dealt hand, evaluated at the end of the hand; filtered per viewer */
  private revealedHands: Map<string, ShowdownHandInfo>;
  /** True when two or more players were still in the hand at the end */
  private contested: boolean;
  private eliminatedThisHand: string[];
  /** Position of each player dealt into the current hand */
  private positions: Map<string, Position>;

  constructor(
    players: Pick<InternalPlayer, 'id' | 'name' | 'chips' | 'isBot' | 'seatIndex' | 'isConnected'>[],
    options: RoomOptions,
    init: EngineInit = {},
  ) {
    this.players = players.map(p => ({
      ...p,
      holeCards: [],
      bet: 0,
      totalBetThisHand: 0,
      status: 'sitting-out',
    }));
    this.createDeck = init.createDeck ?? (() => new Deck());
    this.deck = this.createDeck();
    this.communityCards = [];
    this.phase = 'waiting';
    this.dealerIndex = 0;
    this.smallBlindIndex = 0;
    this.bigBlindIndex = 0;
    this.currentPlayerIndex = 0;
    this.playersToAct = new Set();
    this.pauseRunout = init.pauseRunout ?? false;
    this.runout = false;
    this.currentBet = 0;
    this.lastRaiseSize = options.bigBlind;
    this.lastActedAtBet = new Map();
    this.smallBlindAmount = options.smallBlind;
    this.bigBlindAmount = options.bigBlind;
    this.handNumber = init.startingHandNumber ?? 0;
    this.actionCount = 0;
    if (init.startingDealerPlayerId) {
      const idx = this.players.findIndex(p => p.id === init.startingDealerPlayerId);
      if (idx >= 0) this.dealerIndex = idx;
    }
    this.winners = undefined;
    this.lastAction = undefined;
    this.roundActions = new Map();
    this.handLog = [];
    this.events = [];
    this.eventSeq = init.startingEventSeq ?? 0;
    this.revealedHands = new Map();
    this.contested = false;
    this.eliminatedThisHand = [];
    this.positions = new Map();
  }

  // ─── Public API ───────────────────────────────────────────────────────────

  startHand(): void {
    this.handNumber++;
    this.deck = this.createDeck();
    this.communityCards = [];
    this.runout = false;
    this.winners = undefined;
    this.lastAction = undefined;
    this.roundActions = new Map();
    this.lastActedAtBet = new Map();
    this.handLog = [];
    this.events = [];
    this.revealedHands = new Map();
    this.contested = false;
    this.eliminatedThisHand = [];

    this.players.forEach(p => {
      p.holeCards = [];
      p.bet = 0;
      p.totalBetThisHand = 0;
      p.status = p.chips > 0 ? 'active' : 'sitting-out';
    });

    const active = this.activePlayers();
    if (active.length < 2) throw new Error('Need at least 2 players with chips');

    this.advanceDealer();

    const headsUp = active.length === 2;
    if (headsUp) {
      // Heads-up: dealer = small blind, other = big blind
      this.smallBlindIndex = this.dealerIndex;
      this.bigBlindIndex = this.nextActiveIndex(this.dealerIndex);
    } else {
      this.smallBlindIndex = this.nextActiveIndex(this.dealerIndex);
      this.bigBlindIndex = this.nextActiveIndex(this.smallBlindIndex);
    }

    this.assignPositions();

    this.postBlind(this.smallBlindIndex, this.smallBlindAmount);
    this.postBlind(this.bigBlindIndex, this.bigBlindAmount);

    const dealer = this.players[this.dealerIndex];
    const sb = this.players[this.smallBlindIndex];
    const bb = this.players[this.bigBlindIndex];
    this.handLog.push({ street: 'preflop', playerId: dealer.id, playerName: dealer.name, actionText: 'is the Dealer' });
    this.handLog.push({ street: 'preflop', playerId: sb.id, playerName: sb.name, actionText: 'posts small blind', amount: sb.bet });
    this.handLog.push({ street: 'preflop', playerId: bb.id, playerName: bb.name, actionText: 'posts big blind', amount: bb.bet });

    this.emit({ type: 'HAND_STARTED', handNumber: this.handNumber, dealerId: dealer.id });
    this.emit({ type: 'BLIND_POSTED', playerId: sb.id, blind: 'small', amount: sb.bet });
    this.emit({ type: 'BLIND_POSTED', playerId: bb.id, blind: 'big', amount: bb.bet });

    this.currentBet = this.bigBlindAmount;
    this.lastRaiseSize = this.bigBlindAmount;

    // Deal two hole cards to each player in the hand, starting left of dealer
    const dealOrder = this.players
      .map((_, i) => this.players[(this.dealerIndex + 1 + i) % this.players.length])
      .filter(p => p.status === 'active' || p.status === 'all-in');
    for (let round = 0; round < 2; round++) {
      for (const p of dealOrder) p.holeCards.push(this.deck.deal());
    }
    this.emit({ type: 'HOLE_CARDS_DEALT', playerIds: dealOrder.map(p => p.id) });

    this.phase = 'preflop';
    // Players who went all-in posting a blind have nothing left to decide
    this.playersToAct = new Set(this.activePlayers().map(p => p.id));

    // Blinds can leave nobody able to bet (e.g. heads-up and the button is all-in from
    // the small blind) — then there's no preflop betting round; run the board out.
    if (this.bettingRoundOver()) {
      this.advancePhase();
      return;
    }

    // Preflop action starts with UTG (player after BB), or the dealer heads-up —
    // skipping anyone who is already all-in.
    const firstSeat = headsUp
      ? this.dealerIndex
      : (this.bigBlindIndex + 1) % this.players.length;
    this.currentPlayerIndex = this.nextToActFrom(firstSeat);
  }

  handleAction(playerId: string, action: PlayerAction): void {
    if (!BETTING_PHASES.has(this.phase) || this.runout) {
      throw new Error('No action allowed in current phase');
    }
    const player = this.players.find(p => p.id === playerId);
    if (!player) throw new Error('Player not found');
    if (this.players[this.currentPlayerIndex].id !== playerId) {
      throw new Error('Not your turn');
    }
    if (!this.playersToAct.has(playerId)) {
      throw new Error('No action required from you right now');
    }

    this.applyAction(player, action);
    this.actionCount++;

    if (this.onlyOnePlayerLeft()) {
      this.runShowdown();
    } else if (this.bettingRoundOver()) {
      this.advancePhase();
    } else {
      this.advanceCurrentPlayer();
    }
  }

  getStateForPlayer(viewerId: string, view: ViewOptions = {}): GameState {
    const revealAll = view.revealAllHands ?? false;
    const viewer = this.players.find(p => p.id === viewerId);
    return {
      roomCode: '',
      hostId: '',
      phase: this.phase,
      players: this.players.map((p, i) => this.toPlayerState(p, i, viewerId, revealAll)),
      communityCards: this.communityCards,
      pots: this.calculatePots(),
      currentPlayerIndex: this.currentPlayerIndex,
      dealerIndex: this.dealerIndex,
      smallBlindAmount: this.smallBlindAmount,
      bigBlindAmount: this.bigBlindAmount,
      currentBet: this.currentBet,
      minRaise: this.currentBet + this.lastRaiseSize,
      myPlayerId: viewerId,
      isMyTurn: BETTING_PHASES.has(this.phase) && !this.runout
        && this.players[this.currentPlayerIndex]?.id === viewerId,
      canRaise: viewer !== undefined && viewer.status === 'active' && this.canRaise(viewer),
      runout: this.runout,
      winners: this.winners,
      handNumber: this.handNumber,
      gameNumber: 0, // set by the room
      lastAction: this.lastAction,
      roundActions: Object.fromEntries(this.roundActions),
      handLog: this.handLog,
      events: this.events,
      showdownHands: this.visibleShowdownHands(revealAll),
      eliminatedThisHand: this.eliminatedThisHand,
    };
  }

  /** The hand has been dealt and nobody has acted yet */
  isJustDealt(): boolean { return this.events.at(-1)?.type === 'HOLE_CARDS_DEALT'; }

  /** The rest of the board is being dealt; call continueRunout() for each street */
  isRunningOut(): boolean { return this.runout; }

  /** Deal the next street of a runout, or show down once the board is complete */
  continueRunout(): void {
    if (!this.runout) return;
    if (this.phase === 'river') {
      this.runout = false;
      this.runShowdown();
      return;
    }
    this.dealNextStreet();
    // Nobody acts on this street, so mark it: hand history then shows the full board
    this.handLog.push({ street: this.phase, playerName: '', actionText: '', isStreetMarker: true });
  }

  setPlayerConnected(playerId: string, connected: boolean): void {
    const p = this.players.find(p => p.id === playerId);
    if (p) p.isConnected = connected;
  }

  getPhase(): GamePhase { return this.phase; }
  getHandNumber(): number { return this.handNumber; }
  getDealerId(): string | null { return this.players[this.dealerIndex]?.id ?? null; }

  getCurrentPlayerId(): string | null {
    if (!BETTING_PHASES.has(this.phase) || this.runout) return null;
    return this.players[this.currentPlayerIndex]?.id ?? null;
  }

  /** Changes every time a new decision is pending — used to schedule turn timers once per decision */
  getTurnKey(): string {
    return `${this.handNumber}:${this.actionCount}:${this.phase}:${this.getCurrentPlayerId()}`;
  }

  /** The current (or just finished) hand's action log */
  getHandLog(): HandLogEntry[] { return this.handLog; }

  /** The last event number used, for the next hand to count on from */
  getEventSeq(): number { return this.eventSeq; }

  /** Players dealt into the current hand */
  getDealtInIds(): string[] { return [...this.positions.keys()]; }

  getChipCounts(): Record<string, number> {
    return Object.fromEntries(this.players.map(p => [p.id, p.chips]));
  }

  // ─── Action processing ────────────────────────────────────────────────────

  private applyAction(player: InternalPlayer, action: PlayerAction): void {
    const betBefore = player.bet;
    const levelBefore = this.currentBet;
    switch (action.type) {
      case 'FOLD':
        player.status = 'folded';
        this.playersToAct.delete(player.id);
        this.lastAction = { playerId: player.id, actionText: 'folds' };
        break;

      case 'CHECK':
        if (player.bet < this.currentBet) throw new Error('Cannot check — must call or raise');
        this.playersToAct.delete(player.id);
        this.lastAction = { playerId: player.id, actionText: 'checks' };
        break;

      case 'CALL': {
        const owed = Math.min(this.currentBet - player.bet, player.chips);
        if (owed <= 0) {
          this.lastAction = { playerId: player.id, actionText: 'checks' };
        } else {
          this.applyChips(player, owed);
          if (player.chips === 0) {
            player.status = 'all-in';
            this.lastAction = { playerId: player.id, actionText: 'goes all-in for', amount: player.bet };
          } else {
            this.lastAction = { playerId: player.id, actionText: 'calls', amount: owed };
          }
        }
        this.playersToAct.delete(player.id);
        break;
      }

      case 'RAISE': {
        if (typeof action.amount !== 'number' || !Number.isInteger(action.amount)) {
          throw new Error('Raise amount must be a whole number of chips');
        }
        if (action.amount <= this.currentBet) throw new Error('Raise must exceed current bet');
        if (action.amount - player.bet > player.chips) throw new Error('Not enough chips');
        this.raiseTo(player, action.amount);
        break;
      }

      case 'ALL_IN': {
        const total = player.bet + player.chips;
        if (total > this.currentBet) {
          this.raiseTo(player, total);
        } else {
          // All-in for no more than the current bet is just a (short) call
          this.applyChips(player, player.chips);
          player.status = 'all-in';
          this.playersToAct.delete(player.id);
          this.lastAction = { playerId: player.id, actionText: 'goes all-in for', amount: player.bet };
        }
        break;
      }

      default:
        throw new Error('Unknown action');
    }

    if (player.status !== 'folded') this.lastActedAtBet.set(player.id, this.currentBet);
    this.roundActions.set(player.id, this.lastAction!);
    this.handLog.push({
      street: this.phase,
      playerId: player.id,
      playerName: player.name,
      actionText: this.lastAction!.actionText,
      amount: this.lastAction!.amount,
    });

    const amount = player.bet - betBefore;
    this.emit({
      type: 'PLAYER_ACTED',
      playerId: player.id,
      action: player.status === 'folded' ? 'fold'
        : amount === 0 ? 'check'
        : this.currentBet === levelBefore ? 'call'
        : levelBefore === 0 ? 'bet' : 'raise',
      amount,
      bet: player.bet,
      allIn: player.status === 'all-in',
    });
  }

  /** Bet or raise so `player`'s total bet this street becomes `total` */
  private raiseTo(player: InternalPlayer, total: number): void {
    if (!this.canRaise(player)) {
      throw new Error('The betting was not reopened — you can only call or fold');
    }
    const raiseSize = total - this.currentBet;
    const isAllIn = total - player.bet === player.chips;
    const isFullRaise = raiseSize >= this.lastRaiseSize;
    // A raise smaller than the minimum is only allowed as an all-in
    if (!isFullRaise && !isAllIn) {
      throw new Error(`Minimum raise is to ${this.currentBet + this.lastRaiseSize}`);
    }

    const isOpeningBet = this.currentBet === 0;
    this.applyChips(player, total - player.bet);
    // An incomplete all-in raise doesn't change the minimum raise increment
    if (isFullRaise) this.lastRaiseSize = raiseSize;
    this.currentBet = total;
    this.reopenAction(player.id);

    if (isAllIn) {
      player.status = 'all-in';
      this.lastAction = { playerId: player.id, actionText: 'goes all-in for', amount: total };
    } else {
      this.lastAction = { playerId: player.id, actionText: isOpeningBet ? 'bets' : 'raises to', amount: total };
    }
  }

  /**
   * A player may raise unless they already acted this street and have since faced
   * less than a full raise (TDA rule: an incomplete all-in raise does not reopen the
   * betting for players who already acted — they may only call or fold).
   * Several incomplete raises that add up to a full raise do reopen it.
   */
  private canRaise(player: InternalPlayer): boolean {
    const actedAt = this.lastActedAtBet.get(player.id);
    return actedAt === undefined || this.currentBet - actedAt >= this.lastRaiseSize;
  }

  private applyChips(player: InternalPlayer, amount: number): void {
    player.chips -= amount;
    player.bet += amount;
    player.totalBetThisHand += amount;
  }

  /** Everyone still active must respond to the new bet */
  private reopenAction(exceptId: string): void {
    this.players.forEach(p => {
      if (p.id !== exceptId && p.status === 'active') {
        this.playersToAct.add(p.id);
      }
    });
    this.playersToAct.delete(exceptId);
  }

  /**
   * The betting round is over when nobody is left to act, or when at most one player
   * can still bet and they have nothing to call (everyone else is all-in or folded).
   */
  private bettingRoundOver(): boolean {
    if (this.playersToAct.size === 0) return true;
    const active = this.activePlayers();
    if (active.length === 0) return true;
    if (active.length === 1) {
      const highestBet = Math.max(...this.livePlayers().map(p => p.bet));
      return active[0].bet >= highestBet;
    }
    return false;
  }

  /**
   * When the betting round ends, chips nobody matched go back to the player who bet
   * them — they aren't part of any pot.
   */
  private returnUncalledBet(): void {
    const contributors = this.players
      .filter(p => p.totalBetThisHand > 0)
      .sort((a, b) => b.totalBetThisHand - a.totalBetThisHand);
    if (contributors.length === 0) return;

    const [top, second] = contributors;
    const excess = top.totalBetThisHand - (second?.totalBetThisHand ?? 0);
    if (excess <= 0) return;

    top.chips += excess;
    top.totalBetThisHand -= excess;
    top.bet = Math.max(0, top.bet - excess);
    if (top.status === 'all-in' && top.chips > 0) top.status = 'active';
    this.handLog.push({ street: this.phase, playerId: top.id, playerName: top.name, actionText: 'gets uncalled bet back', amount: excess });
    this.emit({ type: 'UNCALLED_BET_RETURNED', playerId: top.id, amount: excess });
  }

  // ─── Events ───────────────────────────────────────────────────────────────

  private emit(event: GameEventBody): void {
    this.events.push({ seq: ++this.eventSeq, ...event });
  }

  private emitBetsCollected(): void {
    const bets = this.players.filter(p => p.bet > 0).map(p => ({ playerId: p.id, amount: p.bet }));
    if (bets.length > 0) this.emit({ type: 'BETS_COLLECTED', bets });
  }

  private emitHandsRevealed(): void {
    // An all-in runout has already shown them by the time of the showdown
    if (this.events.some(e => e.type === 'HANDS_REVEALED')) return;
    this.emit({ type: 'HANDS_REVEALED', playerIds: this.livePlayers().map(p => p.id) });
  }

  // ─── Phase transitions ────────────────────────────────────────────────────

  private advancePhase(): void {
    this.returnUncalledBet();
    this.emitBetsCollected();

    // Reset round-bets; totalBetThisHand carries forward for pot calculation
    this.players.forEach(p => { p.bet = 0; });
    this.currentBet = 0;
    this.lastRaiseSize = this.bigBlindAmount;
    this.roundActions = new Map();
    this.lastActedAtBet = new Map();

    if (this.phase === 'river') {
      this.runShowdown();
      return;
    }

    // At most one player can still bet (everyone else is all-in): deal out the board
    if (this.activePlayers().length <= 1) {
      this.runout = true;
      this.playersToAct = new Set();
      this.emitHandsRevealed();
      if (!this.pauseRunout) while (this.runout) this.continueRunout();
      return;
    }

    this.dealNextStreet();
    this.playersToAct = new Set(this.activePlayers().map(p => p.id));
    this.currentPlayerIndex = this.nextToActFrom((this.dealerIndex + 1) % this.players.length);
  }

  private dealNextStreet(): void {
    const street = this.phase === 'preflop' ? 'flop' : this.phase === 'flop' ? 'turn' : 'river';
    this.phase = street;
    const cards = Array.from({ length: street === 'flop' ? 3 : 1 }, () => this.deck.deal());
    this.communityCards.push(...cards);
    this.emit({ type: 'STREET_DEALT', street, cards });
  }

  private runShowdown(): void {
    this.returnUncalledBet();
    // When everyone folded, the last bets are still out: otherwise the street has already ended
    this.emitBetsCollected();
    this.players.forEach(p => { p.bet = 0; });
    this.contested = this.livePlayers().length >= 2;
    if (this.contested) this.emitHandsRevealed();
    this.phase = 'showdown';
    this.winners = this.determineWinners();
    this.revealedHands = this.evaluateAllHands();
    // Detect players who entered this hand and finished with no chips
    this.eliminatedThisHand = this.players
      .filter(p => p.chips === 0 && p.totalBetThisHand > 0)
      .map(p => p.name);
  }

  /** Whether the hand that just ended had two or more players left to show down */
  wentToShowdown(): boolean {
    return this.phase === 'showdown' && this.contested;
  }

  // ─── Winner determination ─────────────────────────────────────────────────

  private determineWinners(): WinnerInfo[] {
    const results: WinnerInfo[] = [];
    const pots = this.calculatePots();

    for (const pot of pots) {
      if (pot.amount === 0) continue;

      const eligible = this.players.filter(
        p => pot.eligiblePlayerIds.includes(p.id) && p.holeCards.length >= 2
      );

      if (eligible.length === 0) continue;

      if (eligible.length === 1) {
        eligible[0].chips += pot.amount;
        results.push({ playerId: eligible[0].id, playerName: eligible[0].name, amount: pot.amount });
        this.emit({ type: 'POT_AWARDED', amount: pot.amount, winners: [{ playerId: eligible[0].id, amount: pot.amount }] });
        continue;
      }

      // Evaluate all eligible hands
      const evaluated = eligible.map(p => ({
        player: p,
        hand: getBestHand([...p.holeCards, ...this.communityCards]),
      }));

      evaluated.sort((a, b) => compareHands(b.hand, a.hand));
      const best = evaluated[0].hand;
      // Odd chips go to the first winner left of the button
      const winners = evaluated
        .filter(e => compareHands(e.hand, best) === 0)
        .sort((a, b) => this.seatsLeftOfButton(a.player) - this.seatsLeftOfButton(b.player));

      const share = Math.floor(pot.amount / winners.length);
      const leftover = pot.amount - share * winners.length;
      const amounts = winners.map((_, i) => share + (i < leftover ? 1 : 0));
      this.emit({
        type: 'POT_AWARDED',
        amount: pot.amount,
        winners: winners.map((w, i) => ({ playerId: w.player.id, amount: amounts[i] })),
      });

      winners.forEach((w, i) => {
        const amount = amounts[i];
        w.player.chips += amount;
        results.push({
          playerId: w.player.id,
          playerName: w.player.name,
          amount,
          handDescription: w.hand.description,
          cards: w.hand.bestCards,
        });
      });
    }

    return results;
  }

  /** Every dealt hand with a description where possible. Who sees which is decided per viewer. */
  private evaluateAllHands(): Map<string, ShowdownHandInfo> {
    const hands = new Map<string, ShowdownHandInfo>();
    for (const p of this.players) {
      if (p.holeCards.length < 2 || p.status === 'sitting-out') continue;
      const handDescription = this.communityCards.length >= 3
        ? getBestHand([...p.holeCards, ...this.communityCards]).description
        : undefined;
      hands.set(p.id, {
        playerName: p.name,
        cards: p.holeCards,
        handDescription,
        folded: p.status === 'folded',
      });
    }
    return hands;
  }

  private visibleShowdownHands(revealAll: boolean): Record<string, ShowdownHandInfo> {
    if (this.phase !== 'showdown') return {};
    const visible: Record<string, ShowdownHandInfo> = {};
    for (const [id, info] of this.revealedHands) {
      if (revealAll || (this.contested && !info.folded)) visible[id] = info;
    }
    return visible;
  }

  // ─── Pot calculation ──────────────────────────────────────────────────────

  private calculatePots(): PotInfo[] {
    const pots: PotInfo[] = [];
    const contribs = this.players
      .filter(p => p.totalBetThisHand > 0)
      .map(p => ({ id: p.id, amount: p.totalBetThisHand, folded: p.status === 'folded' }))
      .sort((a, b) => a.amount - b.amount);

    if (contribs.length === 0) return pots;

    let processed = 0;
    while (contribs.some(c => c.amount > processed)) {
      // Everyone who paid into the [processed..level] slice
      const remaining = contribs.filter(c => c.amount > processed);
      const level = remaining[0].amount;
      const potAmount = (level - processed) * remaining.length;
      const eligible = remaining.filter(c => !c.folded).map(c => c.id);

      if (potAmount > 0) {
        if (eligible.length > 0) {
          const existing = pots[pots.length - 1];
          const sameEligible = existing &&
            existing.eligiblePlayerIds.length === eligible.length &&
            eligible.every(id => existing.eligiblePlayerIds.includes(id));
          if (sameEligible) {
            existing.amount += potAmount;
          } else {
            pots.push({ amount: potAmount, eligiblePlayerIds: eligible });
          }
        } else if (pots.length > 0) {
          pots[pots.length - 1].amount += potAmount;
        }
      }
      processed = level;
    }

    return pots;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private activePlayers(): InternalPlayer[] {
    return this.players.filter(p => p.status === 'active');
  }

  /** Players still contesting the pot (active or all-in) */
  private livePlayers(): InternalPlayer[] {
    return this.players.filter(p => p.status !== 'folded' && p.status !== 'sitting-out');
  }

  private onlyOnePlayerLeft(): boolean {
    return this.livePlayers().length === 1;
  }

  private seatsLeftOfButton(p: InternalPlayer): number {
    const n = this.players.length;
    return (this.players.indexOf(p) - this.dealerIndex - 1 + n) % n;
  }

  private advanceDealer(): void {
    const start = (this.dealerIndex + 1) % this.players.length;
    for (let i = 0; i < this.players.length; i++) {
      const idx = (start + i) % this.players.length;
      if (this.players[idx].chips > 0) {
        this.dealerIndex = idx;
        return;
      }
    }
  }

  private nextActiveIndex(from: number): number {
    for (let i = 1; i <= this.players.length; i++) {
      const idx = (from + i) % this.players.length;
      if (this.players[idx].status === 'active') return idx;
    }
    return from;
  }

  /** First seat at or after `start` (clockwise) that still has to act */
  private nextToActFrom(start: number): number {
    for (let i = 0; i < this.players.length; i++) {
      const idx = (start + i) % this.players.length;
      if (this.playersToAct.has(this.players[idx].id)) return idx;
    }
    return start;
  }

  private advanceCurrentPlayer(): void {
    this.currentPlayerIndex = this.nextToActFrom((this.currentPlayerIndex + 1) % this.players.length);
  }

  /** Name every dealt-in seat (BTN, SB, BB, UTG, …) relative to the button */
  private assignPositions(): void {
    const dealtIn = this.players
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => p.status === 'active');
    const buttonAt = dealtIn.findIndex(({ idx }) => idx === this.dealerIndex);
    const names = tablePositions(dealtIn.length, buttonAt);
    this.positions = new Map(dealtIn.map(({ p }, i) => [p.id, names[i]]));
  }

  private postBlind(idx: number, amount: number): void {
    const p = this.players[idx];
    const actual = Math.min(amount, p.chips);
    p.chips -= actual;
    p.bet = actual;
    p.totalBetThisHand = actual;
    if (p.chips === 0) p.status = 'all-in';
  }

  private toPlayerState(p: InternalPlayer, idx: number, viewerId: string, revealAll: boolean): PlayerState {
    const live = p.status !== 'folded' && p.status !== 'sitting-out';
    // Once nobody can bet, live hands go face up for the rest of the board, as in a
    // tournament. Folded hands wait until the hand is over.
    const revealed = p.holeCards.length >= 2 && (
      this.phase === 'showdown' ? revealAll || (this.contested && live) : this.runout && live
    );
    return {
      id: p.id,
      name: p.name,
      chips: p.chips,
      bet: p.bet,
      totalBetThisHand: p.totalBetThisHand,
      status: p.status,
      isBot: p.isBot,
      isConnected: p.isConnected,
      seatIndex: p.seatIndex,
      cards: p.id === viewerId || revealed
        ? p.holeCards
        : p.holeCards.map(() => null),
      isDealer: idx === this.dealerIndex,
      isSmallBlind: idx === this.smallBlindIndex,
      isBigBlind: idx === this.bigBlindIndex,
      position: this.positions.get(p.id),
    };
  }
}
