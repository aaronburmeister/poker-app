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
- [x] Disconnects: **refreshing reclaims your seat** (a token is kept in sessionStorage). A disconnected player's turn is auto-checked or folded after a 15 s grace period, then played instantly while they stay away. If no humans are connected, the whole game pauses until one is back. There's deliberately no turn timer for connected players, so learners can take their time.
- [x] Every socket message is validated (`server/src/validation.ts`).
- [x] Bots count towards `maxPlayers`.
- [x] Rooms are deleted 15 minutes after the last human disconnects (it was 60 s, which lost games when a phone locked or switched apps). Coming back to the tab reconnects right away. A server restart or deploy still ends every game. Players can **Leave** from the lobby and from the game-over screen. Host duties pass to another human if the host leaves or disconnects.

### Client
- [x] The raise slider resets for each decision and always sends a legal amount.
- [x] Fold is hidden when checking is free.
- [x] The Odds Assistant names positions correctly (button/blinds come from the server; heads-up handled).
- [x] OddsPanel hooks no longer run after an early return.

### Docs & tests
- [x] The README's Node version and project tree are updated.
- [x] Tests no longer only assert inside `if` blocks. A stackable deck (`Deck.withTopCards`) enables exact-hand tests.

---

## Phase 2 — Learn: positional play ✅

### Position guide ✅
Explains how your play should change depending on where you sit.

- [x] **Position badges on every seat** (BTN, SB, BB, UTG, UTG+1, UTG+2, LJ, HJ, CO), worked out by the server for each hand. Short tables drop the early seats first, and heads-up the button is also the small blind. Hover a badge for a one-line tip.
- [x] **Position Guide** (bottom-right, next to Hand Rankings): why position matters, a tab for each seat group (early, middle, cutoff, button, small blind, big blind, heads-up) with tips, and that seat's chart with your hand outlined.
- [x] **Odds Assistant "Position" row**: your seat, a one-line tip, a link to its guide tab, and whether your hand is in the chart that applies right now.
- [x] **Position-aware preflop advice**: when it folds to you, raise hands in your seat's opening range and fold the rest (raise-or-fold from the small blind); defend the big blind against one small raise using the defending chart; opening sizes add 1 BB per limper.

The guide text lives in `client/src/learning/positionGuide.ts`. The charts are in `shared/src/ranges.ts`, written in standard range shorthand (`22+, A2s+, KTs+, AJo+`) so bots can use them later.

### More learning features
- [x] **Preflop range charts**: a 13×13 grid for each position that highlights where your current hand falls (in the Position Guide). Possible next step: charts for facing a raise (3-bet or fold, by position).
- [x] **Post-hand review**: each hand in History records your hole cards and seat (even when you fold) and lists your decisions. Each one shows the board, what you did, the Odds Assistant's advice and reasoning, whether they match, and whether a bet was sized inside the suggestion. Works with the Odds Assistant panel on or off, and is included in Copy.
- [x] **Opponent stats (HUD)**: the server tallies VPIP, PFR, AF and WTSD for every player over the session (`shared/src/stats.ts`). Each seat shows VPIP/PFR and the hand count. During play there are no style labels: reading players is the learner's job. The app's read (Nit, TAG, LAG, Calling Station, Maniac, after 15 hands) appears on the game-over screen. Looseness is judged against the table size, since everyone plays more hands short-handed. The **Player Stats** window explains each number and how to spot and play each style. Can be turned off in Settings. Stats carry over through rematches (a bot's reset if its personality changes). The game-over screen shows each player's numbers and read under their name, next to the bot's label.
- [x] **Drill mode** (**Practice Drills** on the home screen, no table needed):
  - **Three drills**, each with a clear right answer: *Open or fold* (opening charts by seat), *Big blind defence* (defending chart against a 2.5 BB late-position raise), and *Pot odds* (a turn all-in against your draw: outs ÷ 46 versus the price, with spots within 3% skipped).
  - **Hands near each chart's edge**, where the learning is, rather than obvious folds.
  - **After each answer**: an explanation, plus the chart with your hand outlined for preflop drills.
  - **Scoring**: accuracy and streaks for each drill, saved between visits. Keyboard: R / C / F to answer, Enter for the next drill (`client/src/learning/drills.ts`).
  - **Next ideas**: post-flop bet sizing, 3-bet-or-fold by position, and drills built from your own hand history (spots where you differed from the advice).
- [x] **Session summary**: on the game-over screen and in a **Session** window during play.
  - **Compliance score**: the share of your decisions that matched the Odds Assistant.
  - **Win rate**: big blinds per 100 hands, plus hands won, games won and biggest pot.
  - **Coaching lines**: your results when you followed the advice versus when you didn't, and your most common difference (e.g. "calling when the advice was to fold").
  - **A title** from compliance × results, on a 3×3 grid: *The Professor*, *Robbed by the River*, *Clever Girl*, *Lucker Dog*, *Dubber*, and so on.
  - Lasts across rematches and refreshes (`client/src/learning/sessionSummary.ts`).

---

## Phase 3 — Smarter Odds Assistant ✅

Includes feedback from a Gemini review (December 2026), mostly about the implied-odds maths.

Split into three parts, one PR each:

- **3a. Fix wrong advice** ✅: count raises, isolate limpers, legal bet sizes.
- **3b. Real equity** ✅: Monte Carlo against likely ranges, and the right price when short-stacked.
- **3c. Better reasoning** ✅: implied odds, SPR and board texture, built-in explanations.

### Advice
- [x] **Monte Carlo equity (3b)** against the hands each opponent is likely to hold (`client/src/learning/opponentRanges.ts`): a range from their preflop action, narrowed by every bet, raise and call since. It replaces the fixed equity tables; the rule of 2 and 4 stays as "quick maths" for draws.
  - **No Web Worker:** 3,000 deals take a few milliseconds, so the panel and the post-hand review share one synchronous calculation. It's seeded from the spot, so the numbers don't flicker.
  - **Value bets and raises** go by your equity against the hands that would call, not everything they could hold.
  - **Neutral reads:** it assumes solid opponents and doesn't use their session stats. Adjusting to a player's stats could come later.
- [x] **Count raises from the action log (3a)** (`client/src/learning/preflopAction.ts`) instead of guessing from `currentBet / BB`, which called a standard 3-bet an open raise. One very big raise still counts as a stronger range.
- [x] **Rewrite the advice against 3-bets and 4-bets (3a).** It almost never showed before, so its mistakes went unnoticed: it folded JJ and TT, called with hands like JTs, and described AQs as AK. It now goes by the exact hand, and accounts for whether you've already put money in, the stacks, the price, heads-up play and short-stack shoves.
- [x] **Isolate limpers (3a).** Strong hands raise after one or more limps instead of calling, 1 BB bigger per limper.
- [x] **Real implied-odds maths (3c)** (`client/src/learning/spotContext.ts`), replacing "Up to X more at stake if you hit".
  - **The standard calculation:** when your equity *e* is short of the price, you need to win roughly *W* ≥ call ÷ *e* − (pot + call) more on later streets when you hit, for the call to pay.
  - **Shown in the panel:** e.g. "To make this call worthwhile you need to win about 340 more when you hit; the effective stack behind is 900."
  - **Effective stacks:** cap the opponents' chips (and the deep-stack logic) at the effective stack, the smaller of yours and theirs.
  - **Reverse implied odds:** discount hands that hit but are often second best (weak kickers, low flushes).
- [x] **Stack-to-pot ratio (SPR)** and **board texture (3c)** in postflop advice. Wet boards get bigger bets. With a high SPR, one pair calls instead of raising; with a low one, it takes less to raise.
- [x] **Big blind calls big raises with enough equity (3c)**: weak hands well over the price (12 points or more) no longer fold automatically.
- [x] **Legal bet sizes only (3a).** Suggestions run from the minimum raise to all-in, become "all-in" when they'd use half your stack, and turn into a call when you can't raise.
- [x] **Price calls correctly when short-stacked (3b).** Pot odds count only the chips you can win, and the panel says how much is out of reach.
- [x] **Built-in "Why?" (3c)** (`client/src/learning/explain.ts`) instead of a Google search: the ideas behind the advice with this hand's numbers, a plain-words meaning for each, and a link to the Position Guide. Also in the post-hand review.

### Action panel
- [x] **Name the action properly** (`client/src/learning/limping.ts`), on the buttons, seats, advice, hand history and review.
  - Preflop, calling just the big blind is a **limp**: the button should say "Limp 20", not "Call 20".
  - From the small blind it's usually called **completing** ("Complete 10").
  - The big blind with no raise keeps "Check".
  - Hand history and the post-hand review should use the same words ("limps", "completes").
- [x] **Bet sizing panel instead of the slider.** The action row is Fold / Call / Raise (or Check / Bet). Raise or Bet slides up a panel of sizes in its place (`client/src/betting/betSizing.ts`); tapping a size bets it, and Back returns to the three choices. Choosing Raise first means a stray tap never bets.
  - **Opening preflop:** 2.5×, 3× or 4× the big blind, plus 1 BB per limper.
  - **Facing a preflop raise:** 2.5×, 3× or 4× the raise.
  - **After the flop:** ⅓, ½, ⅔ or pot. Facing a bet, it's a fraction of the pot after you call, on top of the call (a pot-sized raise).
  - **All-in**, and **Custom**: a number field (Enter sends it) that keeps the amount between the minimum raise and all-in.
  - Sizes are rounded to the small blind. One below the legal minimum shows as "Min"; any that would use your whole stack are left to All-in.
  - Custom starts at 3× preflop or ⅔ pot after the flop, ready to adjust.
- [x] **Start at the Odds Assistant's size.** When the assistant is on and recommends a bet or raise, the panel shows its range and stars the sizes inside it. Custom starts in the middle of the range.

---

## Phase 4 — Better bots ✅

Split into four parts, one PR each:

- **4a. Preflop** ✅: range-based decisions by seat, realistic sizing, push-or-fold when short, and big calls priced with equity.
- **4b. After the flop** ✅: real hand strength, equity-priced calls, bluffs only with bets, one plan per hand.
- **4c. Bots read the HUD** ✅: adjust to each opponent's stats and bet sizes.
- **4d. Feel** ✅: difficulty levels and human-like timing.

### Preflop (4a) ✅
- [x] **Range-based preflop play.** Bots rank all 169 starting hands from best to worst (`shared/src/strategy/handRanking.ts`), using the Position Guide's charts so "top 16%" is the early-position chart. Each personality is a set of widths (`server/src/bot/profiles.ts`): how much of the chart it opens, what it limps, and what it 3-bets, calls, 4-bets and 5-bets with. Each width narrows as raises get bigger, for every caller already in, and for early-position openers.
- [x] **Position awareness**: open wider on the button and tighter under the gun; defend the big blind wider against a button steal.
- [x] **Realistic preflop sizing**: open to 3 BB from early seats and 2.5 BB late, plus 1 BB per limper; 3-bet to 3× (3.5× out of position); 4-bet to 2.3×. Raises go all-in only when almost nothing would be left behind (see *Stack depth* below).
- [x] **Cap re-raise wars.** Each level needs a stronger hand than the one before, even for a Maniac, and no re-raise war goes past a 4-bet.
- [x] **Short stacks push or fold** at ≤ 15 BB, shoving wider the shorter they are. Only passive styles still limp.
- [x] **Big preflop calls are priced with equity.** A call costing a quarter of the stack or more, or any spot with someone all-in, is priced with Monte Carlo equity (`shared/src/strategy/equity.ts`, with a fast 7-card scorer in `fastEval.ts`) against the range the raise represents. Bigger raises represent stronger ranges, and every player in the pot counts.
- [x] **Maniacs that raise.** A Maniac now raises most of what it plays (VPIP/PFR ≈ 61/47).
- [x] **TAG and LAG play their labels.** The harness (`botStyles.test.ts`) now passes for all five: 6-handed at 50 BB, roughly Nit 9/2, Calling Station 39/3, TAG 20/15, LAG 34/27, Maniac 61/47. `botPreflop.test.ts` checks calling ranges against bet sizes.

Calling ranges in the big blind, 50 BB deep, against a button raise (the table below was the "before"):

| Personality | Calls one all-in | Calls **two** all-ins | Calls a min-raise |
|---|---|---|---|
| Nit | 15% → 3% | 25% → 2% | 18% → 18% |
| TAG | 19% → 7% | 36% → 5% | 42% → 46% |
| LAG | 44% → 8% | 50% → 6% | 50% → 69% |
| Calling Station | 37% → 20% | 37% → 14% | 100% → 99% |
| Maniac | 100% → 20% | 100% → 14% | 100% → 98% |

### After the flop (4b) ✅
- [x] **Real hand strength.** Strength is Monte Carlo equity against each opponent's likely range, so a pair on the board isn't mistaken for top pair, draws count, and each extra opponent lowers it. Bots compare it with their fair share of the pot (50% heads-up, 33% three-way).
- [x] **Reading the betting** (`shared/src/strategy/reads.ts`). Each opponent starts with a preflop range from how they entered the pot, then every bet, raise and call narrows it on the board as it was then. Bigger bets keep only stronger hands, but draws and a quarter of the weaker hands stay in as possible bluffs. With 4c, each opponent's stats adjust these reads.
- [x] **Price every call.** Every call compares equity with the pot odds. With cards to come, equity counts for a little less (later bets can push a hand off). Loose callers tighten toward the true price as a call risks more of their stack.
- [x] **Only bluff with bets, never with calls.** Bluffs are bets on air or strong draws (semi-bluffs). Nobody calls a river bet with nothing.
- [x] **Commit to a plan for the whole hand.** Whether to bluff is decided once per hand, so a bot that bets the flop with air keeps betting the turn.
- [x] **Bluff less into several opponents**: only heads-up, sometimes against two, never into three or more (strong draws aside).
- [x] **Cap re-raise wars.** Each raise on a street needs a stronger hand than the last; no street goes past a re-raise.
- [x] **Stack depth**: a bet or raise goes all-in only when what's left behind would be at most 15% of the pot once called. (Until December 2026 the rule was "40% of the stack", which turned ordinary bets into overbet shoves.)
- [x] **Playing for stacks takes a real hand.** When a bot's usual bet would use 40% or more of the stacks behind, strong hands still make it, medium hands and most draws bet 40% of the pot instead, and 70% of bluffs give up. There is no cap on bet sizes. 6-handed, 50 BB deep, with random personalities, hands with a bot all-in fell from about 23–30% to 16–18%, and all-in raises bigger than the pot from about 12–15% of hands to 2%. TAG and LAG still win; Maniac and Calling Station still lose.

Over 6,000 hands at a 6-handed table of all five personalities, the TAG is the most consistent winner, the Calling Station and Maniac lose on average, and every style still reads as itself in the HUD (12 of 12 seeds; postflop AF roughly Nit 0.7, Calling Station 0.4, TAG 3, LAG 2.3, Maniac 10). Before this, the Maniac won about 40 BB/100 and the Calling Station about 30 because nobody priced their bets.

### Bots read the HUD (4c) ✅
Bots read every player, humans included, from the same session stats the HUD shows (VPIP, PFR, AF, WTSD). They never see personality settings. Each stat becomes a factor against a solid regular (`shared/src/strategy/opponentModel.ts`). Small samples count for little: 30 hands gives half weight, so early reads don't swing play and the read firms up as hands go by.

- [x] **Per-opponent ranges.** A raise from someone who raises a lot, or a call from someone who plays a lot, is read as a wider range. An aggressive player's bets are read with more bluffs in them, and a calling station's calls with more weak hands.
- [x] **Call Maniacs down lighter.** With middle pair facing a river bet, a TAG calls a Maniac and folds to a Nit.
- [x] **Value bet Calling Stations, and don't bluff them.** Bots bet thinner for value into players who call everything, and never bluff them with air. "Calls everything" combines looseness, passivity and showdown rate. Showdown rate alone misreads Nits and TAGs, who reach showdown often because they only continue with good hands.
- [x] **Steal from Nits.** Opening ranges widen when the players left to act are tight, and narrow a little when they defend a lot. Bots also bluff tight, passive players more, and trap aggressive ones more.

Head-to-head over 4,000 hands, with reads off and then on: TAG vs Maniac went from about −85 to about +8 BB/100 for the TAG, LAG vs Maniac from about −115 to about 0, and every style now beats a Calling Station by much more. At a full table the Maniac does well again, by running over the Nit and the Calling Station, which is the textbook result. All five styles still read as themselves (12 of 12 seeds).

### Feel (4d) ✅
- [x] **Difficulty levels** (`server/src/bot/skill.ts`), set per bot in the lobby next to personality. Personality is *what* a bot likes to play; difficulty is *how well* it plays it. Each level adds real skills rather than random blunders:

  | Skill | Beginner | Intermediate | Expert |
  |---|---|---|---|
  | Ranges by seat | — (the cutoff's chart everywhere) | ✓ | ✓ |
  | Reads bet sizes | — (every bet reads as two-thirds pot) | ✓ | ✓ |
  | Prices calls | — (chases any draw for up to a pot-sized bet) | ✓ | ✓ |
  | Push or fold when short | — | ✓ | ✓ |
  | Follows through on bluffs | — (decides afresh each street) | ✓ | ✓ |
  | Reads opponents' stats (4c) | — | — | ✓ |
  | Fuzz at range edges | ±30% | ±15% | ±10% |
  | Timing tells | yes | a little | none |

  New bots are Intermediate. Every personality still reads as itself in the HUD at every difficulty. In head-to-head play, Expert beats Beginner for every personality except in the noisy Maniac mirror. Against a full Expert table, an Expert Maniac seat wins and Beginner and Intermediate Maniacs lose. For a TAG seat, Expert is clearly best, while Beginner and Intermediate are close, since a TAG's tight preflop play hides most leaks.
- [x] **Varied bot timing** (`server/src/bot/timing.ts`). Every bot thinks longer when more is at stake: quick routine folds and free checks, long pauses over calls and raises that risk much of the stack. That alone reveals nothing. For Beginners, timing also follows hand strength, a learnable tell: instant checks and folds when weak, a long pause before betting a strong hand. Experts have no tell. The room's bot speed scales it all.

---

## Phase 5 — Table feel: animations & polish

The card flip, the hero seat, the phone layout and the winning-hand highlight are in. Next:

- [x] **Dealing animation.** Cards fly from the dealer to each seat one at a time, in dealing order, in under a second (`DEAL_MS`). Yours turn over once you have both. The first bot of a hand waits for the deal (`dealDelayMs`), so nobody folds cards still in the air.
- [x] **Chip movement.** Bets slide out from the seat, into the pot when the street ends, and the pot slides to the winner, side pots one after another. `client/src/animation/chipMoves.ts` turns new game events into moves; `useTableMotion.ts` draws them. Nothing replays after a refresh, and it's off when the device asks for reduced motion.
- [x] **Pace the all-in runout (5c).** Once nobody can bet, live hands turn face up, then the flop, turn and river come 1.5 seconds apart (`runoutDelayMs`), with one more pause before the result. The room paces it by asking the engine for each street (`continueRunout()`). Folded hands stay hidden until the hand ends.
- [x] **Win chances during an all-in.** Each live seat shows "Win 82%" in place of ALL IN, updated with every card (`shared/src/strategy/showdownOdds.ts`, worked out in the browser). Exact from the flop on; before it, 20,000 sampled boards, within about 0.7 points, seeded by the cards so everyone sees the same numbers. With side pots it's the chance of winning the main pot. Possible next step: list the outs when one card is to come.
- [x] **A real 3D flip.** Cards turn from back to front (`client/src/animation/flipCard.ts`), the flop's one after another. During an all-in, the win chances wait for the card to turn.
- [x] Respect **`prefers-reduced-motion`**: no dealing, flips, sliding chips or fades (`client/src/animation/motion.ts`, plus a rule at the end of `index.css`).
- [x] **Hero seat at the bottom (5a).** You sit at the bottom of the oval, next to the action buttons, with the other seats clockwise in dealing order. Seats are spaced evenly around the rim rather than by equal angles, and bets sit between each seat and the pot.
- [x] **Mobile layout (5a).** Phones, in either orientation, and small windows get a compact layout. Nothing floats over the table:
  - **Top bar:** Settings, the hand and blinds, and a ☰ menu holding History, Session, Player Stats, Position Guide and Hand Rankings.
  - **Table:** fills the middle. Held upright, it becomes a tall oval, and up to six players no seat sits beside the board.
  - **Dock:** large action buttons at the bottom (a column on the right in landscape), plus a one-line Odds Assistant that expands into the full panel.
  - **Cards come first:** they scale with the table and may cover the felt. Board cards and yours are about a sixth of the table's width; opponents' face-down cards shrink to markers, and their shown cards are three-quarters size. At showdown, folded hands that are revealed are dimmed less so you can read them. The result goes in the dock, clear of the revealed hands (5b).
  - **Checked:** at 360–393 px wide and 844×390 landscape, with 4, 6 and 9 players, at showdown and in every menu and modal.
- [x] **Highlight the winning hand (5b).** At a showdown the winning five cards (`WinnerInfo.cards`) glow and lift, on the board and in the winner's hand, kickers included. Board cards and winner's hole cards that didn't play fade back. Losing hands stay as they are, so you can compare them. Split and side pots light up every winner's five. A hand won by folds highlights nothing.
- [x] **Longer pause after a showdown (5b).** 7 seconds to read the revealed hands (`showdownDelayMs`), versus 4 seconds when everyone folds. Possible next step: a Next hand button when you're the only human.
- [x] **Results clear of the cards on phones (5b).** On a phone in either orientation, the winner line goes in the dock instead of under the board, where it covered the lower seats' revealed hands.
- [x] **Nothing overlaps on small phones.** Checked by measuring every seat's badge, name box, cards and bet against every other seat and the board, at 360–430 px wide, 844×390 landscape and desktop, with 2–9 players:
  - Your position badge sits left of your name box, and on a phone your bet sits right of it. Between you and the pot is where your big cards are, and the corner of your cards is where neighbours crowd in.
  - Seats on the left of the table put their badge on the outer corner, away from the board.
  - Upright with 7–9 players, the board narrows (your cards don't) so the side seats fit beside it.
  - Bets that would land on the board move just above or below it (the table measures where the board is). In landscape, bets sit halfway to the pot.
  - Where a neighbour still crowds in, your seat is drawn on top.
- [x] **Bets stay readable in mid-sized windows.** Where the board sits is measured (the pot below it pushes it up), bets also stay off their own player's seat, and the table keeps a minimum height (`--table-h`). Measured with everyone betting, 2–9 players, at 17 window sizes. Still crowded: short desktop windows around 720×620, where the cards don't shrink.
- [x] **The table fits the screen with the address bar showing.** The page used the phone's full height (`100vh`, measured with the bar hidden), so it was taller than the screen: it scrolled, the table sat lower with a gap above it, and the action bar was cut off. It now uses the visible height (`100dvh`).
- [x] Keep Settings between sessions (localStorage) and add a close button to the modal.
- [x] **Remember the lobby setup** (`client/src/lobbyMemory.ts`). Your name, the table setup (chips, max players, blinds, blind increases, speed) and the bot lineup (names, difficulty and personality setting, saved at Start) are kept in localStorage. Create and Join fill them in, and **+ Add Bot** brings back last game's bots in order ("+ Add Felix") before falling back to the name list. Bots never share a name with anyone at the table.
- [x] **Random personality, the default.** A Random bot is dealt a secret personality: the lobby shows only "Random" (the server doesn't send the real one), and the game-over screen reveals it ("was secretly a Maniac"). It's kept through rematches. Choose a personality to practise against a particular style.
- [x] **Four-color deck** (Settings → Cards). Spades black, hearts red, diamonds blue, clubs green, so no two suits share a color. It applies to every card: the table, hand history, drills and guides. Saved with the other settings, off by default.
- [x] **Keyboard shortcuts at the table.** F folds, C checks or calls, R opens the bet sizes, Esc goes back. They work only while their button is showing, not while typing or with a panel open, and none can put you all-in. A key pressed just as your turn starts, or twice in a row, is ignored.
- [x] **River luck** (`shared/src/strategy/luck.ts`), from the exact odds before the last card at each showdown. Player Stats shows everyone's river rescues and bad beats; the session summary adds your biggest rescue and a luck score in big blinds. Hands that end before a showdown can't count, and neither does luck on the flop or turn.

---

## Phase 6 — Architecture & tooling

- [x] **Event stream next to snapshots.** Every `GameState` also carries the hand's events so far (`shared/src/gameEvents.ts`): blinds, each action with the chips moved, uncalled bets returned, bets collected, streets, reveals and pots awarded. They're numbered in one run for the life of the room, so a client acts only on numbers it hasn't seen; after a refresh or reconnect it takes the latest as seen. They never contain hole cards. The dealing and chip animations use them; hand replays could be next.
- [ ] **Seedable RNG** in `GameEngine`. The deck is already injectable (`createDeck`) and tests can stack it. Real games shuffle with `crypto` randomness (`server/src/random.ts`). A seed would add "replay this hand" and drills.
- [ ] **One engine per game, not per hand.** `GameRoom` still rebuilds `GameEngine` every hand, copying stacks and the button across via `getChipCounts()` / `getDealerId()`. Letting the engine own stacks, the button, and the hand count would remove that hand-off.
- [x] **The room owns its timers.** Bot turns, auto-play for disconnected players, and the next-hand pause all live in `GameRoom`, which reports changes through `onStateChange` and can `destroy()` itself.
- [ ] **Shared poker-logic module.** The Odds Assistant's logic is now a pure module (`client/src/learning/advisor.ts`, `analyzeSpot()`), out of the React component. The bots' simulation, hand ranking and range reading are now in `shared/src/strategy/`, used by both. Next: merge the duplicate `RANK_VALUE` tables and preflop strength tiers.
- [x] **Validation** for every client → server message (hand-written parsers in `server/src/validation.ts`; consider zod in `shared/` if the protocol grows).
- [x] **ESLint** with `eslint-plugin-react-hooks` (`eslint.config.mjs`), plus **CI** (`.github/workflows/checks.yml`): lint, types, tests, the build, and a check that the server starts, on every PR and on main.
- [x] **Security review** of the server. A malformed message can no longer stop it (`server/src/connection.ts`), a connection that floods it is closed, messages are limited to 10 kB and rooms to 200 at once, and decks, room codes and secret personalities use `crypto` randomness.
- [ ] Small duplicates: `fmtChips` in four files, `SUIT_SYMBOL` in two.

---

## Last — Sound

Left until everything above is done, Phase 6 included.

- [ ] **Sound effects** (chips, card snap, check knock), with a mute toggle in Settings. Generate them in the browser (Web Audio), so no audio files are needed, but keep it easy to swap in recordings.

---

## Ideas parking lot

Bigger or less certain ideas. Promote them when they feel right.

- **Cash-game mode**: rebuys, sit out / sit in, no blind increases.
- **Turn timer**: a countdown ring around the active seat, with auto-fold. Dropped for now, since learners should be able to take their time (see Phase 1). If it comes back, make it a lobby option that is off by default.
- **Spectator mode**, plus a "watch bots play" demo for the home screen.
- **Table chat and emotes.**
- **Persistent accounts and stats** across sessions (requires a database; today everything is in memory).
- **Hand replayer**: step through any past hand street by street (needs the event stream and seedable deck).
- **Other variants**: Omaha (PLO) and short-deck. The engine, evaluator, and advisor would need to be generalized.
- **Tournament features**: a blind level countdown, an "N hands until blinds go up" indicator, and antes at higher levels.
- **Deployment guide**: a one-click deploy (Fly.io / Render) with a health check, since rooms live in memory.
