# Poker

A multiplayer Texas Hold'em poker app built with TypeScript, React, and Socket.io.

## Stack

| Layer | Tech |
|---|---|
| Client | Vite + React + TypeScript |
| Server | Node.js + Express + Socket.io |
| Shared | TypeScript types & event contracts |
| Tests | Vitest |

## Project Structure

```
poker/
├── shared/       # Types, Socket.io events, hand evaluator, positions and range charts
├── server/       # Game server — all game logic lives here
│   └── src/
│       ├── Deck.ts           # 52-card deck with Fisher-Yates shuffle
│       ├── HandEvaluator.ts  # Best 5-from-7 hand evaluation and comparison
│       ├── GameEngine.ts     # Texas Hold'em state machine
│       ├── BotPlayer.ts      # Bot AI entry point: one plan per hand, preflop/postflop dispatch
│       ├── bot/              # Preflop and postflop decisions, personality and skill profiles, timing
│       ├── GameRoom.ts       # Room lifecycle: lobby, bot/turn timers, reconnects, game over
│       ├── RoomManager.ts    # Room registry, socket→seat index, empty-room cleanup
│       ├── validation.ts     # Parses and validates every client→server message
│       └── index.ts          # Socket.io server entry point
└── client/       # React UI
    └── src/
        ├── components/
        │   ├── MainMenu.tsx          # Home, Create, Join, and Lobby screens
        │   ├── PokerTable.tsx        # Main game view (desktop and phone layouts)
        │   ├── GameOver.tsx          # Final standings and rematch
        │   ├── CardComponent.tsx     # Individual card rendering (with flip animation)
        │   ├── PlayerSeat.tsx        # Per-player area with cards, chips, badges
        │   ├── ActionPanel.tsx       # Fold / Check / Call, plus bet sizes (presets, All-in, Custom)
        │   ├── OddsPanel.tsx         # Odds Assistant: equity, outs, pot odds, recommendations
        │   ├── HandHistoryPanel.tsx  # Completed hands, copyable as text
        │   ├── HandRankingsGuide.tsx # Hand rankings reference
        │   ├── PositionGuide.tsx     # Position Guide modal
        │   ├── RangeChart.tsx        # 13×13 starting-hand chart
        │   └── SettingsModal.tsx     # Learning tools toggles
        ├── betting/                  # Standard bet sizes for each street
        ├── layout/                   # Seat placement around the table; phone/desktop layout switch
        ├── learning/                 # Odds Assistant logic (advisor), position guide, hand review, stats, session, drills
        ├── settings.ts               # Settings (saved in localStorage)
        ├── lobbyMemory.ts            # Your name, table setup and bots from last game (localStorage)
        ├── session.ts                # Seat credentials for reconnecting after a refresh
        └── socket.ts                 # Typed Socket.io client
```

## Getting Started

### Prerequisites

- Node.js 24+ (see `.tool-versions`)
- npm 8+ (workspaces support)

### Install

```bash
npm install
```

### Run (development)

```bash
npm run dev
```

This starts both the server (port 3001) and the client (port 5173) concurrently. Open [http://localhost:5173](http://localhost:5173) in your browser.

### Run tests

```bash
npm test          # run once
npm run test:watch  # watch mode
npm run lint      # look for likely mistakes
npm run typecheck # check types
```

On every pull request, GitHub runs the tests, lint and type checks, builds the app, and checks that the server starts.

## How to Play

1. One player clicks **Create Game**, sets blinds and starting chips, and shares the 6-character room code.
2. Other players click **Join Game** and enter the code.
3. The host can add bots to fill empty seats, and set each bot's **difficulty** (Beginner, Intermediate, Expert: how well it plays) and **personality** (Nit, Calling Station, TAG, LAG, Maniac: what it likes to play), for example a Beginner TAG. Personality starts on **Random**: a secret one you have to read from how the bot plays, revealed when the game ends. Pick one when you want to practise against a particular style. Hover either menu for a description. Beginners give their hands away with their timing: quick when weak, slow before betting a strong hand.
4. The host clicks **Start Game**.
5. Play until one player has every chip; the host can then start a **Rematch**.

It works on phones too, held either way. Phones get a compact table with large action buttons, and History and the guides move into the ☰ menu.

The browser remembers your name, your table setup and the bots from your last game. Create and Join fill them back in, and in the lobby **+ Add Bot** brings back last game's bots by name, difficulty and personality setting ("+ Add Felix"). A Random bot stays Random, with a fresh secret personality.

Refreshing the page or briefly losing connection keeps your seat. If you're away when it's your turn, the game checks or folds for you after 15 seconds.

### Learning tools

**Practice Drills** (home screen) needs no table: quick raise/call/fold decisions with explanations. There are three drills: open or fold by seat, big blind defence, and pot odds with a draw.

To bet or raise, press Bet or Raise, then tap a size. Before the flop the sizes are multiples of the big blind (or of the raise you face); after it, fractions of the pot. There's also All-in, and Custom for typing any amount.

On a computer you can play with the keyboard: **F** folds, **C** checks or calls, **R** opens the bet sizes and **Esc** goes back. Going all-in always takes a click.

At the table, open **Settings** (⚙):

- **Odds Assistant** shows pot odds, outs, equity estimates and a recommended action on your turn.
- **Position Guide** (bottom-right, or the ☰ menu on a phone) explains how to play each seat, with an opening-range chart for each position. Every seat shows its position badge; hover it for a tip.
- **Player Stats** (bottom-right or the ☰ menu, or click a seat's stats): each player's VPIP, PFR, aggression and showdown rate over the session, with a guide to reading a player's style from them and how to play against each style. During play you make the reads yourself. The game-over screen shows the app's read on everyone, next to each bot's actual label. Stats carry over through rematches. Can be turned off in Settings.
- **Session summary** (the **Session** button, and the game-over screen): your compliance score (how often you matched the Odds Assistant), win rate in big blinds per 100 hands, hands and games won, and how you do when you follow the advice versus when you don't. Plus a title for your session, from *The Professor* to *Lucker Dog*.
- **Hand review**: open a hand in **History** to see your hole cards, your seat, and each of your decisions next to what the Odds Assistant would have done, and why. This works even with the Odds Assistant switched off.
- **Reveal all hands** shows every player's cards when a hand ends, including folded hands, so you can see what your opponents were playing. This is on by default; turn it off for standard poker rules.

Cards are dealt out from the dealer one at a time, and chips slide from each seat to its bet, into the pot at the end of a street, and to the winner. If your device is set to reduce motion, everything appears in place instead.

When everyone left is all-in, their hands turn face up and the rest of the board is dealt one street at a time. Each seat shows that player's chance of having the best hand, updated with every card (a split counts as a share). With side pots, that's the chance of winning the main pot.

When a hand goes to showdown, the winning five cards light up on the board and in the winner's hand, and the table waits 7 seconds before the next deal so you can read everyone's cards.

## Roadmap

See [ROADMAP.md](ROADMAP.md) for known bugs, planned features, and longer-term ideas.

## Multiplayer / Hosting

For local network play, run `npm run dev` on one machine and have others connect to that machine's local IP on port 5173.

For internet play, the server needs persistent hosting (Railway, Render, and Fly.io all have free tiers). Set the `CLIENT_URL` environment variable on the server to your deployed client URL, and set `VITE_SERVER_URL` in the client to your deployed server URL.
