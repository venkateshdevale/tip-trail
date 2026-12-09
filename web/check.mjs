// "Check your own tip" and "Check a whole channel".
// The tip text is parsed here, in the browser, and never sent anywhere. Only the stock name/symbol goes to the
// local server (npm run view) to look up daily prices. The verdict is computed by the SAME Cypher queries as the
// SEBI/SEC cases (cypher/tiptrail.cypher), in a fresh Relate graph in this tab.
import { loadBarsAndJudge } from "../src/load.mjs";
import { RELAY } from "./config.mjs";
import { plain } from "./plain.mjs";
import { parseTip } from "./parse.mjs";
import { fingerprint } from "./fingerprint.mjs";
import { fetchLive, computeFan, fanSVG, fanText, liveHTML } from "./future.mjs";
let liveTimer = null;
export { parseTip };
// Local app answers /api itself; a hosted copy uses the relay (relay/worker.js) if one is configured.
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "" : RELAY.replace(/\/$/, "");

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HOURS = { IN: [555, 930], US: [570, 960] };
async function search(q, market) { if (API === "" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) throw new Error("search unavailable");
  const r = await fetch(`${API}/api/search?q=${encodeURIComponent(q)}${market ? `&market=${market}` : ""}`); if (!r.ok) throw new Error("search unavailable"); const l = await r.json(); return market ? l.filter(x => x.market === market) : l; }
const barsCache = new Map();
async function bars(symbol, market) {
  const k = `${market}:${symbol}`; if (!barsCache.has(k)) barsCache.set(k, fetch(`${API}/api/bars?symbol=${encodeURIComponent(symbol)}&market=${market}`).then(r => r.ok ? r.json() : r.json().then(e => Promise.reject(new Error(e.error)))));
  return barsCache.get(k);
}

// Judge tips with the shared Cypher, in a fresh in-tab Relate graph.
async function judgeAll(tips, { RelateDb, Q }) {
  const db = new RelateDb(); let statements = 0; const t0 = performance.now();
  const g = { run(q, p = null) { const env = JSON.parse(db.execute(q, p ? JSON.stringify(p) : null)); if (env.error) throw new Error(env.error); statements++; return env.rows; } };
  const bySym = {}, rows = [];
  for (const tip of tips) {
    const B = await bars(tip.symbol, tip.market);
    const all = B.bars.map((b, i) => ({ ...b, i }));
    let f = 1; for (const s of B.splits) if (s.date > tip.posted_date) f *= s.factor;
    const a = (x) => x == null ? null : Math.round(x / f * 10000) / 10000;
    const k = all.findIndex(b => b.date >= tip.posted_date);
    if (k < 0) { rows.push({ ...tip, verdict: { result: "NO_PRICE" } }); continue; }
    const ref = a(tip.entry ?? tip.stoploss ?? tip.target), ratio = ref ? ref / all[k].c : 1;
    const warn = ref && (ratio < 0.5 || ratio > 2) ? `Your levels look far from the price on that day (${all[k].c} after splits). Check the stock and the date.` : null;
    (bySym[tip.symbol] ??= new Map());
    for (let i = Math.max(0, k - 2); i <= Math.min(all.length - 1, k + 2 * tip.horizon + 5); i++) bySym[tip.symbol].set(i, all[i]);
    rows.push({ ...tip, factor: f, entry_adj: a(tip.entry), tgt_adj: a(tip.target), sl_adj: a(tip.stoploss), warn, index: B.index });
  }
  const syms = [...new Set(tips.map(t => t.symbol))];
  g.run("UNWIND $s AS sym CREATE (:Stock {symbol: sym})", { s: syms });
  g.run(`UNWIND $rows AS x MATCH (s:Stock {symbol: x.symbol})
    CREATE (t:Tip {id: x.id, market: x.market, open_min: x.open_min, close_min: x.close_min, posted_date: x.posted_date, posted_time: x.posted_time,
      posted_min: x.posted_min, direction: x.direction, entry_type: 'market', entry: x.entry_adj, target: x.tgt_adj, stoploss: x.sl_adj, horizon: x.horizon})
    CREATE (t)-[:ON]->(s)`, { rows: rows.filter(r => !r.verdict).map(r => ({ ...r, open_min: HOURS[r.market][0], close_min: HOURS[r.market][1], posted_min: r.posted_time ? +r.posted_time.slice(0, 2) * 60 + +r.posted_time.slice(3, 5) : null })) });
  loadBarsAndJudge(g, Object.fromEntries(Object.entries(bySym).map(([s, m]) => [s, [...m.values()].sort((x, y) => x.i - y.i)])), Q);
  const V = Object.fromEntries(g.run(Q.verdict_rows).map(v => [v.id, v]));
  for (const r of rows) if (!r.verdict) {
    r.verdict = V[r.id] ?? { result: "NO_PRICE" };
    const ix = new Map(r.index.bars.map(b => [b.date, b])), a = ix.get(r.verdict.entry_date), z = ix.get(r.verdict.resolved_on ?? r.verdict.window_end);
    r.idxPct = a && z ? Math.round((z.c - a.c) * 10000 / a.c) / 100 : null;
    const v = r.verdict, sg = r.direction === "LONG" ? 1 : -1;
    r.exitPct = v.result === "HIT_TARGET" ? Math.round(sg * (r.tgt_adj - v.entry_px) * 10000 / v.entry_px) / 100 : v.result === "HIT_STOPLOSS" ? Math.round(sg * (r.sl_adj - v.entry_px) * 10000 / v.entry_px) / 100 : /PASSED/.test(v.result) ? 0 : v.return_at_horizon_pct;
    delete r.index;
  }
  return { rows, ms: performance.now() - t0, statements };
}

export function initCheck({ RelateDb, Q, stamp, gauge, LABEL }) {
  const root = $("yours-app"); if (!root) return;
  const money = (m, x) => `${x < 0 ? "−" : "+"}${m === "US" ? "$" : "₹"}${Math.abs(Math.round(x)).toLocaleString(m === "US" ? "en-US" : "en-IN")}`;
  root.innerHTML = `
  <div class="seg" id="ck-mode" style="margin-bottom:18px"><button data-m="one" aria-pressed="true">One tip</button><button data-m="many">A whole channel</button><button data-m="watch">My watchlist <span id="wl-n"></span></button></div>
  <div id="ck-one" class="ck-grid">
    <div class="ck-form">
      <label class="ck-l">1 · Paste the tip exactly as you got it</label>
      <textarea id="ck-text" rows="3" placeholder="e.g.  BUY SAIL @ 118 target 130 SL 112"></textarea>
      <div class="ck-row"><div><label class="ck-l">2 · When was it posted?</label><input type="datetime-local" id="ck-when"></div>
        <div><label class="ck-l">Market</label><select id="ck-mkt"><option value="IN">India (NSE) · ₹</option><option value="US">USA · $</option></select></div></div>
      <div class="ck-row"><div><label class="ck-l">Who sent it? <span class="rm">(optional, stays here)</span></label><input id="ck-who" placeholder="e.g. Telegram channel name" autocomplete="off"></div>
        <div><label class="ck-l">Stock</label><div class="ck-stock"><input id="ck-stock" placeholder="Name or symbol" autocomplete="off"><ul id="ck-sugg" hidden></ul></div></div></div>
      <div class="ck-row four"><div><label class="ck-l">Call</label><select id="ck-dir"><option value="LONG">Buy ▲</option><option value="SHORT">Sell ▼</option></select></div>
        <div><label class="ck-l">Entry</label><input id="ck-entry" inputmode="decimal" placeholder="optional"></div>
        <div><label class="ck-l">Target</label><input id="ck-target" inputmode="decimal" placeholder="optional"></div>
        <div><label class="ck-l">Stop-loss</label><input id="ck-sl" inputmode="decimal" placeholder="optional"></div></div>
      <div class="ck-row"><div><label class="ck-l">Check for how many trading days?</label><input id="ck-days" type="number" min="1" max="250" value="20"></div><div class="ck-actions"><button class="btn" id="ck-go" type="button">3 · Check it</button></div></div>
      <p class="rm">Try: <button class="ck-ex" type="button" data-ex="2">a US tip ($ABVC)</button> · <button class="ck-ex" type="button" data-ex="0">an India tip (SAIL)</button> · <button class="ck-ex" type="button" data-ex="1">a “won't fall below” tip</button></p>
      <p class="ck-priv">🔒 Your message stays in this browser. Only the stock name is used to look up prices. Not investment advice.</p>
    </div>
    <div id="ck-out" class="ck-out"><div class="ck-empty"><b>Your result appears here.</b><span>Paste a tip, pick the date, press Check. We fill the stock and numbers from your message; fix anything we got wrong.</span></div></div>
  </div>
  <div id="ck-many" hidden>
    <div class="ck-grid">
      <div class="ck-form">
        <label class="ck-l">Channel name <span class="rm">(stays on your device)</span></label><input id="cm-name" placeholder="e.g. the channel my friend followed">
        <label class="ck-l">Tips, one per line, each starting with its date</label>
        <textarea id="cm-text" rows="7" placeholder="2024-01-04 10:30 BUY SAIL @118 target 130 SL 112&#10;2024-04-06 BUY KOTAKBANK target 1817 SL 1740&#10;2024-03-18 BUY SBIN target 750"></textarea>
        <p class="rm" style="margin:8px 0">Or load a chat you exported yourself with Telegram Desktop (<i>Export chat history → JSON</i>). It is read here, not uploaded.</p>
        <input type="file" id="cm-file" accept=".json,application/json">
        <div class="ck-actions" style="margin-top:14px"><button class="btn" id="cm-go" type="button">Check the channel</button></div>
        <p class="ck-priv">🔒 Read in this browser only. Only stock names are used to look up prices.</p>
      </div>
      <div id="cm-out" class="ck-out"><div class="ck-empty"><b>The channel's scorecard appears here.</b><span>How many targets were hit, how many stop-losses broke, and what ₹10,000 in every tip would have become.</span></div></div>
    </div>
  </div>
  <div id="ck-watch" hidden><div id="wl-out"><div class="ck-empty"><b>Your private watchlist is empty.</b><span>Check a tip or a channel, then press “Save to my watchlist”. It is kept in a Relate database inside this browser, never uploaded.</span></div></div></div>`;
  const EX = [["BUY SAIL @ 118.9 target 130 SL 112", "2024-01-04T12:25", "IN"], ["Kotak Bank unlikely to fall below 1740, first target 1817", "2024-04-06T11:00", "IN"], ["$ABVC Long, $4/$4.50 breakouts next, target 6", "2021-08-11T08:00", "US"]];
  let chosen = null;
  const when = $("ck-when"); when.max = new Date().toISOString().slice(0, 16);
  root.querySelectorAll("#ck-mode button").forEach(b => b.onclick = () => { root.querySelectorAll("#ck-mode button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); $("ck-one").hidden = b.dataset.m !== "one"; $("ck-many").hidden = b.dataset.m !== "many"; $("ck-watch").hidden = b.dataset.m !== "watch"; if (b.dataset.m === "watch") renderWatch(); });
  const sugg = $("ck-sugg");
  const pick = (s) => { chosen = s; $("ck-stock").value = `${s.name} · ${s.symbol} (${s.exchange})`; sugg.hidden = true; };
  const lookup = async (q, autoPick) => {
    try { const list = await search(q, $("ck-mkt").value); if (autoPick && list[0]) return pick(list[0]);
      sugg.innerHTML = list.map((s, i) => `<li data-i="${i}"><b>${esc(s.symbol)}</b> ${esc(s.name)} <span>${esc(s.exchange)}</span></li>`).join("") || "<li>No match</li>"; sugg.hidden = false;
      sugg.querySelectorAll("li[data-i]").forEach(li => li.onclick = () => pick(list[+li.dataset.i]));
    } catch { offline(); }
  };
  let tmr; $("ck-stock").addEventListener("input", (e) => { chosen = null; clearTimeout(tmr); tmr = setTimeout(() => lookup(e.target.value, false), 250); });
  $("ck-mkt").onchange = () => { chosen = null; $("ck-stock").value = ""; fill(); };
  const fill = () => { const p = parseTip($("ck-text").value); if (p.direction) $("ck-dir").value = p.direction;
    if (/\$[A-Za-z]{1,6}\b/.test($("ck-text").value) && $("ck-mkt").value !== "US") { $("ck-mkt").value = "US"; chosen = null; }
    $("ck-entry").value = p.entry ?? ""; $("ck-target").value = p.target ?? ""; $("ck-sl").value = p.stoploss ?? "";
    if (p.stockGuess && !chosen) lookup(p.stockGuess, true); };
  $("ck-text").addEventListener("change", fill); $("ck-text").addEventListener("paste", () => setTimeout(fill, 0));
  root.querySelectorAll(".ck-ex").forEach(b => b.onclick = () => { const [t, w, m] = EX[+b.dataset.ex]; $("ck-text").value = t; when.value = w; $("ck-mkt").value = m; chosen = null; $("ck-stock").value = ""; fill(); });
  function offline() { $("ck-out").innerHTML = `<div class="ck-empty"><b>Checking new tips needs the free local app.</b><span>This hosted page can't fetch prices. Run <code>npm ci && npm run view</code> from the repository and open localhost:8791/web.</span></div>`; }
  $("ck-go").onclick = async () => {
    const out = $("ck-out");
    if (!chosen) { out.innerHTML = `<div class="ck-empty"><b>Pick the stock first.</b><span>Type its name or symbol in “Stock” and choose from the list.</span></div>`; return; }
    if (!when.value) { out.innerHTML = `<div class="ck-empty"><b>When was it posted?</b><span>The date matters: we check what the price did after that moment.</span></div>`; return; }
    const nz = (id) => $(id).value.trim() === "" ? null : +$(id).value.replace(/,/g, "");
    const tip = { id: "YOU1", symbol: chosen.symbol, market: chosen.market, name: chosen.name, posted_date: when.value.slice(0, 10), posted_time: when.value.slice(11, 16), direction: $("ck-dir").value, entry: nz("ck-entry"), target: nz("ck-target"), stoploss: nz("ck-sl"), horizon: Math.max(1, Math.min(250, +$("ck-days").value || 20)), text: $("ck-text").value.trim() };
    out.innerHTML = `<div class="ck-empty"><b>Checking…</b><span>Fetching ${esc(tip.symbol)} prices and running the verdict queries in Relate.</span></div>`;
    try { const { rows, ms, statements } = await judgeAll([tip], { RelateDb, Q }); const r = rows[0], v = r.verdict;
      if (r.warn) { out.innerHTML = `<div class="ck-empty"><b>Those numbers don't match ${esc(r.name)}.</b><span>${esc(r.warn)} Maybe it's a different stock with a similar name: pick another from the Stock list.</span></div>`; return; }
      const sender = $("ck-who").value.trim();
      const tail = `<div class="act" id="ck-now"><p class="eyebrow">Live now · and what could happen next</p><p class="rm">Getting today's price…</p></div><div id="ck-act"><div class="act"><p class="rm">Working out what history says about a tip like this…</p></div></div>
        <div class="cm-actions" style="margin-top:12px"><button class="btn sm" type="button" id="ck-save">☆ Save to my private watchlist</button><span class="rm" id="ck-saved"></span></div>`;
      const nowPanel = async () => {
        clearInterval(liveTimer);
        const cur = r.market === "US" ? "$" : "₹";
        try {
          const B = await bars(r.symbol, r.market); let f = 1; for (const sp of B.splits) if (sp.date > r.posted_date) f *= sp.factor;
          const lv = (x) => x == null ? null : x / f;   // the tip's levels in today's share units (after any split)
          let L = null; try { L = await fetchLive(API, r.symbol, r.market); } catch {}
          const price = L?.price ?? B.bars.at(-1).c, left = v.window_end ? null : r.horizon;
          const fan = computeFan({ RelateDb, Q }, B.bars, 20);
          const paint = (L2) => { $("ck-now").innerHTML = `<p class="eyebrow">Live now · and what could happen next</p>
            ${L2 ? liveHTML(L2, { entry: lv(r.entry) ?? (v.entry_px ? v.entry_px * (r.factor ?? 1) / f : null), target: lv(r.target), stop: lv(r.stoploss), dir: r.direction, cur, name: r.name }) : `<p class="rm">Live price unavailable; using the last close ${cur}${price}.</p>`}
            <div style="margin-top:10px">${fanSVG(fan, L2?.price ?? price, { target: lv(r.target), stop: lv(r.stoploss), cur })}</div>
            <p class="act-p">${fanText(fan, L2?.price ?? price, cur)}${left ? ` This tip's window is still running.` : ""}</p>
            <p class="rm">Not a forecast and not advice: Relate walked every past 20-day stretch of ${esc(r.name)}'s own price path in ${fan.ms.toFixed(0)} ms and drew the spread forward from today's price.</p>`; };
          paint(L);
          if (L?.open) liveTimer = setInterval(async () => { if (document.hidden) return; try { paint(await fetchLive(API, r.symbol, r.market)); } catch {} }, 60000);
        } catch (e) { $("ck-now").innerHTML = `<p class="rm">Live view unavailable: ${esc(e.message)}</p>`; }
      };
      const afterRender = async () => {
        nowPanel();
        $("ck-save").onclick = async () => { try { await saveTips(sender || "My tips", [r]); $("ck-saved").textContent = durable ? `Saved in this browser under “${sender || "My tips"}”. It re-checks itself every visit.` : "Saved for this session (this browser blocks private storage)."; watchCount(); } catch (e) { $("ck-saved").textContent = "Could not save: " + e.message; } };
        try { const o = await oddsFor(r, { RelateDb, Q }); let rec = null;
          if (sender) { try { rec = (await wq(SCORE)).find(x => x.channel.toLowerCase() === sender.toLowerCase()) ?? null; } catch {} }
          $("ck-act").innerHTML = actHTML(r, o, rec);
        } catch (e) { $("ck-act").innerHTML = `<p class="rm">History check unavailable: ${esc(e.message)}</p>`; }
      };
      if (!v.entry_px) { out.innerHTML = `<div class="ck-empty"><b>${v.result === "NO_PRICE" ? "Too new to judge yet" : esc(LABEL[v.result] ?? v.result)}</b><span>${v.result === "NO_PRICE" ? "There are no trading days after this tip yet (or the stock is delisted). Save it: your watchlist re-checks it as days pass. Meanwhile, here is what history says:" : "Could not judge this tip."}</span></div>${tail}`; afterRender(); return; }
      const row = { ...r, entry_px: v.entry_px, max_gain_pct: v.max_gain_pct, max_loss_pct: v.max_loss_pct, ret_pct: v.return_at_horizon_pct };
      out.innerHTML = `<article class="card fade">
        <div class="card-top"><span class="ticker">${esc(r.name)}</span><span class="dir">${r.direction === "LONG" ? "▲ BUY" : "▼ SELL"}</span>${stamp(v.result)}</div>
        ${r.text ? `<blockquote>${esc(r.text)}</blockquote>` : ""}
        <div class="plain">${plain({ stock: r.name, direction: r.direction, target: r.target, stoploss: r.stoploss, horizon: r.horizon, market: r.market }, v, r.exitPct)}</div>
        <p class="byline">Posted ${esc(r.posted_date)} ${esc(r.posted_time)} · entry ${Math.round(v.entry_px * r.factor * 100) / 100} on ${esc(v.entry_date)} · ${r.horizon}-day window</p>
        ${r.warn ? `<p class="byline" style="color:var(--stop)">⚠ ${esc(r.warn)}</p>` : ""}
        ${gauge(row)}
        <div class="facts"><div><span>Your ${r.market === "US" ? "$" : "₹"}10,000</span><b class="${r.exitPct >= 0 ? "up" : "down"}">${money(r.market, 100 * r.exitPct)}</b></div><div><span>Same days in ${r.market === "US" ? "S&P 500" : "Nifty 50"}</span><b>${r.idxPct == null ? "–" : money(r.market, 100 * (r.direction === "LONG" ? r.idxPct : -r.idxPct))}</b></div><div><span>Verdict in</span><b>${v.days ? `${v.days} trading day${v.days === 1 ? "" : "s"}` : v.result === "EXPIRED" ? `Neither in ${r.horizon} days` : "–"}</b></div></div>
        <div class="card-foot"><span>Judged by Relate in your browser: ${statements} Cypher statements, ${ms.toFixed(0)} ms, same rules as the SEBI cases.</span></div>
        <details class="cy" style="margin:0 22px 18px"><summary>See the Cypher that wrote this verdict</summary><pre>${esc(Q.verdicts)}</pre></details></article>${tail}`;
      afterRender();
    } catch (e) { if (/search unavailable|Failed to fetch|404/.test(e.message)) offline(); else out.innerHTML = `<div class="ck-empty"><b>Could not check</b><span>${esc(e.message)}</span></div>`; }
  };

  // Whole channel
  let fileTips = null;
  $("cm-file").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const exp = JSON.parse(await f.text()); const txt = (m) => typeof m.text === "string" ? m.text : (m.text ?? []).map(p => typeof p === "string" ? p : p.text).join("");
      fileTips = (exp.messages ?? []).filter(m => m.type === "message").map(m => ({ when: m.date, text: txt(m) })).filter(m => m.text && /\b(buy|sell|target|tgt|sl|stop)/i.test(m.text)).slice(0, 150);
      $("cm-out").innerHTML = `<div class="ck-empty"><b>${fileTips.length} tip-like messages found</b><span>Out of ${(exp.messages ?? []).length} messages. Press “Check the channel”.</span></div>`;
    } catch { $("cm-out").innerHTML = `<div class="ck-empty"><b>That file isn't a Telegram JSON export.</b><span>In Telegram Desktop: chat menu → Export chat history → Format: JSON.</span></div>`; }
  };
  $("cm-go").onclick = async () => {
    const out = $("cm-out"), name = $("cm-name").value.trim() || "This channel";
    const lines = fileTips ?? $("cm-text").value.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?\s+(.*)$/); return m ? { when: `${m[1]}T${(m[2] ?? "").padStart(5, "0") || ""}`, text: m[3] } : { when: null, text: l }; });
    if (!lines.length) { out.innerHTML = `<div class="ck-empty"><b>Add some tips first.</b><span>One per line, starting with the date (YYYY-MM-DD).</span></div>`; return; }
    out.innerHTML = `<div class="ck-empty"><b>Checking ${lines.length} tips…</b><span>Looking up each stock and running the verdict queries in Relate.</span></div>`;
    const tips = [], skipped = [], seen = new Map();
    try {
      for (const [i, l] of lines.entries()) {
        const p = parseTip(l.text);
        if (!l.when || !/^\d{4}-\d{2}-\d{2}/.test(l.when)) { skipped.push([l.text, "no date"]); continue; }
        if (!p.direction || (!p.target && !p.stoploss && !p.entry && p.direction == null)) { skipped.push([l.text, "no buy/sell call"]); continue; }
        const mk = /\$[A-Za-z]{1,6}\b/.test(l.text) ? "US" : "IN";
        if (!seen.has(mk + p.stockGuess)) seen.set(mk + p.stockGuess, (await search(p.stockGuess, mk))[0] ?? null);
        const s0 = seen.get(mk + p.stockGuess);
        const s = s0; if (!s) { skipped.push([l.text, `stock not found (“${p.stockGuess}”)`]); continue; }
        tips.push({ id: `C${i + 1}`, symbol: s.symbol, market: s.market, name: s.name, posted_date: l.when.slice(0, 10), posted_time: l.when.length >= 16 && l.when.slice(11, 16) !== "00:00" ? l.when.slice(11, 16) : null, direction: p.direction, entry: p.entry, target: p.target, stoploss: p.stoploss, horizon: 20, text: p.text });
      }
      if (!tips.length) { out.innerHTML = `<div class="ck-empty"><b>No checkable tips.</b><span>${skipped.slice(0, 3).map(s => esc(s[1])).join(" · ")}</span></div>`; return; }
      const { rows, ms, statements } = await judgeAll(tips, { RelateDb, Q });
      for (const r of rows) if (r.warn) { skipped.push([r.text, "numbers don't match that stock's price"]); r.verdict = { result: "NO_PRICE" }; r.exitPct = null; }
      const ok = rows.filter(r => r.verdict.entry_px != null);
      const withT = ok.filter(r => r.target != null), withS = ok.filter(r => r.stoploss != null);
      const hitT = withT.filter(r => /HIT_TARGET|TARGET_PASSED/.test(r.verdict.result)).length, hitS = withS.filter(r => /HIT_STOPLOSS|STOP_PASSED/.test(r.verdict.result)).length;
      const right = ok.filter(r => r.verdict.return_at_horizon_pct > 0).length;
      const mk = ok[0]?.market ?? "IN", tot = ok.reduce((s, r) => s + 100 * (r.exitPct ?? 0), 0), idx = ok.reduce((s, r) => s + 100 * ((r.direction === "LONG" ? 1 : -1) * (r.idxPct ?? 0)), 0);
      out.innerHTML = `<div class="card fade" style="padding:22px">
        <p class="eyebrow">${esc(name)} · ${ok.length} tips checked</p>
        <div class="cm-stats"><div><b>${withT.length ? `${hitT}/${withT.length}` : "–"}</b><span>targets reached</span></div><div><b class="down">${withS.length ? `${hitS}/${withS.length}` : "–"}</b><span>stop-losses hit</span></div><div><b>${ok.length ? Math.round(100 * right / ok.length) : 0}%</b><span>went the tipped way</span></div><div><b class="${tot >= 0 ? "up" : "down"}">${money(mk, tot)}</b><span>10,000 in every tip</span></div><div><b>${money(mk, idx)}</b><span>same days in the index</span></div></div>
        <table class="ftab" style="margin-top:14px"><thead><tr><th>Posted</th><th>Stock</th><th>Tip</th><th>Verdict</th><th>10,000 →</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td>${esc(r.posted_date)}</td><td><b>${esc(r.symbol)}</b></td><td style="max-width:260px">${esc(r.text.slice(0, 80))}</td><td>${stamp(r.verdict.result)}</td><td class="${(r.exitPct ?? 0) >= 0 ? "up" : "down"}">${r.exitPct == null ? "–" : money(r.market, 100 * r.exitPct)}</td></tr>`).join("")}</tbody></table>
        ${(() => { const lev = ok.filter(r => r.target != null || r.stoploss != null), h = lev.filter(r => /HIT_TARGET|TARGET_PASSED/.test(r.verdict.result)).length, m = lev.length - h;
          return lev.length >= 5 ? `<div class="cm-flag ${m >= h ? "on" : "off"}">${m >= h ? "🚩 Red flag" : "No red flag"}: ${m} of ${lev.length} tips with a target or stop-loss missed. Same rule the graph used on the SEBI case (5+ resolved tips, misses ≥ hits).</div>` : `<div class="cm-flag off">Not enough tips with a target or stop-loss for the red-flag rule (needs 5).</div>`; })()}
        <div class="cm-actions"><button class="btn sm" type="button" id="cm-save">☆ Save channel to my watchlist</button><button class="btn sm" type="button" id="cm-dl">Download evidence (CSV)</button><a href="https://scores.sebi.gov.in/" target="_blank" rel="noopener">Report to SEBI (SCORES) ↗</a><a href="https://www.sec.gov/tcr" target="_blank" rel="noopener">Report to the SEC ↗</a></div>
        ${skipped.length ? `<p class="rm" style="margin-top:10px">Skipped ${skipped.length}: ${skipped.slice(0, 4).map(s => `“${esc(s[0].slice(0, 40))}” (${esc(s[1])})`).join(", ")}${skipped.length > 4 ? "…" : ""}</p>` : ""}
        <p class="rm" style="margin-top:10px">Judged by Relate in your browser: ${statements} Cypher statements in ${ms.toFixed(0)} ms. Not investment advice.</p></div>`;
      $("cm-save").onclick = async () => { try { await saveTips(name, rows.filter(r => !r.warn)); $("cm-save").textContent = "✓ Saved in this browser"; watchCount(); } catch (e) { $("cm-save").textContent = "Could not save"; console.error(e); } };
      $("cm-dl").onclick = () => {
        const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const head = ["channel", "posted_date", "posted_time", "stock", "symbol", "market", "call", "entry", "target", "stop_loss", "tip_text", "verdict", "entry_price_used", "entry_date", "resolved_on", "trading_days", "best_pct", "worst_pct", "result_on_10000_pct", "index_same_days_pct"];
        const lines = rows.map(r => [name, r.posted_date, r.posted_time, r.name, r.symbol, r.market, r.direction, r.entry, r.target, r.stoploss, r.text, r.verdict.result, r.verdict.entry_px == null ? "" : Math.round(r.verdict.entry_px * (r.factor ?? 1) * 100) / 100, r.verdict.entry_date, r.verdict.resolved_on, r.verdict.days, r.verdict.max_gain_pct, r.verdict.max_loss_pct, r.exitPct, r.idxPct].map(q).join(","));
        const note = q("Tip Trail evidence file. Past outcomes checked against daily prices (Yahoo Finance) with fixed rules; verdicts computed by Relate in the browser. Not investment advice.");
        const blob = new Blob([[note, head.join(","), ...lines].join("\n")], { type: "text/csv" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `tip-trail-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`; a.click(); URL.revokeObjectURL(a.href);
      };
    } catch (e) { if (/search unavailable|Failed to fetch|404/.test(e.message)) out.innerHTML = `<div class="ck-empty"><b>Checking new tips needs the free local app.</b><span>Run <code>npm ci && npm run view</code> and open localhost:8791/web.</span></div>`; else out.innerHTML = `<div class="ck-empty"><b>Could not check</b><span>${esc(e.message)}</span></div>`; }
  };
  async function watchCount() { try { const n = (await wq("MATCH (t:MyTip) RETURN count(t) AS n"))[0].n; $("wl-n").textContent = n ? `(${n})` : ""; } catch {} }
  async function recheck() {
    const open = await wq(OPEN); if (!open.length) return 0;
    const tips = open.map((t, k) => ({ ...t, id: `W${k}`, horizon: t.horizon ?? 20 }));
    const { rows } = await judgeAll(tips, { RelateDb, Q });
    const byCh = {}; rows.forEach((r, k) => (byCh[open[k].channel] ??= []).push(r));
    for (const [ch, rs] of Object.entries(byCh)) await saveTips(ch, rs);
    return rows.filter(r => r.verdict?.entry_px != null).length;
  }
  async function renderWatch() {
    const out = $("wl-out");
    try {
      const sc = await wq(SCORE);
      if (!sc.length) { out.innerHTML = `<div class="ck-empty"><b>Your private watchlist is empty.</b><span>Check a tip or a channel, then press “Save to my watchlist”. It is kept in a Relate database inside this browser (OPFS), never uploaded.</span></div>`; return; }
      out.innerHTML = `<div class="ck-empty"><b>Re-checking your saved tips with today's prices…</b></div>`;
      let updated = 0; try { updated = await recheck(); } catch (e) { console.warn("recheck", e); }
      const [score, echo, list, similar] = await Promise.all([wq(SCORE), wq(ECHO), wq("MATCH (c:MyChannel)-[:POSTED]->(t:MyTip) RETURN c.name AS channel, t.name AS name, t.posted_date AS date, t.direction AS dir, t.result AS result, t.exit_pct AS exit_pct, t.market AS market, t.text AS text ORDER BY date DESC LIMIT 40"), wq(SIMILAR).catch(() => [])]);
      const cur = (m) => m === "US" ? "$" : "₹";
      out.innerHTML = `<div class="card fade" style="padding:22px">
        <p class="eyebrow">Your channels · kept in a Relate database in this browser${durable ? "" : " (this session only)"}</p>
        <table class="ftab"><thead><tr><th>Channel</th><th>Tips</th><th>Worked</th><th>Failed</th><th>Running</th><th>10,000 in each</th></tr></thead><tbody>
        ${score.map(c => `<tr><td><b>${esc(c.channel)}</b></td><td>${c.tips}</td><td class="up">${c.worked}</td><td class="down">${c.failed}</td><td>${c.open}</td><td class="${c.money >= 0 ? "up" : "down"}">${c.money >= 0 ? "+" : "−"}${Math.abs(Math.round(c.money)).toLocaleString("en-IN")}</td></tr>`).join("")}</tbody></table>
        <p class="eyebrow" style="margin-top:18px">🔁 Copied between your channels</p>
        ${similar.length || echo.length ? `<p class="rm">Found by Relate's vector index: the same tip reworded in two of your channels (fingerprint match, no AI). One may be forwarding the other.</p>
        <table class="ftab"><tbody>${(similar.length ? similar : echo).map(e => `<tr><td>${esc(e.date)}</td><td><b>${esc(e.stock)}</b></td><td>${esc(e.first)} ↔ ${esc(e.second)}<div class="rm keepcase">“${esc((e.first_text ?? "").slice(0, 60))}” ↔ “${esc((e.second_text ?? "").slice(0, 60))}”</div></td><td>${e.similarity != null ? `<b>${e.similarity}%</b> alike · ` : ""}${e.minutes_apart} min apart</td></tr>`).join("")}</tbody></table>` : `<p class="rm">No copies between your channels yet. Relate's vector index compares every saved message, even reworded ones.</p>`}
        <p class="eyebrow" style="margin-top:18px">🔎 Search every message you saved</p>
        <div class="searchbox" style="margin:6px 0 8px;max-width:none"><input id="wl-q" placeholder="e.g. sure shot, guaranteed, jackpot, SAIL" autocomplete="off"><button class="btn sm" type="button" id="wl-go">Search</button></div>
        <div class="chips" style="justify-content:flex-start"><button type="button" data-wq="sure shot OR sureshot">sure shot</button><button type="button" data-wq="guaranteed OR guarantee">guaranteed</button><button type="button" data-wq="jackpot OR multibagger">jackpot</button><button type="button" data-wq="operator OR insider">operator</button></div>
        <div id="wl-found"></div>
        <p class="eyebrow" style="margin-top:18px">Latest saved tips${updated ? ` · ${updated} re-checked just now` : ""}</p>
        <table class="ftab"><tbody>${list.map(t => `<tr><td>${esc(t.date)}</td><td>${esc(t.channel)}</td><td><b>${esc(t.name)}</b> ${t.dir === "LONG" ? "▲" : "▼"}</td><td>${stamp(t.result)}</td><td class="${(t.exit_pct ?? 0) >= 0 ? "up" : "down"}">${t.exit_pct == null ? "–" : `${t.exit_pct >= 0 ? "+" : ""}${t.exit_pct}%`}</td></tr>`).join("")}</tbody></table>
        <div class="cm-actions"><button class="btn sm" type="button" id="wl-clear">Forget everything</button><span class="rm">Deletes the watchlist from this browser.</span></div></div>`;
      const find = async (q) => { if (!q.trim()) return; try { const rows = await wq(FIND, { q }); $("wl-found").innerHTML = rows.length ? `<table class="ftab"><tbody>${rows.map(r => `<tr><td>${esc(r.date)}</td><td>${esc(r.channel)}</td><td class="keepcase">${esc((r.text ?? "").slice(0, 90))}</td><td>${stamp(r.result)}</td></tr>`).join("")}</tbody></table><p class="rm">${rows.length} message${rows.length === 1 ? "" : "s"} · Relate full-text index, in this browser</p>` : `<p class="rm">No saved message matches “${esc(q)}”.</p>`; } catch (e) { $("wl-found").innerHTML = `<p class="rm">Search failed: ${esc(e.message)}</p>`; } };
      $("wl-go").onclick = () => find($("wl-q").value); $("wl-q").onkeydown = (e) => { if (e.key === "Enter") find($("wl-q").value); };
      out.querySelectorAll("[data-wq]").forEach(b => b.onclick = () => { $("wl-q").value = b.textContent; find(b.dataset.wq); });
      $("wl-clear").onclick = async () => { if (!confirm("Delete your whole watchlist from this browser?")) return; await wq("MATCH (n) WHERE n:MyChannel OR n:MyTip OR n:MyStock DETACH DELETE n RETURN count(*) AS gone"); watchCount(); renderWatch(); };
      watchCount();
    } catch (e) { out.innerHTML = `<div class="ck-empty"><b>Watchlist unavailable</b><span>${esc(e.message)}</span></div>`; }
  }
  watchCount();

}

/* ---------- Private watchlist: a durable Relate graph in this browser (OPFS, via watch-worker.mjs) ---------- */
let worker = null, seq = 0; const pending = new Map(); let durable = true;
export function wq(q, params = null) {
  worker ??= (() => { const w = new Worker(new URL("./watch-worker.mjs", import.meta.url), { type: "module" });
    w.onmessage = ({ data }) => { durable = data.durable; const p = pending.get(data.id); if (!p) return; pending.delete(data.id); data.error ? p.reject(new Error(data.error)) : p.resolve(data.rows); }; return w; })();
  return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); worker.postMessage({ id, q, params }); });
}
const SAVE = `MERGE (c:MyChannel {name: $ch}) ON CREATE SET c.added = $now
WITH c UNWIND $rows AS x
MERGE (s:MyStock {symbol: x.symbol}) SET s.market = x.market, s.name = x.name
MERGE (t:MyTip {key: x.key}) SET t += x.props
MERGE (c)-[:POSTED]->(t) MERGE (t)-[:ON]->(s)
RETURN count(t) AS saved`;
const tipProps = (r) => { const v = r.verdict ?? {}; return {
  text: r.text ?? "", symbol: r.symbol, market: r.market, name: r.name, direction: r.direction, entry: r.entry, target: r.target, stoploss: r.stoploss, horizon: r.horizon,
  posted_date: r.posted_date, posted_time: r.posted_time ?? null, at_min: Math.round(Date.parse(`${r.posted_date}T${r.posted_time || "00:00"}:00Z`) / 60000),
  result: v.result ?? "OPEN", entry_px: v.entry_px ?? null, entry_date: v.entry_date ?? null, resolved_on: v.resolved_on ?? null, days: v.days ?? null,
  window_end: v.window_end ?? null, exit_pct: r.exitPct ?? null, idx_pct: r.idxPct ?? null, checked_on: new Date().toISOString().slice(0, 10),
  fp: fingerprint(r.text || `${r.direction === "LONG" ? "buy" : "sell"} ${r.name}`, { symbol: r.symbol, direction: r.direction, target: r.target, stoploss: r.stoploss }) }; };
export async function saveTips(channel, rows) {
  const data = rows.map(r => ({ key: [channel, r.symbol, r.posted_date, r.posted_time ?? "", r.direction, r.target ?? "", r.stoploss ?? ""].join("|"), symbol: r.symbol, market: r.market, name: r.name, props: tipProps(r) }));
  return wq(SAVE, { ch: channel, now: new Date().toISOString().slice(0, 10), rows: data });
}
const SCORE = `MATCH (c:MyChannel)-[:POSTED]->(t:MyTip)
RETURN c.name AS channel, count(t) AS tips,
  sum(CASE WHEN t.result IN ['HIT_TARGET','TARGET_PASSED_AT_ENTRY'] THEN 1 ELSE 0 END) AS worked,
  sum(CASE WHEN t.result IN ['HIT_STOPLOSS','STOP_PASSED_AT_ENTRY','EXPIRED'] THEN 1 ELSE 0 END) AS failed,
  sum(CASE WHEN t.result IN ['OPEN','NO_PRICE'] THEN 1 ELSE 0 END) AS open,
  sum(coalesce(t.exit_pct, 0)) * 100 AS money
ORDER BY tips DESC`;
const ECHO = `MATCH (a:MyChannel)-[:POSTED]->(t1:MyTip)-[:ON]->(s:MyStock)<-[:ON]-(t2:MyTip)<-[:POSTED]-(b:MyChannel)
WHERE a.name < b.name AND t1.direction = t2.direction AND abs(t1.at_min - t2.at_min) <= 60
RETURN a.name AS first, b.name AS second, s.name AS stock, t1.posted_date AS date, abs(t1.at_min - t2.at_min) AS minutes_apart
ORDER BY date DESC LIMIT 20`;
// Reworded copies: Relate's vector index compares every saved tip's fingerprint with the rest.
const SIMILAR = `MATCH (a:MyChannel)-[:POSTED]->(t:MyTip) WHERE t.fp IS NOT NULL
CALL db.index.vector.queryNodes('mytip_fp', 6, t.fp) YIELD node AS u, score
MATCH (b:MyChannel)-[:POSTED]->(u)
WHERE a.name < b.name AND score >= 0.9 AND abs(t.at_min - u.at_min) <= 1440
RETURN a.name AS first, b.name AS second, t.text AS first_text, u.text AS second_text, t.name AS stock, t.posted_date AS date,
  abs(t.at_min - u.at_min) AS minutes_apart, round(score * 1000) / 10 AS similarity
ORDER BY similarity DESC LIMIT 20`;
// Search every saved message with Relate's full-text index.
const FIND = `CALL db.index.fulltext.queryNodes('mytip_text', $q) YIELD node AS t, score
MATCH (c:MyChannel)-[:POSTED]->(t)
RETURN c.name AS channel, t.text AS text, t.name AS stock, t.posted_date AS date, t.result AS result, t.exit_pct AS exit_pct, score
ORDER BY score DESC LIMIT 25`;
const OPEN = `MATCH (c:MyChannel)-[:POSTED]->(t:MyTip)
WHERE t.result IN ['OPEN','NO_PRICE'] OR t.window_end IS NULL
RETURN t.key AS key, c.name AS channel, t.symbol AS symbol, t.market AS market, t.name AS name, t.direction AS direction, t.entry AS entry, t.target AS target,
  t.stoploss AS stoploss, t.horizon AS horizon, t.posted_date AS posted_date, t.posted_time AS posted_time, t.text AS text`;

/* ---------- Before you act: what history says about a tip like this (Relate walks the price graph) ---------- */
const FLAGS = /\b(sure[\s-]?shot|guarantee[d]?|100\s?%|jackpot|no[\s-]loss|risk[\s-]?free|double (your|money)|multibagger|operator|insider|last chance|don'?t miss|fixed (profit|return)|assured)\b/gi;
export async function oddsFor(r, { RelateDb, Q }) {
  const B = await bars(r.symbol, r.market), all = B.bars.map((b, i) => ({ i, h: b.h, l: b.l, c: b.c }));
  let f = 1; for (const s of B.splits) if (s.date > r.posted_date) f *= s.factor;
  const dir = r.direction === "LONG" ? 1 : -1, ref = r.verdict?.entry_px ?? all.at(-1).c;
  const tgt = r.target == null ? null : r.target / f, sl = r.stoploss == null ? null : r.stoploss / f;
  const up = tgt == null ? null : dir * (tgt - ref) / ref, dn = sl == null ? null : dir * (ref - sl) / ref;
  const H = r.horizon ?? 20, db = new RelateDb(), t0 = performance.now();
  const run = (q, p = null) => { const env = JSON.parse(db.execute(q, p ? JSON.stringify(p) : null)); if (env.error) throw new Error(env.error); return env.rows; };
  run("CREATE INDEX bar_i IF NOT EXISTS FOR (b:Bar) ON (b.i)");
  run("UNWIND $rows AS x CREATE (:Bar {i: x.i, h: x.h, l: x.l, c: x.c})", { rows: all });
  run(Q.odds_link);
  const rows = run(Q.odds, { up: up > 0 ? up : null, dn: dn > 0 ? dn : null, dir, h: Math.min(H, 60), last: all.length - 1 - Math.min(H, 60) });
  db.free?.();
  const n = rows.reduce((a, x) => a + x.days, 0), get = (k) => rows.find(x => x.outcome === k)?.days ?? 0;
  return { n, target: get("target_first"), stop: get("stop_first"), neither: get("neither") + get("same_day"), right: rows.reduce((a, x) => a + x.right_dir, 0), up, dn, H: Math.min(H, 60), ms: performance.now() - t0, from: B.bars[0].date };
}
export function actHTML(r, o, record) {
  const pc = (a, b) => b ? Math.round(100 * a / b) : 0, cur = r.market === "US" ? "$" : "₹";
  const flags = [...new Set((r.text ?? "").match(FLAGS) ?? [])];
  const seg = (k, v, c, label) => v ? `<span style="flex:${v};background:${c}" title="${label}: ${v} days"></span>` : "";
  const lv = o.up != null || o.dn != null;
  return `<div class="act fade">
    <p class="eyebrow">Before you act on a tip like this</p>
    <p class="act-h">${lv ? `Since ${o.from.slice(0, 4)}, on <b>${o.n.toLocaleString("en-IN")}</b> past trading days, if you had ${r.direction === "LONG" ? "bought" : "sold"} ${esc(r.name)} and waited ${o.H} days:` : `Since ${o.from.slice(0, 4)}, ${esc(r.name)} ended ${r.direction === "LONG" ? "higher" : "lower"} ${o.H} trading days later on <b>${pc(o.right, o.n)}%</b> of ${o.n.toLocaleString("en-IN")} days.`}</p>
    ${lv ? `<div class="act-bar">${seg("t", o.target, "var(--hit)", "Target first")}${seg("s", o.stop, "var(--stop)", "Stop-loss first")}${seg("n", o.neither, "var(--none)", "Neither")}</div>
    <div class="act-leg">${o.up != null ? `<span><i style="background:var(--hit)"></i>Target (${o.up > 0 ? "+" : ""}${(o.up * 100).toFixed(1)}%) came first <b>${pc(o.target, o.n)}%</b></span>` : ""}${o.dn != null ? `<span><i style="background:var(--stop)"></i>Stop-loss (−${(o.dn * 100).toFixed(1)}%) came first <b>${pc(o.stop, o.n)}%</b></span>` : ""}<span><i style="background:var(--none)"></i>Neither <b>${pc(o.neither, o.n)}%</b></span></div>` : ""}
    ${record ? `<p class="act-p">📒 <b>${esc(record.channel)}</b> in your watchlist: ${record.tips} tips · <span class="up">${record.worked} worked</span> · <span class="down">${record.failed} failed</span>${record.open ? ` · ${record.open} still running` : ""} · ${cur}10,000 each → <b class="${record.money >= 0 ? "up" : "down"}">${record.money >= 0 ? "+" : "−"}${cur}${Math.abs(Math.round(record.money)).toLocaleString("en-IN")}</b></p>` : ""}
    ${flags.length ? `<p class="act-p">🚩 This message uses ${flags.map(f => `“${esc(f)}”`).join(", ")}. Promises like these appear in SEBI orders against unregistered advisers (e.g. “Make sureshot profit”, Baap of Chart order p34).</p>` : ""}
    <p class="rm">History, not a prediction, and not investment advice. Relate linked ${o.n + o.H} trading days as a path and walked every ${o.H}-day stretch in ${o.ms.toFixed(0)} ms, in your browser.</p>
  </div>`;
}

export { judgeAll, search as searchStocks };
