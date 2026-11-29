# Blackjack Trainer

A mobile-first card counting trainer for `blackjack.axeldurham.com`: basic strategy, Hi-Lo index plays, true count conversion, bet ramp, and counting a full table. It follows the sibling `poker` site's setup: plain HTML/CSS/JavaScript modules, no build step, GitHub Pages.

## Modes

- **Basic**: random hands against a dealer upcard. Tap Hit / Stand / Double / Split / Surrender. A miss shows the chart row with the cell outlined. Hands you miss come back more often. Filter by hard / soft / pairs / surrender.
- **Index**: every hand is a deviation spot. The count is shown as a true count, as a running count plus decks left, or as a running count plus a discard tray you read yourself. Includes insurance. When you read the tray, any answer that is right within ±½ deck is accepted.
- **Count**: *Full table* deals a real shoe to 1–7 players who play basic strategy, then asks for the running count (and optionally the true count) every round, at random, or at the end of the shoe. *Deck countdown* flashes a deck with 1–3 cards secretly removed, at 1–6 cards per second.
- **TC & Bet**: convert a running count and a discard tray into a true count, then size the bet from your ramp.
- **EV**: Las Vegas 3:2 expected value & bankroll calculator (6D and 2D, single hand, tuned for low-stakes $5–$25 tables), plus a **Results Log** (`#ev/log`) to track real casino sessions against expected EV & ±1/±2 SD variance bands, with JSON/CSV export & import and optional private GitHub Gist sync. One-tap Vegas presets (Treasure Island $15, Ellis Island $10, South Point/Locals 2D $10, El Cortez/Downtown 2D $15, Downtown 6D $10, Strip Floor 6D $25), rule toggles (H17/S17, DAS, LS, RSA, penetration, BJA deviations vs. basic), live EV/hr, SD/hr, SCORE, N0, CE/hr, Risk of Ruin, Kelly-optimal ramp solver, inline variance cone + Vegas trip RoR check, Wong-out comparison (`Play all` vs `−4`..`−1`), per-TC breakdown, and one-tap sync to the trainer ramp.
- **Chip betting** (optional, Settings or Casino setup): bet with $1/$5/$25/$100/$500 chips instead of unit buttons, graded in dollars. The Casino pre-stacks your last bet, so rebetting is one tap on *Deal $X*; ×2 doubles the stack.
- **Casino**: a full session at a table. Scoring can be *Basic strategy* or *Basic + deviations* (insurance is always "no" under basic). Every decision also feeds Charts → My mistakes. Bet by the count (or turn betting off to practice only playing decisions), play your hand with deviations, answer surprise count checks. Every decision is graded, and the session summary lists your mistakes and a bankroll curve.
- **Fill**: blank chart templates (hard, soft, pairs, surrender, and an index chart whose deviation cells are blank). Pick a play from the palette, then tap cells or swipe along a row. Check grades every cell. Misses feed the Basic and Index drills.
- **Charts**: basic strategy for the current rules, index overlays, a heatmap of your misses, the index list, your ramp, and stats.

⚙︎ Settings: decks (2 / 4 / 6 / 8), H17 or S17, DAS, late surrender, penetration, expanded index plays, bet ramp and unit, wong-out, auto-advance.

Progress and settings live in `localStorage` on the device. Nothing is sent anywhere. The app installs to the iPhone home screen (Share → Add to Home Screen) and works offline through `sw.js`.

## Where the numbers come from

| Game | Basic strategy | Index plays |
| --- | --- | --- |
| 4–8 decks | Blackjack Apprenticeship chart (H17), BJA S17 differences | BJA's published H17 / S17 deviation charts (Illustrious 18, Fab 4, plus A,8 / A,6 / 8 v 6 / T,T v 4 / 16 v 8 surrender) |
| Double deck | Wizard of Odds 2-deck charts | Computed (BJA doesn't publish a DD chart) |
| Expanded (optional) | — | Computed plays for every other cell that flips between TC −3 and +6 |

Computed indices come from `scripts/ev.js`, an EV model of a finite shoe. It skews the shoe by true count, removes the player's cards and the dealer's upcard, and compares stand / hit / double / split / surrender. It reproduces BJA's published 6-deck indices within ±1 and agrees with 309 of 310 basic strategy cells (see `VALIDATION.md`). Near-zero indices are written BJA-style as running-count plays (0+ / 0−). The true count is always floored (BJA convention).

## Run and verify

Needs Node 18+ and Python 3. Nothing to install.

```sh
npm test          # engine tests
npm run check     # EV cross-check report
npm start         # http://127.0.0.1:4174 (no-cache dev server)
```

`node scripts/ev-check.js --write` regenerates `engine/computed.js`. `node scripts/sim-ev.js --write` regenerates `engine/evdata.js` (104 Las Vegas 3:2 rule/penetration profiles × 150M+ simulated rounds each). If you add or rename a module, also add it to the `ASSETS` list in `sw.js`, and bump `VERSION` there when you ship changes.

## Files

- `engine/`: pure logic. `cards` (shoe, Hi-Lo tags), `hand`, `tables` (charts), `deviations` (BJA data), `computed` (generated), `active` (which set is in force), `strategy` (`decide()`), `count`, `betting`, `evdata` (generated Monte Carlo tables), `evcalc` (EV/RoR/SCORE/N0/Kelly solver), `scenarios` (drill generators), `table` (round engine for multi-seat play).
- `views/`: one module per tab (`basic`, `index`, `count`, `bet`, `ev`, `sim`, `fill`, `charts`), plus `chartview`, `tableview` and `common`.
- `app.js` (router and settings), `ui.js` (DOM helpers, keypad, tray), `store.js` (localStorage).
- `scripts/`: `ev.js` / `ev-check.js` (EV model and cross-check), `sim-engine.js` / `sim-ev.js` (multi-threaded Las Vegas 3:2 Monte Carlo generator), `serve.py` (dev server).

## Publishing

Same as `poker`: GitHub Pages from `main` `/(root)`, custom domain `blackjack.axeldurham.com` (`CNAME` file), and a DNS record `CNAME blackjack → axel-durham.github.io`. `.nojekyll` enables direct static serving, and hash routing needs no server rewrites.
