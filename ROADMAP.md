# Roadmap

Where this project is headed. The app is already more than a poker table: the Odds Assistant, bot personalities, and hand history make it a **place to learn Hold'em by playing**. Most items below push further in that direction.

Items are grouped into phases roughly in priority order. Within a phase, order doesn't matter much.

---

## Phase 1 — Stabilize ✅

All bugs from the December 2026 code review are fixed. Each one has a regression test in `server/src/__tests__/`.

### Game engine
- [x] Heads-up, the button all-in from the small blind froze the table. Players who can't act are now skipped, and the board runs out when no more betting is possible.
- [x] A short all-in sent as `RAISE` no longer lowers the minimum raise.
- [x] An incomplete all-in raise no longer reopens the betting for players who already acted. Incomplete raises that add up to a full raise do reopen it (TDA rule). `GameState.canRaise` tells the client.
- [x] Folded hands and uncontested winners stay hidden by default. Revealing them is now a per-player setting: **Settings → Learning tools → Reveal all hands**. Hand history marks folded hands.
- [x] The minimum bet after the flop is 1 BB, in both the engine and the stated `minRaise`.
- [x] The dealer button no longer skips a seat when the previous dealer busts.
- [x] Uncalled bets are returned (and logged), not counted as winnings.
- [x] Odd chips in split pots go to the first winner left of the button.

### Room / server
- [x] **Game over**: a `finished` phase with final standings, and a host **Rematch** that resets stacks.
- [x] Bots can't be removed, renamed or reconfigured during a game.
- [x] A bot whose decision throws checks or folds instead of freezing the table. The room now owns all of its timers.
- [x] Disconnects: **refreshing reclaims your seat** (a token is kept in sessionStorage). A disconnected player's turn is auto-checked or folded after a 15 s grace period, then played instantly while they stay away. There's deliberately no turn timer for connected players, so learners can take their time.
- [x] Every socket message is validated (`server/src/validation.ts`).
- [x] Bots count towards `maxPlayers`.
- [x] Rooms are deleted 60 s after the last human disconnects. Players can **Leave** from the lobby and from the game-over screen. Host duties pass to another human if the host leaves or disconnects.

### Client
- [x] The raise slider resets for each decision and always sends a legal amount.
- [x] Fold is hidden when checking is free.
- [x] The Odds Assistant names positions correctly (button/blinds come from the server; heads-up handled).
- [x] OddsPanel hooks no longer run after an early return.

### Docs & tests
- [x] The README's Node version and project tree are updated.
- [x] Tests no longer only assert inside `if` blocks. A stackable deck (`Deck.withTopCards`) enables exact-hand tests.

---

## Phase 2 — Learn: positional play

### Position guide
Explain how your play should change depending on where you sit. Position may be the most important strategy idea that the app doesn't teach yet.

**Where it shows up**
- **Position badges on every seat**: BTN, SB, BB, UTG, HJ, CO. Today only D, SB, and BB are shown.
- **A "Position" row in the Odds Assistant**, with the blurb for your current seat available to expand.
- **A "Position Guide" modal**, opened from the table next to the Hand Rankings button and using the same pattern.
- **Position-aware recommendations**: feed position into the preflop advice. Today it's ignored, so the assistant gives the same advice for a hand under the gun and on the button.

**Implementation notes**
- Compute a `position` label on the server, where seat order and blinds are known, and add it to `PlayerState`. Handle heads-up (the button is also the small blind) and short-handed tables, where the early seats drop away first.
- Seat names by distance from the button: `BTN` → `CO` → `HJ` → `UTG+n` / `UTG`. At 6 players: UTG, HJ, CO, BTN, SB, BB.

**Draft copy**

> **Why position matters.** Acting after your opponents gives you *information* (you see what they do before you decide) and *control* (you decide how big the pot gets on each street). The same hand is worth more on the button than under the gun.
>
> Preflop, the player to the left of the big blind acts first, and the big blind acts last. On every street after that, the first remaining player left of the button acts first, and the button acts last.

> **Dealer (Button) — the best seat.** You act last on the flop, turn and river in every hand you play.
> - When the action folds to you, open-raise the widest range at the table: roughly 40–50% of hands at a 6-handed table.
> - Stealing the blinds pays off by itself. Only two players are left to act, and both will be out of position against you.
> - After the flop, use your position. Bet when checked to, take free cards with draws, and check behind with medium-strength hands to keep the pot small.

> **Small Blind — the worst seat after the flop.** You act first on every street after the flop.
> - You've already put in half a bet, which makes calling tempting. Resist it. Limping just lets the big blind raise you, or see a cheap flop with position on you.
> - Play *raise or fold*. If the action folds to you, raise a solid range (around 35–40%). Otherwise fold most hands.
> - Facing a raise, re-raise (3-bet) your strong hands instead of calling. Calling leaves you squeezed between the raiser and the big blind, and you'll play the pot out of position.

> **Big Blind — the best price, but a poor seat.** You already have a full bet in and you act last before the flop. After the flop, you'll be out of position against everyone except the small blind.
> - If nobody raised, you can check and see the flop for free. **Never fold when you can check.**
> - Against a single small raise, especially from the button or small blind, defend widely. Calling a 2.5 BB open needs only about 27% equity.
> - Against raises from early seats, or a raise with callers, tighten up. Those ranges are stronger, and you'll be out of position against several players.
> - After the flop you act first, so check-raising is your main weapon.

> **Other seats — tighten up the earlier you act.**
> - **Early (UTG):** the most players still to act behind you. Play the tightest range, about 12–18%: good pairs, AK–AJ, KQ, and suited aces. Avoid hands that play badly against a re-raise.
> - **Middle (Hijack):** loosen up slightly, to about 20%.
> - **Cutoff (just before the button):** the second-best seat. Open about 25–30%. If the button folds, you'll have position after the flop.
> - **Short-handed tables:** with fewer players, every seat is effectively "later", so widen every range.

> **Heads-up.** The dealer posts the small blind and acts *first* before the flop, but *last* on every street after it. Play most hands from the button, and defend the big blind widely.

*The percentages are rough guides for a 6-handed table with deep stacks. In a tournament, short stacks narrow ranges toward push-or-fold play.*

### More learning features
- [ ] **Preflop range charts**: a 13×13 grid for each position that highlights where your current hand falls.
- [ ] **Post-hand review**: in the hand history, show what the Odds Assistant would have recommended at each decision next to what you actually did. Record your own hole cards in the history even when you fold (they're missing today).
- [ ] **Opponent stats (HUD)**: VPIP, PFR, and aggression for each bot over the session. You learn to *spot* a Nit or a Maniac from their numbers instead of reading the label.
- [ ] **Drill mode**: show a spot (cards, position, action so far) and ask for fold/call/raise, then explain the answer. No full hand needed.
- [ ] **Session summary**: hands played, win rate, biggest pot, and which recommendations you followed or ignored.

---

## Phase 3 — Smarter Odds Assistant

- [ ] **Monte Carlo equity** in a Web Worker, against random hands or a range estimated from the action. It replaces both the fixed made-hand equity table and the rule-of-2/4 estimate for draws. The panel already enumerates every runout for the hand distribution, so the building blocks are there.
- [ ] **Count raises from the action log** instead of guessing from `currentBet / BB`. A standard 3-bet (about 7.5 BB) is classified as an open raise today, so the 3-bet advice almost never triggers.
- [ ] **Open-raise unopened pots.** "Strong" hands are currently told to *call* (limp) when nobody has raised. Combine this with position (Phase 2).
- [ ] **Base implied odds and stack depth on the effective stack.** "Up to X more at stake" currently adds up every opponent's whole stack, even though you can never win more than your own stack from each of them.
- [ ] **Stack-to-pot ratio (SPR)** and **board texture** (dry vs. wet, paired, monotone) in postflop advice.
- [ ] **Clamp suggested bet sizes** to the legal minimum raise. Half-pot can be below it in small pots.
- [ ] Replace the "Why?" Google search with built-in explanations that link to the Position Guide, glossary, and so on.

---

## Phase 4 — Better bots

### Bet sizing, stack depth and multiway pots
Bots mostly ignore how big a bet is. `BotPlayer` compares the bet to the pot (pot odds) in only one branch, for "marginal" hands. A "decent" or "strong" hand calls **any** amount, including an all-in for the whole stack. Baseline from a simulation of every starting hand, with the bot in the big blind, 50 BB deep (December 2026):

| Personality | Calls one all-in | Calls **two** all-ins | Calls a min-raise |
|---|---|---|---|
| Nit | 15% | 25% | 18% |
| TAG | 19% | 36% | 42% |
| LAG | 44% | 50% | 50% |
| Calling Station | 37% | 37% | 100% |
| Maniac | 100% | 100% | 100% |

Bots call *more* often against two all-ins than against one, because the extra chips improve the pot odds while the hand's strength score stays the same. A LAG calls a 50 BB shove about as often as a min-raise.

- [ ] **Price every call.** Compare the hand's *equity* (chance of winning) with the pot odds in every branch, not just for marginal hands. Make the "decent hand" branch fold to large bets.
- [ ] **Equity drops with each opponent.** Going all-in against two players needs a much stronger hand than against one. Count everyone still in the pot, all-in players included, and use multiway equity (the Odds Assistant's `multiwayPreflopEquity` is a starting point).
- [ ] **Read the bet size.** A big bet or shove represents a stronger range than a min-raise, so narrow the assumed range as the bet grows relative to the pot and the stacks. Ideally do this per opponent: a Maniac's shove is far wider than a Nit's, so calling a Maniac lighter is *correct*. That's a good lesson for learners to see.
- [ ] **Only bluff with bets, never with calls.** The bluff roll adds +0.3 to hand strength for *every* decision, so a LAG "bluffs" by calling an all-in with junk 22% of the time.
- [ ] **Stack depth.** Play differently when short (push or fold at ≤ 15 BB) and when deep, and weigh stack-to-pot ratio after the flop. The current scaling for how much of the stack a call commits only applies to marginal hands.
- [ ] **Cap re-raise wars.** Two aggressive bots re-raise each other until someone is all-in, because the strong-hand branch always re-raises. Require stronger hands for each 4-bet and 5-bet, even for a Maniac.
- [ ] **A bot test harness.** Turn the simulation above into a test that checks each personality's calling and raising ranges stay within target bands, so tuning one personality can't quietly break another.

### Other improvements
- [ ] **Relative hand strength after the flop.** Today it's `handRank / 8`, so a TAG folds two pair to any bet about 90% of the time, and a Nit folds trips. A pair that comes from the board is scored the same as top pair. Use Monte Carlo equity, or at least handle top/middle/bottom pair, kickers, and draws.
- [ ] **Commit to a plan for the whole hand.** The bluff roll is independent at every decision, so bots bet a bluff on the flop and then give up at random. Roll once per hand per personality.
- [ ] **Position awareness**: open wider on the button, tighter early, and bluff less into several opponents.
- [ ] **Realistic preflop sizing**: bots open to about 2 BB. Use 2.5–3 BB, plus 1 BB for each limper.
- [ ] **Difficulty levels.** The `BotDifficulty` type exists but only has `'easy'`. Personality and difficulty could be separate settings.
- [ ] **Vary bot timing**: think longer on big decisions and snap-check obvious ones. It makes bots feel human, and it can act as a learnable "tell".

---

## Phase 5 — Table feel: animations & polish

The card flip is in. Next:

- [ ] **Dealing animation**: hole cards fly from the dealer to each seat at the start of a hand.
- [ ] **Chip movement**: bets slide from a seat into the pot, and the pot slides to the winner at showdown.
- [ ] **Highlight the winning hand.** `WinnerInfo.cards` is already computed on the server but never displayed. Light up the five winning cards and dim the rest.
- [ ] **Pace the all-in runout**: reveal flop → turn → river with a pause between each, instead of all five cards at once.
- [ ] **Turn timer ring** around the active player's seat. It pairs with auto-fold (Phase 1).
- [ ] **A real 3D flip** with front and back faces. Today only the face rotates in. Also stagger the flip delay within each street: the turn card currently waits 300 ms because it's index 3.
- [ ] **Sound effects** (chips, card snap, check knock), with a mute toggle in Settings.
- [ ] Respect **`prefers-reduced-motion`**.
- [ ] **Hero seat at the bottom.** `seatPositions` currently puts *you* at the top of the oval, far from the action panel.
- [ ] **Mobile layout**: the table, seats, and panels don't adapt to narrow screens yet.
- [x] Keep Settings between sessions (localStorage) and add a close button to the modal.
- [ ] Raise shortcuts (½ pot, ⅔ pot, pot) and keyboard shortcuts (F / C / R).

---

## Phase 6 — Architecture & tooling

- [ ] **Event stream next to snapshots.** The server only sends full state snapshots, so the client can't tell *what happened* (a bet moved from seat 3, the pot went to seat 5). Send ordered game events (`BET`, `DEAL_FLOP`, `POT_AWARDED`, …) with a sequence number. This is the key enabler for the Phase 5 animations and for hand replays.
- [ ] **Seedable RNG** in `GameEngine`. The deck is already injectable (`createDeck`) and tests can stack it. A seed would add "replay this hand" and drills. Use `crypto` randomness for real games.
- [ ] **One engine per game, not per hand.** `GameRoom` still rebuilds `GameEngine` every hand, copying stacks and the button across via `getChipCounts()` / `getDealerId()`. Letting the engine own stacks, the button, and the hand count would remove that hand-off.
- [x] **The room owns its timers.** Bot turns, auto-play for disconnected players, and the next-hand pause all live in `GameRoom`, which reports changes through `onStateChange` and can `destroy()` itself.
- [ ] **Shared poker-logic module.** `RANK_VALUE` is defined three times, and there are two separate preflop strength models (the bot's and the Odds Assistant's). Move the Odds Assistant's ~600 lines of pure logic out of the React component into `shared/src/advisor/`, so bots and the assistant share one model, and unit-test it.
- [x] **Validation** for every client → server message (hand-written parsers in `server/src/validation.ts`; consider zod in `shared/` if the protocol grows).
- [ ] **ESLint** with `eslint-plugin-react-hooks`, plus **CI** (GitHub Actions) running tests and typechecks on every PR.
- [ ] Small duplicates: `fmtChips` in four files, `SUIT_SYMBOL` in two.

---

## Ideas parking lot

Bigger or less certain ideas. Promote them when they feel right.

- **Cash-game mode**: rebuys, sit out / sit in, no blind increases.
- **Spectator mode**, plus a "watch bots play" demo for the home screen.
- **Table chat and emotes.**
- **Persistent accounts and stats** across sessions (requires a database; today everything is in memory).
- **Hand replayer**: step through any past hand street by street (needs the event stream and seedable deck).
- **Other variants**: Omaha (PLO) and short-deck. The engine, evaluator, and advisor would need to be generalized.
- **Tournament features**: a blind level countdown, an "N hands until blinds go up" indicator, and antes at higher levels.
- **Deployment guide**: a one-click deploy (Fly.io / Render) with a health check, since rooms live in memory.
