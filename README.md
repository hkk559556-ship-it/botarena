[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/hkk559556-ship-it/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/hkk559556-ship-it/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

# BotArena — replayable sealed-bid duels

A complete, offline browser app where autonomous bot strategies bid on delivery
orders in deterministic, replayable duels. Watch a duel order by order, replay a
loss move by move, rank every built-in bot in a round-robin league, and compare
two versions of your own bot on identical tasks.

## Open the app

No build step, no network requests, no dependencies. Serve the `game/` folder
with any static server (ES modules do not load from `file://` in Chrome):

```sh
node serve.ts          # then open http://localhost:8080
# or: python3 -m http.server -d game 8080
```

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity units**
  and pays at most **8–28 points** (the price ceiling).
- Each bot starts each leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity, and submit one hidden **integer bid**, or pass.
- A bid is valid only **above cost** (3 points per capacity unit), **at or
  below the ceiling**, with **enough capacity left**.
- The **lowest valid bid wins**; on equal bids **seat 1** has priority (shown
  on screen). The winner spends the capacity and earns **bid − cost**.
- An order with no valid bid goes to nobody.
- The same 30 orders are played **twice with the seats swapped**. The higher
  two-leg total wins the duel; equal totals are a draw.

The same seed and the same two bots always produce exactly the same duel log.
The seed and a short hash of the log are shown in the Arena and Replay screens.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders (two legs) with both bids, the
   winner, capacity left and running score visible.
2. **Replay** — open any finished duel from its seed and step through every
   order; each order explains why it was won or lost (undercut, seat-1 tie
   priority, invalid bid, pass, or no valid bid possible).
3. **Leaderboard** — round-robin of all built-in bots, each pair in both seat
   orders over a chosen seed set, with wins, draws, losses, league points
   (3 per win, 1 per draw) and average score.
4. **Version comparison** — run version X and version Y of one bot against the
   same three opponents on the same seeds; see the score difference and the
   list of orders where the result changed.
5. **Developer** — the bot interface, plus JSON export and import of a full
   duel log (import replays seed + bots and verifies the log hash).

## Built-in bots

| Bot | Style |
| --- | --- |
| Sprint | Minimum bids, maximum volume |
| Marge | Holds out for a fixed margin share of the headroom |
| Taktik | Adapts margin to capacity pressure, orders left and score gap |
| Sniper | Passes unless profit per capacity unit clears a threshold |
| Balancer | Paces capacity so it lasts to order 30 |
| Zufall-fix | Seeded pseudo-random margins; identical on every replay |

Each bot ships two parameter versions (v1/v2) for the comparison screen.

## Bot interface

A bot is a JavaScript object `{ id, name, bid(view) }`. `bid` returns an
integer bid in points, or `null` to pass. The view is everything a bot may see:

```js
view.order            // { index, size, ceiling, cost }
view.seat             // 1 or 2 (seat 1 wins equal bids)
view.leg              // 1 or 2 (leg 2 swaps the seats)
view.myCapacity       // my capacity left this leg (starts at 24)
view.opponentCapacity // the other bot's capacity left
view.myScore          // my profit so far this leg
view.opponentScore    // the other bot's profit so far this leg
view.ordersLeft       // orders remaining in this leg, including this one
view.history          // past entries of this leg (orders, bids, winners)
view.rng()            // seeded random stream, stable for this duel and seat
```

### Add a bot

Add an entry to `BOT_REGISTRY` in `game/src/bots.js`: an id, name, colour,
glyph, tagline, description, a `make(params)` factory returning `{ bid(view) }`,
and two parameter versions. It then appears in every screen automatically.
Keep it deterministic: use `view.rng()`, never `Math.random()` or the clock.

## Repository layout

```
game/index.html        the app shell and styles (open this via a server)
game/src/engine.js     duel rules, replay log + hash, leaderboard, comparison
game/src/bots.js       bot interface and the six built-in bots
game/src/app.js        the five screens, duel-log export/import
main.ts                Node 22 entry: writes game/, screenshots/, dossier.json to /output
vendor/makefun-game.ts make.fun dossier library from the starter kit (MIT)
serve.ts               tiny static server for local play
screenshots/           1-arena (cover), 2-replay, 3-leaderboard, 4-versions
shots.json             screenshot scenes (?shot=…&seed=42) the captures came from
tests/engine.test.mjs  rules / determinism / hash / tie / capacity tests
```

## Verify

```sh
node --test tests/engine.test.mjs        # 12 tests
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/dossier.json
```

`main.ts` uses only the Node standard library and writes byte-identical output
on repeated runs.

## License

MIT — see `LICENSE`. `vendor/makefun-game.ts` is the make.fun starter-kit
library, also MIT. No other libraries are used; the app makes no network
requests and contains no money, wallet, payment or sign-in functionality.
