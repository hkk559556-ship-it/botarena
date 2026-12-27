// Rules, determinism, replay-hash, tie/seat-swap and capacity tests.
// Run: node --test tests/engine.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ordersForSeed, playDuel, playLeg, bidProblem, duelLogHash,
  runLeaderboard, compareVersions, ORDERS_PER_DUEL, START_CAPACITY,
} from '../game/src/engine.js';
import { builtInBots, createBot, BOT_REGISTRY } from '../game/src/bots.js';

const fixedBot = (id, bid) => ({ id, name: id, bid: () => bid });

test('orders: 30 per duel, size 1-5, ceiling 8-28, cost 3 per unit', () => {
  for (const seed of [1, 42, 999, 20261227]) {
    const orders = ordersForSeed(seed);
    assert.equal(orders.length, ORDERS_PER_DUEL);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
      assert.equal(o.cost, 3 * o.size);
    }
  }
});

test('bid validity: above cost, at or below ceiling, capacity, integer', () => {
  const order = { size: 2, ceiling: 20, cost: 6 };
  assert.equal(bidProblem(null, order, 24), null); // pass
  assert.equal(bidProblem(7, order, 24), null);
  assert.equal(bidProblem(20, order, 24), null);
  assert.match(bidProblem(6, order, 24), /cost/);
  assert.match(bidProblem(21, order, 24), /ceiling/);
  assert.match(bidProblem(10, order, 1), /capacity/);
  assert.match(bidProblem(10.5, order, 24), /integer/);
});

test('lowest valid bid wins and earns bid minus cost; capacity is spent', () => {
  const orders = [{ index: 0, size: 2, ceiling: 20, cost: 6 }];
  const leg = playLeg(orders, [fixedBot('a', 15), fixedBot('b', 11)], 1, 1);
  const e = leg.entries[0];
  assert.equal(e.winnerId, 'b');
  assert.equal(e.profit, 5);
  assert.deepEqual(e.capacityAfter, [24, 22]);
  assert.deepEqual(e.scoreAfter, [0, 5]);
});

test('equal bids: seat 1 priority, shown in the reason', () => {
  const orders = [{ index: 0, size: 1, ceiling: 20, cost: 3 }];
  const leg = playLeg(orders, [fixedBot('a', 10), fixedBot('b', 10)], 1, 1);
  assert.equal(leg.entries[0].winnerId, 'a');
  assert.equal(leg.entries[0].winnerSeat, 1);
  assert.match(leg.entries[0].reason, /seat 1 priority/);
});

test('no valid bid goes to nobody, including ceiling at or below cost', () => {
  const orders = [
    { index: 0, size: 5, ceiling: 8, cost: 15 },
    { index: 1, size: 1, ceiling: 20, cost: 3 },
  ];
  const leg = playLeg(orders, [fixedBot('a', null), fixedBot('b', 2)], 1, 1);
  assert.equal(leg.entries[0].winnerId, null);
  assert.match(leg.entries[0].reason, /No valid bid possible/);
  assert.equal(leg.entries[1].winnerId, null); // bid 2 is at/below cost 3
  assert.deepEqual(leg.score, [0, 0]);
});

test('capacity constraint: a bot that cannot cover the size cannot win', () => {
  const orders = Array.from({ length: 30 }, (_, i) => ({ index: i, size: 5, ceiling: 28, cost: 15 }));
  const leg = playLeg(orders, [fixedBot('a', 16), fixedBot('b', null)], 1, 1);
  const wins = leg.entries.filter((e) => e.winnerId === 'a').length;
  assert.equal(wins, 4); // 4 x 5 = 20 of 24 capacity; 4 left cannot cover size 5
  assert.equal(leg.capacityLeft[0], 4);
  assert.match(leg.entries[4].reason, /not enough capacity/);
});

test('duel: same 30 orders twice, seats swapped, capacity reset per leg', () => {
  const [a, b] = builtInBots();
  const log = playDuel(a, b, 42);
  assert.deepEqual(log.legs[0].seats, [a.id, b.id]);
  assert.deepEqual(log.legs[1].seats, [b.id, a.id]);
  assert.equal(log.legs[0].entries.length, 30);
  assert.equal(log.legs[1].entries.length, 30);
  for (const leg of log.legs) {
    assert.ok(leg.capacityLeft.every((c) => c >= 0 && c <= START_CAPACITY));
  }
  assert.equal(log.totals[a.id], log.legs[0].score[0] + log.legs[1].score[1]);
  assert.equal(log.totals[b.id], log.legs[0].score[1] + log.legs[1].score[0]);
});

test('draw: identical bots with identical bids can draw', () => {
  const log = playDuel(fixedBot('a', null), fixedBot('b', null), 7);
  assert.equal(log.draw, true);
  assert.equal(log.winnerId, null);
  assert.deepEqual(Object.values(log.totals), [0, 0]);
});

test('determinism: same seed and bots give byte-identical log and hash', () => {
  const bots = builtInBots();
  for (const [a, b] of [[bots[0], bots[2]], [bots[5], bots[3]], [bots[4], bots[1]]]) {
    const one = playDuel(a, b, 1234);
    const two = playDuel(a, b, 1234);
    assert.equal(JSON.stringify(one), JSON.stringify(two));
    assert.equal(one.hash, duelLogHash(two));
    assert.match(one.hash, /^[0-9a-f]{16}$/);
  }
  const other = playDuel(bots[0], bots[2], 1235);
  assert.notEqual(other.hash, playDuel(bots[0], bots[2], 1234).hash);
});

test('every built-in bot only ever makes valid bids or passes', () => {
  const bots = builtInBots();
  assert.ok(BOT_REGISTRY.length >= 4);
  for (const a of bots) {
    for (const b of bots) {
      if (a.id === b.id) continue;
      const log = playDuel(a, b, 77);
      for (const leg of log.legs) {
        for (const e of leg.entries) {
          assert.deepEqual(e.problems, [null, null], `${a.id} vs ${b.id} leg ${leg.leg} order ${e.index}`);
        }
      }
    }
  }
});

test('leaderboard: round-robin both seat orders, points and averages add up', () => {
  const bots = builtInBots();
  const rows = runLeaderboard(bots, [1, 2, 3]);
  assert.equal(rows.length, bots.length);
  for (const row of rows) {
    assert.equal(row.played, (bots.length - 1) * 3 * 2);
    assert.equal(row.wins + row.draws + row.losses, row.played);
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.ok(row.averageScore > 0);
  }
  const sorted = [...rows].sort((x, y) => y.points - x.points);
  assert.equal(rows[0].points, sorted[0].points);
});

test('version comparison: same opponents and seeds, changed orders listed', () => {
  const opponents = [createBot('sprint'), createBot('taktik'), createBot('sniper')];
  const result = compareVersions(createBot('marge', 'v1'), createBot('marge', 'v2'), opponents, [1, 2, 3]);
  assert.equal(result.duels, 9);
  assert.equal(result.x.wins + result.x.draws + result.x.losses, 9);
  assert.equal(result.y.wins + result.y.draws + result.y.losses, 9);
  assert.ok(result.changedOrders.length > 0);
  for (const c of result.changedOrders) assert.notEqual(c.x, c.y);
});
