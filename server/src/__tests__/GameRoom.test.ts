import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { RoomOptions } from '@poker/shared';
import { riverLuck } from '@poker/shared';
import { GameRoom, DEFAULT_TIMING, type RoomTiming } from '../GameRoom';
import { MAX_THINK_MS } from '../bot/timing';

const OPTS: RoomOptions = {
  maxPlayers: 6, smallBlind: 10, bigBlind: 20, startingChips: 200,
  blindIncreaseInterval: 0, blindLevels: [{ small: 10, big: 20 }],
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Host ('host-sock') plus one more human ('guest-sock'). All-in boards run out at once by default. */
function twoHumans(opts: Partial<RoomOptions> = {}, timing: Partial<RoomTiming> = { runoutDelayMs: 0 }) {
  const room = new GameRoom('ROOM01', 'host-sock', 'Host', { ...OPTS, ...opts }, timing);
  const guest = room.addPlayer('guest-sock', 'Guest');
  return { room, hostId: room.hostId, guestId: guest.playerId, guestToken: guest.token };
}

const currentId = (room: GameRoom) => {
  const s = room.getStateForPlayer('x');
  return s.players[s.currentPlayerIndex].id;
};

describe('GameRoom — game over', () => {
  it('ends in a finished phase with standings, and a rematch resets the table', () => {
    const { room, hostId } = twoHumans();
    room.startGame(hostId);

    // Shove every hand until one player has everything
    for (let hand = 0; hand < 100 && room.getPhase() !== 'finished'; hand++) {
      while (!['showdown', 'finished'].includes(room.getPhase())) {
        const id = currentId(room);
        try { room.handleAction(id, { type: 'ALL_IN' }); } catch { room.handleAction(id, { type: 'CALL' }); }
      }
      vi.advanceTimersByTime(DEFAULT_TIMING.showdownDelayMs);
    }

    const s = room.getStateForPlayer(hostId);
    expect(s.phase).toBe('finished');
    expect(s.gameNumber).toBe(1);
    expect(s.gameOver!.standings.map(x => x.place)).toEqual([1, 2]);
    expect(s.players.map(p => p.chips).sort((a, b) => a - b)).toEqual([0, 400]);
    expect(() => room.startGame(hostId)).toThrow(/rematch/);

    room.rematch(hostId);
    const lobby = room.getStateForPlayer(hostId);
    expect(lobby.phase).toBe('waiting');
    expect(lobby.gameOver).toBeUndefined();
    expect(lobby.players.map(p => p.chips)).toEqual([200, 200]);
    expect(lobby.gameNumber).toBe(1); // still the game that just finished
    room.startGame(hostId);
    expect(room.getPhase()).toBe('preflop');
    expect(room.getStateForPlayer(hostId).gameNumber).toBe(2);
  });

  it('only the host can start a rematch', () => {
    const { room, guestId } = twoHumans();
    expect(() => room.rematch(guestId)).toThrow(/Only the host/);
  });
});

describe('GameRoom — bots', () => {
  it('names a bot as asked, unless the name is taken', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId, 'hard', 'Felix');
    room.addBot(room.hostId, 'easy', 'felix'); // taken: gets a list name instead
    room.addBot(room.hostId, 'easy', 'Host');  // taken by the host
    const bots = room.getStateForPlayer(room.hostId).players.filter(p => p.isBot);
    expect(bots[0]).toMatchObject({ name: 'Felix', difficulty: 'hard' });
    const names = bots.map(b => b.name.toLowerCase());
    expect(new Set(names).size).toBe(3);
    expect(names).not.toContain('host');
  });

  it('deals a random personality in secret, and shows a chosen one', () => {
    const { room, hostId, guestId } = twoHumans();
    room.addBot(hostId, 'easy');                      // Random by default
    room.addBot(hostId, 'easy', 'Felix', 'maniac');
    const lobby = () => room.getStateForPlayer(guestId).players.filter(p => p.isBot);
    expect(lobby()[0]).toMatchObject({ personalityRandom: true, personality: undefined });
    expect(lobby()[1]).toMatchObject({ personalityRandom: false, personality: 'maniac' });
    // The bot still has a real personality to play with
    expect((room as any).players[2].personality).toBeTruthy();
  });

  it('reveals a random personality on the game-over screen', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS, { runoutDelayMs: 0 });
    room.addBot(room.hostId, 'easy');
    room.startGame(room.hostId);
    // The host shoves every hand until someone has every chip
    for (let step = 0; step < 2000 && room.getPhase() !== 'finished'; step++) {
      if (currentId(room) === room.hostId && room.getPhase() !== 'showdown') {
        room.handleAction(room.hostId, { type: 'ALL_IN' });
      }
      vi.advanceTimersByTime(500);
    }
    expect(room.getPhase()).toBe('finished');
    const bot = room.getStateForPlayer(room.hostId).players.find(p => p.isBot)!;
    expect(bot).toMatchObject({ personalityRandom: true });
    expect(bot.personality).toBeTruthy();
  });

  it('switches between Random and a chosen personality', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId, 'easy');
    const bot = (room as any).players[1];
    const botId = bot.id;
    const dealt = bot.personality;
    room.setBotPersonality(room.hostId, botId, 'random'); // already random: the same secret one
    expect(bot.personality).toBe(dealt);
    room.setBotPersonality(room.hostId, botId, 'nit');
    expect(room.getStateForPlayer(room.hostId).players[1]).toMatchObject({ personality: 'nit', personalityRandom: false });
    room.setBotPersonality(room.hostId, botId, 'random');
    expect(room.getStateForPlayer(room.hostId).players[1]).toMatchObject({ personality: undefined, personalityRandom: true });
  });

  it('never gives two bots the same list name', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', { ...OPTS, maxPlayers: 9 });
    for (let i = 0; i < 8; i++) room.addBot(room.hostId, 'easy');
    const names = room.getStateForPlayer(room.hostId).players.map(p => p.name);
    expect(new Set(names).size).toBe(9);
  });

  it('bots play their turns on a timer', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId, 'easy');
    room.addBot(room.hostId, 'easy');
    room.startGame(room.hostId);
    // First hand: button = player index 1 (a bot) acts first 3-handed
    const first = currentId(room);
    expect(first).not.toBe(room.hostId);
    const logLength = room.getStateForPlayer('x').handLog.length;
    vi.advanceTimersByTime(DEFAULT_TIMING.dealDelayMs + MAX_THINK_MS);
    expect(room.getStateForPlayer('x').handLog.length).toBeGreaterThan(logLength);
  });

  it("bots see everyone's session stats when they decide", () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId, 'easy');
    room.addBot(room.hostId, 'easy');
    // [hand number, hands the host has in the stats] at each bot decision
    const seen: [number, number][] = [];
    const bot = (room as any).bot;
    const think = bot.think.bind(bot);
    bot.think = (state: any, id: string, p: any, d: any) => {
      seen.push([state.handNumber, state.playerStats?.[room.hostId]?.hands ?? 0]);
      return think(state, id, p, d);
    };
    room.startGame(room.hostId);
    // The host folds whenever it's their turn. Play until a bot decides after the first hand
    // (if the host folds first and the bots don't need to act, that can take a few hands).
    for (let step = 0; step < 300 && !seen.some(([n]) => n >= 2); step++) {
      if (currentId(room) === room.hostId && room.getPhase() !== 'showdown') {
        room.handleAction(room.hostId, { type: 'FOLD' });
      }
      vi.advanceTimersByTime(500);
    }
    expect(seen.some(([n]) => n >= 2)).toBe(true);
    // Every decision sees each finished hand tallied, and only those
    for (const [hand, hands] of seen) expect(hands).toBe(hand - 1);
  });

  it('a bot whose decision throws checks or folds instead of freezing the table', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId, 'easy');
    room.addBot(room.hostId, 'easy');
    (room as any).bot.think = () => { throw new Error('boom'); };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    room.startGame(room.hostId);
    const bot = currentId(room);
    vi.advanceTimersByTime(DEFAULT_TIMING.dealDelayMs + DEFAULT_TIMING.botDelayMs);
    const s = room.getStateForPlayer('x');
    expect(s.players.find(p => p.id === bot)!.status).toBe('folded');
    expect(currentId(room)).not.toBe(bot);
    errSpy.mockRestore();
  });

  it('cannot be removed, renamed or reconfigured during a game', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId, 'easy');
    const botId = room.getStateForPlayer('x').players[1].id;
    room.startGame(room.hostId);
    expect(() => room.removeBot(room.hostId, botId)).toThrow(/during a game/);
    expect(() => room.renameBot(room.hostId, botId, 'X')).toThrow(/during a game/);
    expect(() => room.setBotPersonality(room.hostId, botId, 'nit')).toThrow(/during a game/);
    expect(() => room.setBotDifficulty(room.hostId, botId, 'hard')).toThrow(/during a game/);
  });

  it('have a difficulty the host can change in the lobby (Intermediate by default)', () => {
    const { room, hostId, guestId } = twoHumans();
    room.addBot(hostId);
    const botOf = () => room.getStateForPlayer(hostId).players.find(p => p.isBot)!;
    expect(botOf().difficulty).toBe('medium');
    room.setBotDifficulty(hostId, botOf().id, 'easy');
    expect(botOf().difficulty).toBe('easy');
    expect(() => room.setBotDifficulty(guestId, botOf().id, 'hard')).toThrow(/Only the host/);
  });

  it('waits for the cards to be dealt before the first bot of a hand acts, and only then', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS);
    room.addBot(room.hostId);
    room.addBot(room.hostId);
    (room as any).bot.think = () => ({ action: { type: 'CALL' }, thinkMs: 400 });
    const actions = () => room.getStateForPlayer('x').events.filter(e => e.type === 'PLAYER_ACTED').length;
    room.startGame(room.hostId); // the button, a bot, is first to act 3-handed
    vi.advanceTimersByTime(DEFAULT_TIMING.dealDelayMs + 399);
    expect(actions()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(actions()).toBe(1);
    vi.advanceTimersByTime(400); // the next bot only takes its thinking time
    expect(actions()).toBe(2);
  });

  it("scales bots' thinking time by the room's bot speed", () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS, { botDelayMs: 120, dealDelayMs: 0 });
    room.addBot(room.hostId);
    room.addBot(room.hostId);
    room.startGame(room.hostId);
    const logLength = room.getStateForPlayer('x').handLog.length;
    vi.advanceTimersByTime(MAX_THINK_MS / 10);
    expect(room.getStateForPlayer('x').handLog.length).toBeGreaterThan(logLength);
  });
});

describe('GameRoom — seats', () => {
  it('bots count towards max players', () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', { ...OPTS, maxPlayers: 3 });
    room.addBot(room.hostId, 'easy');
    room.addBot(room.hostId, 'easy');
    expect(() => room.addPlayer('late', 'Late')).toThrow(/full/);
  });

  it('the host leaving the lobby hands the room to the next human', () => {
    const { room, hostId, guestId } = twoHumans();
    room.leave(hostId);
    const s = room.getStateForPlayer(guestId);
    expect(s.hostId).toBe(guestId);
    expect(s.players.map(p => p.id)).toEqual([guestId]);
  });
});

describe('GameRoom — disconnects', () => {
  it("a disconnected player's turn is auto-played after the grace period", () => {
    const { room, hostId, guestId } = twoHumans();
    room.startGame(hostId);
    const actor = currentId(room);
    room.handleDisconnect(actor, actor === hostId ? 'host-sock' : 'guest-sock');

    vi.advanceTimersByTime(DEFAULT_TIMING.disconnectGraceMs - 1);
    expect(currentId(room)).toBe(actor);
    vi.advanceTimersByTime(1);
    // Facing the big blind heads-up: auto-fold
    expect(room.getPhase()).toBe('showdown');
    expect([hostId, guestId]).toContain(actor);
  });

  it('reconnecting with the seat token cancels the auto-play', () => {
    const { room, hostId, guestId, guestToken } = twoHumans();
    room.startGame(hostId);
    // Make sure it's the guest's turn
    if (currentId(room) !== guestId) room.handleAction(hostId, { type: 'CALL' });
    expect(currentId(room)).toBe(guestId);

    room.handleDisconnect(guestId, 'guest-sock');
    vi.advanceTimersByTime(5000);
    room.handleReconnect(guestId, guestToken, 'guest-sock-2');
    vi.advanceTimersByTime(DEFAULT_TIMING.disconnectGraceMs * 2);
    expect(currentId(room)).toBe(guestId);
    expect(room.getSocketId(guestId)).toBe('guest-sock-2');
  });

  it('rejects a reconnect with the wrong token', () => {
    const { room, guestId } = twoHumans();
    expect(() => room.handleReconnect(guestId, 'nope', 's')).toThrow();
  });

  it("a stale socket's disconnect does not clobber a newer connection", () => {
    const { room, guestId, guestToken } = twoHumans();
    room.handleReconnect(guestId, guestToken, 'new-sock');
    room.handleDisconnect(guestId, 'guest-sock');
    expect(room.getSocketId(guestId)).toBe('new-sock');
  });
});

describe('GameRoom — pausing while no humans are connected', () => {
  const TEN_MINUTES = 10 * 60_000;

  function humanAndBots() {
    const room = new GameRoom('ROOM01', 'sock', 'Host', OPTS);
    room.addBot(room.hostId, 'medium');
    room.addBot(room.hostId, 'medium');
    const token = room.hostToken;
    room.startGame(room.hostId);
    return { room, hostId: room.hostId, token };
  }
  const snapshot = (room: GameRoom) => {
    const s = room.getStateForPlayer(room.hostId);
    return { hand: s.handNumber, phase: s.phase, log: s.handLog.length, chips: s.players.map(p => p.chips) };
  };

  it("holds the player's turn instead of folding it", () => {
    const { room, hostId, token } = humanAndBots();
    for (let i = 0; i < 100 && currentId(room) !== hostId; i++) vi.advanceTimersByTime(500);
    expect(currentId(room)).toBe(hostId);
    room.handleDisconnect(hostId, 'sock');
    const before = snapshot(room);
    vi.advanceTimersByTime(TEN_MINUTES);
    expect(snapshot(room)).toEqual(before);

    room.handleReconnect(hostId, token, 'sock-2');
    expect(currentId(room)).toBe(hostId);
    room.handleAction(hostId, { type: 'FOLD' });
  });

  it("holds a bot's turn, and the bot acts after the player returns", () => {
    const { room, hostId, token } = humanAndBots();
    if (currentId(room) === hostId) room.handleAction(hostId, { type: 'CALL' });
    expect(currentId(room)).not.toBe(hostId);
    room.handleDisconnect(hostId, 'sock');
    const before = snapshot(room);
    vi.advanceTimersByTime(TEN_MINUTES);
    expect(snapshot(room)).toEqual(before);

    room.handleReconnect(hostId, token, 'sock-2');
    vi.advanceTimersByTime(DEFAULT_TIMING.dealDelayMs + MAX_THINK_MS);
    expect(snapshot(room).log).toBeGreaterThan(before.log);
  });

  it('deals no new hand until someone is back', () => {
    const { room, hostId, guestId, guestToken } = twoHumans();
    room.startGame(hostId);
    room.handleAction(currentId(room), { type: 'FOLD' });
    expect(room.getPhase()).toBe('showdown');
    room.handleDisconnect(hostId, 'host-sock');
    room.handleDisconnect(guestId, 'guest-sock');
    vi.advanceTimersByTime(TEN_MINUTES);
    expect(room.getPhase()).toBe('showdown');

    room.handleReconnect(guestId, guestToken, 'guest-sock-2');
    vi.advanceTimersByTime(DEFAULT_TIMING.nextHandDelayMs);
    expect(room.getStateForPlayer(guestId).handNumber).toBe(2);
  });
});

describe('GameRoom — dealer button', () => {
  it('moves to the seat after a dealer who busted', () => {
    const room = new GameRoom('ROOM01', 'h', 'A', OPTS);
    const internals = room as any;
    for (const name of ['B', 'C', 'D']) room.addPlayer(`${name}-sock`, name);
    const [a, b, c, d] = internals.players;
    internals.dealerPlayerId = d.id; // D dealt last hand and busted
    d.chips = 0;
    expect(internals.buttonAnchorId([a, b, c])).toBe(c.id); // engine advances C → A
    internals.dealerPlayerId = b.id; // B busted
    b.chips = 0;
    expect(internals.buttonAnchorId([a, c, d].filter(p => p.chips > 0))).toBe(a.id); // A → C
  });
});

describe('GameRoom — preferences', () => {
  it('reveal-all-hands is applied per viewer', () => {
    const { room, hostId, guestId } = twoHumans();
    room.setPreferences(guestId, { revealAllHands: true });
    room.startGame(hostId);
    room.handleAction(currentId(room), { type: 'FOLD' });
    const guestView = room.getStateForPlayer(guestId);
    const hostView = room.getStateForPlayer(hostId);
    expect(Object.keys(guestView.showdownHands!)).toHaveLength(2);
    expect(Object.keys(hostView.showdownHands!)).toHaveLength(0);
  });
});

describe('GameRoom — pause between hands', () => {
  it('waits longer after a showdown than after a fold', () => {
    const { room, hostId } = twoHumans();
    room.startGame(hostId);

    room.handleAction(currentId(room), { type: 'FOLD' });
    vi.advanceTimersByTime(DEFAULT_TIMING.nextHandDelayMs - 1);
    expect(room.getPhase()).toBe('showdown');
    vi.advanceTimersByTime(1);
    expect(room.getStateForPlayer(hostId).handNumber).toBe(2);

    // Check it down to a showdown
    while (room.getPhase() !== 'showdown') {
      const id = currentId(room);
      try { room.handleAction(id, { type: 'CHECK' }); } catch { room.handleAction(id, { type: 'CALL' }); }
    }
    expect(room.getStateForPlayer(hostId).winners?.some(w => w.cards?.length === 5)).toBe(true);
    vi.advanceTimersByTime(DEFAULT_TIMING.showdownDelayMs - 1);
    expect(room.getPhase()).toBe('showdown');
    vi.advanceTimersByTime(1);
    expect(room.getStateForPlayer(hostId).handNumber).toBe(3);
  });
});

describe('GameRoom — player stats', () => {
  it('counts each finished hand once, for every player, and keeps them through a rematch', () => {
    const { room, hostId, guestId } = twoHumans();
    room.startGame(hostId);
    expect(room.getStateForPlayer(hostId).playerStats).toEqual({});

    room.handleAction(currentId(room), { type: 'FOLD' });
    const stats = room.getStateForPlayer(guestId).playerStats!;
    expect(stats[hostId].hands).toBe(1);
    expect(stats[guestId].hands).toBe(1);

    // Further state changes during the showdown pause don't count the hand again
    room.setPreferences(hostId, { revealAllHands: true });
    expect(room.getStateForPlayer(hostId).playerStats![hostId].hands).toBe(1);

    vi.advanceTimersByTime(DEFAULT_TIMING.nextHandDelayMs);
    room.handleAction(currentId(room), { type: 'FOLD' });
    expect(room.getStateForPlayer(hostId).playerStats![hostId].hands).toBe(2);

    // Play to the end, then rematch
    for (let hand = 0; hand < 100 && room.getPhase() !== 'finished'; hand++) {
      vi.advanceTimersByTime(DEFAULT_TIMING.showdownDelayMs);
      while (!['showdown', 'finished'].includes(room.getPhase())) {
        const id = currentId(room);
        try { room.handleAction(id, { type: 'ALL_IN' }); } catch { room.handleAction(id, { type: 'CALL' }); }
      }
    }
    const finished = room.getStateForPlayer(hostId);
    const handsPlayed = finished.playerStats![hostId].hands;
    expect(handsPlayed).toBeGreaterThan(2);
    // The game-over screen gets them too
    expect(finished.phase).toBe('finished');

    room.rematch(hostId);
    expect(room.getStateForPlayer(hostId).playerStats![hostId].hands).toBe(handsPlayed);
    room.startGame(hostId);
    room.handleAction(currentId(room), { type: 'FOLD' });
    expect(room.getStateForPlayer(hostId).playerStats![hostId].hands).toBe(handsPlayed + 1);
  });

  it('counts river rescues and bad beats, matching what each player can work out', () => {
    const { room, hostId, guestId } = twoHumans({ startingChips: 10_000 });
    room.startGame(hostId);
    let rescues = 0, badBeats = 0, net = 0;
    for (let hand = 0; hand < 60; hand++) {
      while (room.getPhase() !== 'showdown') {
        const id = currentId(room);
        try { room.handleAction(id, { type: 'CHECK' }); } catch { room.handleAction(id, { type: 'CALL' }); }
      }
      const mine = riverLuck(room.getStateForPlayer(hostId));
      const theirs = riverLuck(room.getStateForPlayer(guestId));
      expect(mine).toEqual(theirs);
      if (mine[hostId].outcome === 'rescue') rescues++;
      if (mine[hostId].outcome === 'badBeat') badBeats++;
      net += mine[hostId].chips + mine[guestId].chips;
      vi.advanceTimersByTime(DEFAULT_TIMING.showdownDelayMs);
    }
    const stats = room.getStateForPlayer(hostId).playerStats!;
    expect(stats[hostId]).toMatchObject({ showdowns: 60, riverRescues: rescues, badBeats });
    // Heads-up, one player's rescue is the other's bad beat
    expect(stats[guestId]).toMatchObject({ riverRescues: badBeats, badBeats: rescues });
    expect(rescues + badBeats).toBeGreaterThan(0);
    expect(net).toBeCloseTo(0);
  });

  it("changing a bot's personality resets that bot's stats only", () => {
    const room = new GameRoom('ROOM01', 'host-sock', 'Host', OPTS, { runoutDelayMs: 0 });
    room.addBot(room.hostId, 'easy');
    const botId = room.getStateForPlayer('x').players[1].id;
    room.setBotPersonality(room.hostId, botId, 'nit');
    room.startGame(room.hostId);

    // Host shoves every hand; the bot acts on its timer
    for (let step = 0; step < 2000 && room.getPhase() !== 'finished'; step++) {
      if (currentId(room) === room.hostId && !['showdown', 'finished'].includes(room.getPhase())) {
        try { room.handleAction(room.hostId, { type: 'ALL_IN' }); } catch { room.handleAction(room.hostId, { type: 'CALL' }); }
      }
      vi.advanceTimersByTime(500);
    }
    expect(room.getPhase()).toBe('finished');
    room.rematch(room.hostId);

    room.setBotPersonality(room.hostId, botId, 'nit'); // unchanged: kept
    expect(room.getStateForPlayer('x').playerStats![botId].hands).toBeGreaterThan(0);
    room.setBotPersonality(room.hostId, botId, 'maniac');
    const stats = room.getStateForPlayer('x').playerStats!;
    expect(stats[botId]).toBeUndefined();
    expect(stats[room.hostId].hands).toBeGreaterThan(0);
  });
});

describe('GameRoom — all-in runout', () => {
  const step = DEFAULT_TIMING.runoutDelayMs;

  function allIn() {
    const t = twoHumans({}, {});
    t.room.startGame(t.hostId);
    t.room.handleAction(currentId(t.room), { type: 'ALL_IN' });
    t.room.handleAction(currentId(t.room), { type: 'CALL' });
    const board = () => t.room.getStateForPlayer(t.hostId).communityCards.length;
    return { ...t, board };
  }

  it('shows the hands first, then deals one street at a time', () => {
    const { room, hostId, board } = allIn();
    const changes = vi.fn();
    room.onStateChange = changes;

    const start = room.getStateForPlayer(hostId);
    expect(start).toMatchObject({ phase: 'preflop', runout: true, isMyTurn: false, communityCards: [] });
    expect(start.winners).toBeUndefined();
    expect(start.players.every(p => p.cards.every(c => c !== null))).toBe(true);

    const seen: number[] = [];
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(step - 1);
      expect(board()).toBe(seen.at(-1) ?? 0); // not early
      vi.advanceTimersByTime(1);
      seen.push(board());
    }
    expect(seen).toEqual([3, 4, 5]);
    expect(room.getPhase()).toBe('river'); // the river gets its own moment before the result
    vi.advanceTimersByTime(step);
    expect(room.getPhase()).toBe('showdown');
    expect(room.getStateForPlayer(hostId)).toMatchObject({ runout: false });
    expect(room.getStateForPlayer(hostId).winners!.length).toBeGreaterThan(0);
    expect(changes).toHaveBeenCalledTimes(4); // every street is broadcast

    // The usual pause to read the result starts only now
    vi.advanceTimersByTime(DEFAULT_TIMING.showdownDelayMs - 1);
    expect(room.getPhase()).toBe('showdown');
    vi.advanceTimersByTime(1);
    expect(room.getPhase()).not.toBe('showdown');
  });

  it('pauses while nobody is connected, and carries on when someone returns', () => {
    const { room, hostId, guestId, guestToken, board } = allIn();
    vi.advanceTimersByTime(step);
    expect(board()).toBe(3);
    room.handleDisconnect(hostId, 'host-sock');
    vi.advanceTimersByTime(step);
    expect(board()).toBe(4); // the guest is still watching
    room.handleDisconnect(guestId, 'guest-sock');
    vi.advanceTimersByTime(step * 10);
    expect(board()).toBe(4);
    room.handleReconnect(guestId, guestToken, 'guest-sock-2');
    vi.advanceTimersByTime(step);
    expect(board()).toBe(5);
    vi.advanceTimersByTime(step);
    expect(room.getPhase()).toBe('showdown');
  });

  it('stops dealing once the room is destroyed', () => {
    const { room, board } = allIn();
    room.destroy();
    vi.advanceTimersByTime(step * 10);
    expect(board()).toBe(0);
  });
});

describe('GameRoom — events', () => {
  it('numbers events in one unbroken run across hands and a rematch', () => {
    const { room, hostId, guestId } = twoHumans();
    const seen: number[] = [];
    let last = 0;
    // What a client does: act only on events later than the last one it saw
    room.onStateChange = () => {
      const { events } = room.getStateForPlayer(guestId);
      for (const e of events) if (e.seq > last) { seen.push(e.seq); last = e.seq; }
    };
    const playGame = () => {
      room.startGame(hostId);
      for (let hand = 0; hand < 100 && room.getPhase() !== 'finished'; hand++) {
        while (!['showdown', 'finished'].includes(room.getPhase())) {
          const id = currentId(room);
          try { room.handleAction(id, { type: 'ALL_IN' }); } catch { room.handleAction(id, { type: 'CALL' }); }
        }
        vi.advanceTimersByTime(DEFAULT_TIMING.showdownDelayMs);
      }
      expect(room.getPhase()).toBe('finished');
      expect(room.getStateForPlayer(guestId).events).toEqual([]);
    };
    playGame();
    const firstGame = seen.length;
    room.rematch(hostId);
    playGame();
    expect(firstGame).toBeGreaterThan(0);
    expect(seen.length).toBeGreaterThan(firstGame);
    expect(seen).toEqual(seen.map((_, i) => i + 1));
  });

  it('adds no events when something other than the game changes', () => {
    const { room, hostId, guestId, guestToken } = twoHumans();
    room.startGame(hostId);
    const before = room.getStateForPlayer(hostId).events.length;
    room.setPreferences(hostId, { revealAllHands: true });
    room.handleDisconnect(guestId, 'guest-sock');
    room.handleReconnect(guestId, guestToken, 'guest-sock-2');
    expect(room.getStateForPlayer(hostId).events).toHaveLength(before);
  });
});
