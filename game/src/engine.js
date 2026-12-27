// BotArena duel engine: the sealed-bid delivery rules, exactly as briefed.
// A duel is 30 delivery orders (size 1-5 capacity, price ceiling 8-28 points) played
// twice with the seats swapped. Each bot starts each leg with 24 capacity. A bid is a
// hidden integer, valid only above cost (3 points per capacity unit), at or below the
// ceiling, with enough capacity left. Lowest valid bid wins (seat 1 wins ties), spends
// the capacity and earns bid minus cost. Higher two-leg total wins; equal is a draw.
// Everything is a pure function of (seed, botA, botB): no clock, no ambient randomness.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_SIZE = 1;
export const MAX_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;

/** Deterministic seeded PRNG (mulberry32): same seed, same stream, everywhere. */
export function seededRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mix a duel seed with a label so each bot and leg gets its own stable stream. */
export function deriveSeed(seed, label) {
  let h = 2166136261 ^ (seed >>> 0);
  for (let i = 0; i < label.length; i += 1) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** The 30 orders of a duel: a pure function of the seed. */
export function ordersForSeed(seed) {
  const rng = seededRng(deriveSeed(seed, 'orders'));
  const orders = [];
  for (let index = 0; index < ORDERS_PER_DUEL; index += 1) {
    const size = MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1));
    const ceiling = MIN_CEILING + Math.floor(rng() * (MAX_CEILING - MIN_CEILING + 1));
    orders.push({ index, size, ceiling, cost: COST_PER_UNIT * size });
  }
  return orders;
}

/**
 * Why a bid is invalid, or null when it counts. A pass is null bid, not an error:
 * it simply cannot win. Invalid bids are recorded in the log and treated as passes.
 */
export function bidProblem(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return null;
  if (!Number.isInteger(bid)) return 'not an integer bid';
  if (capacityLeft < order.size) return 'not enough capacity left';
  if (bid <= order.cost) return 'at or below cost';
  if (bid > order.ceiling) return 'above the price ceiling';
  return null;
}

/**
 * One leg: seatBots[0] sits in seat 1 (wins ties), seatBots[1] in seat 2.
 * Each bot is { id, name, bid(view) } and sees only its visible state.
 */
export function playLeg(orders, seatBots, seed, legNumber) {
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const history = [];
  const rngs = seatBots.map((bot, seat) =>
    seededRng(deriveSeed(seed, `leg${legNumber}:${bot.id}:seat${seat + 1}`)));
  for (const order of orders) {
    const bids = seatBots.map((bot, seat) => {
      const view = {
        order: { index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost },
        seat: seat + 1,
        leg: legNumber,
        myCapacity: capacity[seat],
        opponentCapacity: capacity[1 - seat],
        myScore: score[seat],
        opponentScore: score[1 - seat],
        ordersLeft: ORDERS_PER_DUEL - order.index,
        history: history.map((h) => ({ ...h })),
        rng: rngs[seat],
      };
      const raw = bot.bid(view);
      return raw === undefined ? null : raw;
    });
    const problems = bids.map((bid, seat) => bidProblem(bid, order, capacity[seat]));
    const valid = bids.map((bid, seat) => bid !== null && problems[seat] === null);
    let winnerSeat = null;
    if (valid[0] && valid[1]) winnerSeat = bids[0] <= bids[1] ? 0 : 1; // seat 1 wins ties
    else if (valid[0]) winnerSeat = 0;
    else if (valid[1]) winnerSeat = 1;
    let profit = 0;
    if (winnerSeat !== null) {
      profit = bids[winnerSeat] - order.cost;
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }
    history.push({
      leg: legNumber,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids,
      problems,
      winnerSeat: winnerSeat === null ? null : winnerSeat + 1,
      winnerId: winnerSeat === null ? null : seatBots[winnerSeat].id,
      profit,
      capacityAfter: [...capacity],
      scoreAfter: [...score],
      reason: explainOrder(order, bids, valid, problems, winnerSeat, seatBots),
    });
  }
  return { leg: legNumber, seats: seatBots.map((b) => b.id), entries: history, score, capacityLeft: capacity };
}

/** Plain-words reason an order was won, lost or went to nobody (shown in replay). */
export function explainOrder(order, bids, valid, problems, winnerSeat, seatBots) {
  const name = (seat) => seatBots[seat].name;
  if (winnerSeat === null) {
    if (order.ceiling <= order.cost) return `No valid bid possible: ceiling ${order.ceiling} is not above cost ${order.cost}. Order goes to nobody.`;
    const why = [0, 1].map((s) => (bids[s] === null ? `${name(s)} passed` : `${name(s)} bid ${bids[s]} (${problems[s]})`)).join('; ');
    return `No valid bid: ${why}. Order goes to nobody.`;
  }
  const loser = 1 - winnerSeat;
  const winBid = bids[winnerSeat];
  if (!valid[loser]) {
    const why = bids[loser] === null ? `${name(loser)} passed` : `${name(loser)}'s bid ${bids[loser]} was invalid (${problems[loser]})`;
    return `${name(winnerSeat)} wins at ${winBid}, the only valid bid; ${why}. Profit ${winBid - order.cost}.`;
  }
  if (bids[0] === bids[1]) {
    return `Equal bids at ${winBid}: seat 1 priority gives it to ${name(winnerSeat)}. Profit ${winBid - order.cost}.`;
  }
  return `${name(winnerSeat)}'s ${winBid} undercuts ${name(loser)}'s ${bids[loser]}. Profit ${winBid - order.cost}.`;
}

/** Short stable hash of a duel log (cyrb53 over canonical JSON), shown on screen. */
export function duelLogHash(log) {
  const text = JSON.stringify([log.seed, log.bots, log.orders,
    log.legs.map((leg) => leg.entries.map((e) => [e.bids, e.winnerSeat, e.profit]))]);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * A full duel: the same 30 orders twice, seats swapped in leg 2, so seat priority
 * and capacity pressure hit both bots. Returns the complete exportable log.
 */
export function playDuel(botA, botB, seed) {
  const orders = ordersForSeed(seed);
  const leg1 = playLeg(orders, [botA, botB], seed, 1);
  const leg2 = playLeg(orders, [botB, botA], seed, 2);
  const totals = {
    [botA.id]: leg1.score[0] + leg2.score[1],
    [botB.id]: leg1.score[1] + leg2.score[0],
  };
  const winnerId = totals[botA.id] === totals[botB.id] ? null
    : totals[botA.id] > totals[botB.id] ? botA.id : botB.id;
  const log = {
    format: 'botarena/duel-log/v1',
    seed,
    bots: [botA.id, botB.id],
    orders,
    legs: [leg1, leg2],
    totals,
    winnerId,
    draw: winnerId === null,
  };
  log.hash = duelLogHash(log);
  return log;
}

/** Round-robin leaderboard: every pair, both seat orders, over the given seeds. */
export function runLeaderboard(bots, seeds) {
  const table = new Map(bots.map((b) => [b.id, {
    id: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreTotal: 0,
  }]));
  for (let i = 0; i < bots.length; i += 1) {
    for (let j = i + 1; j < bots.length; j += 1) {
      for (const seed of seeds) {
        for (const [a, b] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
          const log = playDuel(a, b, seed);
          for (const bot of [a, b]) {
            const row = table.get(bot.id);
            row.played += 1;
            row.scoreTotal += log.totals[bot.id];
            if (log.draw) { row.draws += 1; row.points += 1; }
            else if (log.winnerId === bot.id) { row.wins += 1; row.points += 3; }
            else row.losses += 1;
          }
        }
      }
    }
  }
  return [...table.values()]
    .map((row) => ({ ...row, averageScore: row.played ? row.scoreTotal / row.played : 0 }))
    .sort((x, y) => y.points - x.points || y.averageScore - x.averageScore || x.name.localeCompare(y.name));
}

/**
 * Version comparison: subjectX and subjectY (two versions of one bot) each face the
 * same opponents on the same seeds. Reports totals and every order whose outcome
 * changed between the versions.
 */
export function compareVersions(subjectX, subjectY, opponents, seeds) {
  const run = (subject) => opponents.flatMap((opponent) => seeds.map((seed) => ({
    opponent, seed, log: playDuel(subject, opponent, seed),
  })));
  const runsX = run(subjectX);
  const runsY = run(subjectY);
  const summarise = (runs, subject) => ({
    wins: runs.filter((r) => r.log.winnerId === subject.id).length,
    draws: runs.filter((r) => r.log.draw).length,
    losses: runs.filter((r) => !r.log.draw && r.log.winnerId !== subject.id).length,
    score: runs.reduce((sum, r) => sum + r.log.totals[subject.id], 0),
    opponentScore: runs.reduce((sum, r) => sum + r.log.totals[r.opponent.id], 0),
  });
  const changedOrders = [];
  runsX.forEach((rx, k) => {
    const ry = runsY[k];
    rx.log.legs.forEach((legX, legIndex) => {
      legX.entries.forEach((entryX, entryIndex) => {
        const entryY = ry.log.legs[legIndex].entries[entryIndex];
        const subjectWonX = entryX.winnerId === subjectX.id;
        const subjectWonY = entryY.winnerId === subjectY.id;
        const profitX = subjectWonX ? entryX.profit : 0;
        const profitY = subjectWonY ? entryY.profit : 0;
        if (subjectWonX !== subjectWonY || profitX !== profitY) {
          changedOrders.push({
            opponent: rx.opponent.name, seed: rx.seed, leg: legIndex + 1, index: entryIndex,
            size: entryX.size, ceiling: entryX.ceiling,
            x: subjectWonX ? `won +${profitX}` : 'did not win',
            y: subjectWonY ? `won +${profitY}` : 'did not win',
          });
        }
      });
    });
  });
  return {
    x: summarise(runsX, subjectX),
    y: summarise(runsY, subjectY),
    duels: runsX.length,
    changedOrders,
  };
}
