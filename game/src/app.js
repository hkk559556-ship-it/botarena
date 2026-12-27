// BotArena screens: Arena (live duel), Replay, Leaderboard, Version compare,
// Developer (bot interface + duel-log export/import). Every screen is driven by
// the real engine in engine.js and the bots in bots.js — no canned results.
import { playDuel, runLeaderboard, compareVersions, duelLogHash } from './engine.js';
import { BOT_REGISTRY, builtInBots, createBot } from './bots.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const botOptions = (selected) => BOT_REGISTRY.map((b) =>
  `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${b.name} — ${b.tagline}</option>`).join('');
const flatEntries = (log) => log.legs.flatMap((leg) => leg.entries);
const seatBotId = (log, entry, seat) => log.legs[entry.leg - 1].seats[seat - 1];

/** Running totals per bot id after the first `step` entries of a duel. */
function totalsAfter(log, step) {
  const totals = { [log.bots[0]]: 0, [log.bots[1]]: 0 };
  flatEntries(log).slice(0, step).forEach((e) => { if (e.winnerId) totals[e.winnerId] += e.profit; });
  return totals;
}

/** Export a full duel log as JSON text (seed, bots, orders, both legs, hash). */
export function exportDuelLog(log) {
  return JSON.stringify(log, null, 2);
}

/** Import a duel log JSON and verify it by replaying seed + bots from scratch. */
export function importDuelLog(text) {
  const log = JSON.parse(text);
  if (log.format !== 'botarena/duel-log/v1') throw new Error('not a botarena/duel-log/v1 document');
  const [a, b] = log.bots.map((id) => {
    const [base, version] = id.split('@');
    return createBot(base, version);
  });
  const replayed = playDuel(a, b, log.seed);
  return { log, verified: replayed.hash === log.hash && duelLogHash(log) === log.hash, replayed };
}

// ---------------------------------------------------------------- Arena ----
const arena = { aId: 'sprint', bId: 'taktik', seed: 42, step: 0, playing: false, timer: null, log: null };

function arenaNewDuel() {
  arena.log = playDuel(createBot(arena.aId), createBot(arena.bId), arena.seed);
  arena.step = 0;
  arenaPause();
  renderArena();
}
function arenaPause() {
  arena.playing = false;
  if (arena.timer) clearInterval(arena.timer);
  arena.timer = null;
}
function arenaPlay() {
  if (arena.step >= 60) arena.step = 0;
  arena.playing = true;
  arena.timer = setInterval(() => {
    arena.step = Math.min(60, arena.step + 1);
    if (arena.step >= 60) arenaPause();
    renderArena();
  }, 650);
  renderArena();
}

function botCard(bot, log, step, entry) {
  const totals = totalsAfter(log, step);
  let capacity = 24;
  let seat = log.bots[0] === bot.id ? 1 : 2;
  let bidHtml = '<div class="bid">—</div><div class="note">waiting for the first order</div>';
  let won = false;
  if (entry) {
    seat = seatBotId(log, entry, 1) === bot.id ? 1 : 2;
    capacity = entry.capacityAfter[seat - 1];
    const bid = entry.bids[seat - 1];
    const problem = entry.problems[seat - 1];
    won = entry.winnerId === bot.id;
    bidHtml = bid === null
      ? '<div class="bid">PASS</div><div class="note">no bid on this order</div>'
      : `<div class="bid">${bid}</div><div class="note">${problem ? `invalid: ${esc(problem)}` : won ? `wins · profit +${entry.profit}` : 'valid, but beaten'}</div>`;
  }
  return `<div class="botcard ${won ? 'winner' : ''}">
    <div class="avatar" style="background:${bot.color}">${bot.glyph}</div>
    <div class="botname">${esc(bot.name)}</div>
    <div class="bottag">${esc(bot.tagline)}</div>
    <div class="seat">SEAT ${seat}${seat === 1 ? ' · WINS TIES' : ''} · LEG ${entry ? entry.leg : 1}</div>
    <div class="bigscore">${totals[bot.id]}<small> pts total</small></div>
    <div class="capbar"><div class="capfill" style="width:${(capacity / 24) * 100}%;background:${bot.color}"></div></div>
    <div class="captext">capacity ${capacity} / 24</div>
    <div class="bidbox">${bidHtml}</div>
  </div>`;
}

function renderArena() {
  const log = arena.log;
  const entries = flatEntries(log);
  const entry = arena.step > 0 ? entries[arena.step - 1] : null;
  const next = entries[Math.min(arena.step, 59)];
  const shown = entry ?? next;
  const botA = createBot(arena.aId);
  const botB = createBot(arena.bId);
  const colorOf = (id) => (id === botA.id ? botA.color : id === botB.id ? botB.color : '#39436b');
  const dots = [1, 2].map((leg) => `<div class="dots">${entries.filter((e) => e.leg === leg).map((e) => {
    const flat = (leg - 1) * 30 + e.index;
    const done = flat < arena.step;
    return `<div class="dot ${flat === arena.step - 1 ? 'current' : ''}" title="leg ${leg} order ${e.index + 1}"
      style="${done ? `background:${colorOf(e.winnerId)};color:#10131f;font-weight:800` : ''}">${e.index + 1}</div>`;
  }).join('')}</div>`).join('');
  const recent = entries.slice(Math.max(0, arena.step - 6), arena.step).reverse();
  const finished = arena.step >= 60;
  $('#screen-arena').innerHTML = `
  <div class="bar">
    <label>Bot A<select id="arena-a">${botOptions(arena.aId)}</select></label>
    <label>Bot B<select id="arena-b">${botOptions(arena.bId)}</select></label>
    <label>Seed<input id="arena-seed" type="number" value="${arena.seed}"></label>
    <button class="btn primary" id="arena-new">New duel</button>
    <div class="seedhash"><small>seed</small><div class="seed">${log.seed}</div>
      <small>duel-log hash</small><div class="hash">${log.hash}</div></div>
  </div>
  <div class="versus">
    ${botCard(botA, log, arena.step, entry)}
    <div class="ordercard">
      <h2>${finished ? 'DUEL COMPLETE' : `LEG ${shown.leg} · ORDER ${shown.index + 1} / 30`}</h2>
      <div class="muted">sealed bids · lowest valid bid wins · seat 1 wins ties</div>
      <div class="ordernums">
        <div><b>${shown.size}</b><span>capacity</span></div>
        <div><b>${shown.ceiling}</b><span>ceiling</span></div>
        <div><b>${shown.cost}</b><span>cost</span></div>
      </div>
      <div class="verdict">${finished
        ? (log.draw ? `Draw, ${log.totals[log.bots[0]]}–${log.totals[log.bots[1]]}. Same seed replays this exact log.`
          : `<b>${esc(createBot(log.winnerId).name)}</b> wins the duel ${Math.max(...Object.values(log.totals))}–${Math.min(...Object.values(log.totals))} over two legs, seats swapped.`)
        : entry ? esc(entry.reason) : 'Press play or step: both bots bid in secret, then bids are revealed.'}</div>
      <div class="controls">
        <button class="btn" id="arena-back">◀ Step back</button>
        <button class="btn primary" id="arena-play">${arena.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button class="btn" id="arena-fwd">Step ▶</button>
        <button class="btn" id="arena-end">Finish ⏭</button>
      </div>
      <div class="muted" style="margin-top:8px">order ${arena.step} / 60 shown</div>
    </div>
    ${botCard(botB, log, arena.step, entry)}
  </div>
  ${dots}
  <div class="panel"><h3>Recent orders</h3>
    <table><tr><th>Leg·#</th><th>Size</th><th>Ceiling</th><th>Seat 1 bid</th><th>Seat 2 bid</th><th>Winner</th><th>Profit</th></tr>
    ${recent.map((e) => `<tr><td>${e.leg}·${e.index + 1}</td><td>${e.size}</td><td>${e.ceiling}</td>
      <td>${e.bids[0] ?? 'pass'}</td><td>${e.bids[1] ?? 'pass'}</td>
      <td>${e.winnerId ? esc(createBot(e.winnerId).name) : 'nobody'}</td><td>${e.profit ? '+' + e.profit : '—'}</td></tr>`).join('')
      || '<tr><td colspan="7" class="muted">No orders revealed yet.</td></tr>'}
    </table></div>`;
  $('#arena-a').onchange = (e) => { arena.aId = e.target.value; arenaNewDuel(); };
  $('#arena-b').onchange = (e) => { arena.bId = e.target.value; arenaNewDuel(); };
  $('#arena-seed').onchange = (e) => { arena.seed = Number(e.target.value) || 0; arenaNewDuel(); };
  $('#arena-new').onclick = arenaNewDuel;
  $('#arena-back').onclick = () => { arenaPause(); arena.step = Math.max(0, arena.step - 1); renderArena(); };
  $('#arena-fwd').onclick = () => { arenaPause(); arena.step = Math.min(60, arena.step + 1); renderArena(); };
  $('#arena-end').onclick = () => { arenaPause(); arena.step = 60; renderArena(); };
  $('#arena-play').onclick = () => (arena.playing ? (arenaPause(), renderArena()) : arenaPlay());
}

// --------------------------------------------------------------- Replay ----
const replay = { aId: 'marge', bId: 'sniper', seed: 42, step: 18, log: null, note: '' };

function replayLoad() {
  replay.log = playDuel(createBot(replay.aId), createBot(replay.bId), replay.seed);
  replay.step = Math.min(60, Math.max(1, replay.step));
  renderReplay();
}
function renderReplay() {
  const log = replay.log;
  const entries = flatEntries(log);
  const entry = entries[replay.step - 1];
  const totals = totalsAfter(log, replay.step);
  const nameOf = (id) => (id ? createBot(id.split('@')[0]).name : 'nobody');
  const windowRows = entries.slice(Math.max(0, replay.step - 5), Math.min(60, replay.step + 4));
  $('#screen-replay').innerHTML = `
  <div class="replayhero">
    <div><div class="lab">Replay · seed</div><div class="seed">${log.seed}</div></div>
    <div><div class="lab">Duel-log hash</div><div class="hash">${log.hash}</div></div>
    <div><div class="lab">${esc(nameOf(log.bots[0]))} vs ${esc(nameOf(log.bots[1]))}</div>
      <div style="font-size:24px;font-weight:800">${log.totals[log.bots[0]]} – ${log.totals[log.bots[1]]}${log.draw ? ' · draw' : ` · ${esc(nameOf(log.winnerId))} wins`}</div>
      <div class="muted">same seed + same bots = this exact log, every time</div></div>
  </div>
  <div class="bar">
    <label>Bot A<select id="replay-a">${botOptions(replay.aId)}</select></label>
    <label>Bot B<select id="replay-b">${botOptions(replay.bId)}</select></label>
    <label>Seed<input id="replay-seed" type="number" value="${replay.seed}"></label>
    <button class="btn primary" id="replay-load">Open replay</button>
    <button class="btn" id="replay-export">Export log JSON</button>
    <span class="muted">${esc(replay.note)}</span>
  </div>
  <div class="panel">
    <h3>Leg ${entry.leg} · order ${entry.index + 1} of 30 — size ${entry.size}, ceiling ${entry.ceiling}, cost ${entry.cost}</h3>
    <input type="range" id="replay-slider" min="1" max="60" value="${replay.step}">
    <div class="controls">
      <button class="btn" id="replay-prev">◀ Previous order</button>
      <span style="align-self:center" class="muted">order ${replay.step} / 60 · running total ${totals[log.bots[0]]}–${totals[log.bots[1]]}</span>
      <button class="btn" id="replay-next">Next order ▶</button>
    </div>
    <div class="why">${esc(entry.reason)}<br><span class="muted">Seat 1 (${esc(nameOf(seatBotId(log, entry, 1)))}) bid ${entry.bids[0] ?? 'pass'} ·
      seat 2 (${esc(nameOf(seatBotId(log, entry, 2)))}) bid ${entry.bids[1] ?? 'pass'} ·
      capacity after: ${entry.capacityAfter[0]} / ${entry.capacityAfter[1]}</span></div>
    <table style="margin-top:12px"><tr><th>Leg·#</th><th>Size</th><th>Ceiling</th><th>Seat 1</th><th>Seat 2</th><th>Winner</th><th>Profit</th></tr>
    ${windowRows.map((e) => `<tr class="${e === entry ? 'hl' : ''}"><td>${e.leg}·${e.index + 1}</td><td>${e.size}</td><td>${e.ceiling}</td>
      <td>${e.bids[0] ?? 'pass'}</td><td>${e.bids[1] ?? 'pass'}</td><td>${esc(nameOf(e.winnerId))}</td><td>${e.profit ? '+' + e.profit : '—'}</td></tr>`).join('')}
    </table>
  </div>`;
  $('#replay-a').onchange = (e) => { replay.aId = e.target.value; replayLoad(); };
  $('#replay-b').onchange = (e) => { replay.bId = e.target.value; replayLoad(); };
  $('#replay-seed').onchange = (e) => { replay.seed = Number(e.target.value) || 0; replayLoad(); };
  $('#replay-load').onclick = replayLoad;
  $('#replay-slider').oninput = (e) => { replay.step = Number(e.target.value); renderReplay(); };
  $('#replay-prev').onclick = () => { replay.step = Math.max(1, replay.step - 1); renderReplay(); };
  $('#replay-next').onclick = () => { replay.step = Math.min(60, replay.step + 1); renderReplay(); };
  $('#replay-export').onclick = () => {
    const blob = new Blob([exportDuelLog(log)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-seed-${log.seed}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
}

// ---------------------------------------------------------- Leaderboard ----
const board = { seedCount: 10, rows: null };
function renderLeaderboard() {
  if (!board.rows) board.rows = runLeaderboard(builtInBots(), Array.from({ length: board.seedCount }, (_, i) => i + 1));
  $('#screen-leaderboard').innerHTML = `
  <div class="bar">
    <label>Seeds per pairing<select id="board-seeds">
      ${[5, 10, 20, 40].map((n) => `<option ${n === board.seedCount ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <button class="btn primary" id="board-run">Run round-robin</button>
    <span class="muted">Every pair meets in both seat orders on seeds 1–${board.seedCount};
      each duel is 30 orders played twice with seats swapped. 3 pts per win, 1 per draw.</span>
  </div>
  <div class="panel"><h3>Leaderboard — all built-in bots</h3>
  <table><tr><th>#</th><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th><th>Style</th></tr>
  ${board.rows.map((r, i) => { const bot = createBot(r.id); return `<tr>
    <td>${i + 1}</td><td><span style="color:${bot.color}">●</span> ${esc(r.name)}</td><td>${r.played}</td>
    <td class="good">${r.wins}</td><td>${r.draws}</td><td class="bad">${r.losses}</td>
    <td><b>${r.points}</b></td><td>${r.averageScore.toFixed(1)}</td>
    <td style="font-family:inherit" class="muted">${esc(bot.tagline)}</td></tr>`; }).join('')}
  </table>
  <p class="muted">Deterministic: re-running with the same seed count reproduces this table exactly.
  Open any pairing in Replay with its seed to see why it went the way it did.</p></div>`;
  $('#board-seeds').onchange = (e) => { board.seedCount = Number(e.target.value); board.rows = null; renderLeaderboard(); };
  $('#board-run').onclick = () => { board.rows = null; renderLeaderboard(); };
}

// ------------------------------------------------------- Version compare ---
const versions = { botId: 'marge', opponents: ['sprint', 'taktik', 'sniper'], seedCount: 10, result: null };
function renderVersions() {
  const entry = BOT_REGISTRY.find((b) => b.id === versions.botId);
  if (!versions.result) {
    versions.result = compareVersions(
      createBot(versions.botId, 'v1'), createBot(versions.botId, 'v2'),
      versions.opponents.map((id) => createBot(id)),
      Array.from({ length: versions.seedCount }, (_, i) => i + 1));
  }
  const r = versions.result;
  const card = (label, s) => `<div class="panel" style="margin-top:0"><h3>${esc(entry.name)} ${esc(label)}</h3>
    <div class="delta">${s.score} pts</div>
    <div class="muted">${s.wins}W · ${s.draws}D · ${s.losses}L over ${r.duels} duels · opponents scored ${s.opponentScore}</div></div>`;
  $('#screen-versions').innerHTML = `
  <div class="bar">
    <label>Bot under test<select id="ver-bot">${botOptions(versions.botId)}</select></label>
    ${versions.opponents.map((id, i) => `<label>Opponent ${i + 1}<select id="ver-opp-${i}">${botOptions(id)}</select></label>`).join('')}
    <label>Seeds<select id="ver-seeds">${[5, 10, 20].map((n) => `<option ${n === versions.seedCount ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <button class="btn primary" id="ver-run">Compare versions</button>
  </div>
  <p class="muted">Both versions of <b>${esc(entry.name)}</b> face the same three opponents on the same
    seeds 1–${versions.seedCount}, so every difference below is the parameter change, not luck.</p>
  <div class="grid2">${card(entry.versions[0].label, r.x)}${card(entry.versions[1].label, r.y)}</div>
  <div class="panel"><h3>Orders where the result changed (${r.changedOrders.length})</h3>
  <table><tr><th>Opponent</th><th>Seed</th><th>Leg·#</th><th>Size</th><th>Ceiling</th><th>${esc(entry.versions[0].label)}</th><th>${esc(entry.versions[1].label)}</th></tr>
  ${r.changedOrders.slice(0, 14).map((c) => `<tr><td>${esc(c.opponent)}</td><td>${c.seed}</td><td>${c.leg}·${c.index + 1}</td>
    <td>${c.size}</td><td>${c.ceiling}</td><td>${esc(c.x)}</td><td>${esc(c.y)}</td></tr>`).join('')}
  </table>
  ${r.changedOrders.length > 14 ? `<p class="muted">Showing the first 14 of ${r.changedOrders.length} changed orders.</p>` : ''}
  </div>`;
  const reset = () => { versions.result = null; renderVersions(); };
  $('#ver-bot').onchange = (e) => { versions.botId = e.target.value; reset(); };
  versions.opponents.forEach((_, i) => { $(`#ver-opp-${i}`).onchange = (e) => { versions.opponents[i] = e.target.value; reset(); }; });
  $('#ver-seeds').onchange = (e) => { versions.seedCount = Number(e.target.value); reset(); };
  $('#ver-run').onclick = reset;
}

// ------------------------------------------------------------ Developer ----
function renderDeveloper() {
  $('#screen-developer').innerHTML = `
  <div class="grid2">
    <div class="panel" style="margin-top:0"><h3>The bot interface</h3>
      <p class="rules">A bot is a JavaScript object with a <code>bid(view)</code> function. It receives the
      visible state and returns an integer bid in points, or <code>null</code> to pass. A bid counts only
      above cost (3 per capacity unit), at or below the ceiling, with enough capacity left.</p>
      <pre>// game/src/bots.js — add yours to BOT_REGISTRY
{
  id: 'mybot', name: 'MyBot',
  color: '#8be9fd', glyph: 'Y',
  tagline: 'What it does',
  description: 'How it bids',
  make: (params) =&gt; ({
    bid(view) {
      const { size, ceiling, cost } = view.order;
      if (view.myCapacity &lt; size) return null; // pass
      // view.seat, view.leg, view.ordersLeft,
      // view.myScore, view.opponentScore,
      // view.opponentCapacity, view.history,
      // view.rng() — seeded, replay-stable
      return Math.min(ceiling, cost + params.markup);
    },
  }),
  versions: [
    { id: 'v1', label: 'v1', params: { markup: 2 } },
    { id: 'v2', label: 'v2', params: { markup: 4 } },
  ],
}</pre>
      <p class="rules">Rules in one breath: 30 orders, size 1–5, ceiling 8–28, 24 capacity each,
      lowest valid bid wins, seat 1 wins ties, winner earns bid − cost. The same 30 orders are
      played twice with seats swapped; higher total wins, equal totals draw.</p>
    </div>
    <div class="panel" style="margin-top:0"><h3>Duel-log export / import</h3>
      <p class="rules">Export the current replay duel as JSON, or paste a log to import it.
      Import replays the seed and bots from scratch and checks the log hash.</p>
      <textarea id="dev-log" placeholder="Paste a botarena/duel-log/v1 JSON document here"></textarea>
      <div class="controls" style="justify-content:flex-start">
        <button class="btn" id="dev-export">Export replay duel</button>
        <button class="btn primary" id="dev-import">Import &amp; verify</button>
      </div>
      <p id="dev-note" class="muted"></p>
      <h3 style="margin-top:18px">Built-in bots</h3>
      <table><tr><th>Bot</th><th>Style</th><th>Versions</th></tr>
      ${BOT_REGISTRY.map((b) => `<tr><td><span style="color:${b.color}">●</span> ${b.name}</td>
        <td style="font-family:inherit" class="muted">${esc(b.description)}</td>
        <td>${b.versions.map((v) => esc(v.label)).join('<br>')}</td></tr>`).join('')}
      </table>
    </div>
  </div>`;
  $('#dev-export').onclick = () => { $('#dev-log').value = exportDuelLog(replay.log); $('#dev-note').textContent = `Exported seed ${replay.log.seed}, hash ${replay.log.hash}.`; };
  $('#dev-import').onclick = () => {
    try {
      const { log, verified } = importDuelLog($('#dev-log').value);
      $('#dev-note').innerHTML = verified
        ? `<span class="good">Verified.</span> Seed ${log.seed}, hash ${log.hash} reproduces exactly from its bots.`
        : '<span class="bad">Hash mismatch:</span> this log does not reproduce from its seed and bots.';
    } catch (err) {
      $('#dev-note').innerHTML = `<span class="bad">Import failed:</span> ${esc(err.message)}`;
    }
  };
}

// ----------------------------------------------------------------- Tabs ----
const renderers = { arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard, versions: renderVersions, developer: renderDeveloper };
function showScreen(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
  renderers[name]();
}
$('#tabs').addEventListener('click', (e) => {
  const button = e.target.closest('button[data-screen]');
  if (button) showScreen(button.dataset.screen);
});

// Screenshot scenes (?shot=arena|replay|leaderboard|versions&seed=42) stage the
// real app mid-duel so captures show genuine engine state, seed and log hash.
const params = new URLSearchParams(location.search);
const shotSeed = Number(params.get('seed')) || 42;
arena.seed = shotSeed; replay.seed = shotSeed;
arena.log = playDuel(createBot(arena.aId), createBot(arena.bId), arena.seed);
replay.log = playDuel(createBot(replay.aId), createBot(replay.bId), replay.seed);
const shot = params.get('shot');
if (shot === 'arena') { arena.step = 37; showScreen('arena'); }
else if (shot === 'replay') { replay.step = 18; showScreen('replay'); }
else if (shot === 'leaderboard') showScreen('leaderboard');
else if (shot === 'versions') showScreen('versions');
else showScreen('arena');
