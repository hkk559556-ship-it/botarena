// The bot interface and the six built-in reference bots.
//
// A bot is a plain object { id, name, bid(view) } where bid returns an integer
// bid in points, or null to pass. The view is everything a bot may see:
//   view.order            { index, size, ceiling, cost }  the order on the table
//   view.seat             1 or 2 (seat 1 wins equal bids)
//   view.leg              1 or 2 (leg 2 swaps the seats)
//   view.myCapacity       my capacity units left this leg (starts at 24)
//   view.opponentCapacity the other bot's capacity left
//   view.myScore          my profit so far this leg
//   view.opponentScore    the other bot's profit so far this leg
//   view.ordersLeft       orders remaining in this leg, including this one
//   view.history          past entries of this leg (orders, bids, winners)
//   view.rng()            a seeded random stream, stable for this duel and seat
// A bid counts only above cost, at or below the ceiling, with capacity to spare.
// To add a bot: write a factory like the ones below and add it to BOT_REGISTRY.

/** Clamp a desired bid into the valid range, or pass when no valid bid exists. */
export function clampBid(view, desired) {
  const { size, ceiling, cost } = view.order;
  if (view.myCapacity < size || ceiling <= cost) return null;
  const bid = Math.min(ceiling, Math.max(cost + 1, Math.round(desired)));
  return bid > cost ? bid : null;
}

/** Bid cost plus a fraction of the headroom between cost and ceiling. */
function marginBid(view, fraction) {
  const { ceiling, cost } = view.order;
  return clampBid(view, cost + Math.max(1, Math.ceil(fraction * (ceiling - cost))));
}

// Sprint: bids the minimum to win volume, burns capacity early and often.
function makeSprint(params) {
  return {
    bid(view) {
      const { size, ceiling, cost } = view.order;
      if (view.myCapacity < size || ceiling <= cost) return null;
      return clampBid(view, cost + params.markup);
    },
  };
}

// Marge: holds out for a healthy margin on every order it takes.
function makeMarge(params) {
  return {
    bid(view) {
      return marginBid(view, params.margin);
    },
  };
}

// Taktik: adapts margin to capacity pressure, orders left and the score gap.
function makeTaktik(params) {
  return {
    bid(view) {
      const { size } = view.order;
      const capacityRatio = view.myCapacity / Math.max(1, view.ordersLeft * 3);
      const behind = view.opponentScore - view.myScore;
      let margin = params.baseMargin;
      if (capacityRatio > 0.55) margin -= 0.18; // plenty of capacity: compete harder
      if (capacityRatio < 0.3) margin += 0.15; // scarce: make each unit pay
      if (behind > 6) margin -= 0.12; // chasing the game: shade bids down
      if (behind < -6) margin += 0.08; // ahead: protect the lead with margin
      if (size >= 4 && view.myCapacity < 10) margin += 0.1; // big orders late are dear
      return marginBid(view, Math.min(0.85, Math.max(0.08, margin)));
    },
  };
}

// Sniper: passes on thin orders, strikes only when the ceiling leaves real profit.
function makeSniper(params) {
  return {
    bid(view) {
      const { size, ceiling, cost } = view.order;
      const profitPerUnit = (ceiling - cost) / size;
      if (profitPerUnit < params.minProfitPerUnit) return null;
      return marginBid(view, params.margin);
    },
  };
}

// Balancer: paces capacity so it lasts the whole leg, bidding keener when ahead
// of schedule and dearer when behind it.
function makeBalancer(params) {
  return {
    bid(view) {
      const ordersDone = 30 - view.ordersLeft;
      const scheduled = 24 * (1 - ordersDone / 30);
      const surplus = view.myCapacity - scheduled;
      const margin = params.baseMargin - surplus * params.pacing;
      return marginBid(view, Math.min(0.8, Math.max(0.1, margin)));
    },
  };
}

// Zufall-fix: seeded pseudo-random margins; same seed, same bids, every replay.
function makeZufall(params) {
  return {
    bid(view) {
      if (view.rng() < params.passRate) return null;
      return marginBid(view, 0.1 + view.rng() * params.spread);
    },
  };
}

/**
 * Every built-in bot, with two parameter versions each for the version
 * comparison screen. `make(params)` returns the { bid(view) } half of a bot.
 */
export const BOT_REGISTRY = [
  {
    id: 'sprint', name: 'Sprint', color: '#ffb454', glyph: 'S',
    tagline: 'Minimum bids, maximum volume',
    description: 'Bids just above cost to win as many orders as capacity allows.',
    make: makeSprint,
    versions: [
      { id: 'v1', label: 'v1 · markup +1', params: { markup: 1 } },
      { id: 'v2', label: 'v2 · markup +2', params: { markup: 2 } },
    ],
  },
  {
    id: 'marge', name: 'Marge', color: '#7ee0a3', glyph: 'M',
    tagline: 'Margin first, volume second',
    description: 'Asks for a fixed share of the headroom between cost and ceiling.',
    make: makeMarge,
    versions: [
      { id: 'v1', label: 'v1 · 45% margin', params: { margin: 0.45 } },
      { id: 'v2', label: 'v2 · 60% margin', params: { margin: 0.6 } },
    ],
  },
  {
    id: 'taktik', name: 'Taktik', color: '#6ec3ff', glyph: 'T',
    tagline: 'Reads capacity, clock and score',
    description: 'Shades bids by capacity pressure, orders left and the score gap.',
    make: makeTaktik,
    versions: [
      { id: 'v1', label: 'v1 · base margin 40%', params: { baseMargin: 0.4 } },
      { id: 'v2', label: 'v2 · base margin 30%', params: { baseMargin: 0.3 } },
    ],
  },
  {
    id: 'sniper', name: 'Sniper', color: '#ff7a93', glyph: 'N',
    tagline: 'Waits for fat ceilings',
    description: 'Passes unless profit per capacity unit clears its threshold.',
    make: makeSniper,
    versions: [
      { id: 'v1', label: 'v1 · needs 2.0/unit', params: { minProfitPerUnit: 2.0, margin: 0.35 } },
      { id: 'v2', label: 'v2 · needs 1.4/unit', params: { minProfitPerUnit: 1.4, margin: 0.3 } },
    ],
  },
  {
    id: 'balancer', name: 'Balancer', color: '#c792ff', glyph: 'B',
    tagline: 'Capacity paced to order 30',
    description: 'Bids keener when ahead of its capacity schedule, dearer behind it.',
    make: makeBalancer,
    versions: [
      { id: 'v1', label: 'v1 · gentle pacing', params: { baseMargin: 0.42, pacing: 0.012 } },
      { id: 'v2', label: 'v2 · firm pacing', params: { baseMargin: 0.38, pacing: 0.03 } },
    ],
  },
  {
    id: 'zufall', name: 'Zufall-fix', color: '#ffd166', glyph: 'Z',
    tagline: 'Seeded chaos, replayable',
    description: 'Pseudo-random margins from the duel seed; identical on replay.',
    make: makeZufall,
    versions: [
      { id: 'v1', label: 'v1 · wild', params: { passRate: 0.15, spread: 0.75 } },
      { id: 'v2', label: 'v2 · tamer', params: { passRate: 0.05, spread: 0.5 } },
    ],
  },
];

/** Instantiate a registry bot (default: its latest version) for the engine. */
export function createBot(botId, versionId) {
  const entry = BOT_REGISTRY.find((b) => b.id === botId) ?? BOT_REGISTRY[0];
  const version = entry.versions.find((v) => v.id === versionId) ?? entry.versions[entry.versions.length - 1];
  return {
    id: versionId ? `${entry.id}@${version.id}` : entry.id,
    baseId: entry.id,
    name: versionId ? `${entry.name} ${version.id}` : entry.name,
    color: entry.color,
    glyph: entry.glyph,
    tagline: entry.tagline,
    description: entry.description,
    versionLabel: version.label,
    ...entry.make(version.params),
  };
}

/** All built-in bots at their default version, in registry order. */
export function builtInBots() {
  return BOT_REGISTRY.map((entry) => createBot(entry.id));
}
