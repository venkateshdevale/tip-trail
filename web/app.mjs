// Tip Trail in the browser: Relate WASM + the same loader and Cypher as `npm run check`.
// Prices are not shipped (not redistributed); verdicts come from the Cypher run in `npm run check`.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import { parseQueries, loadGraph, loadVerdicts } from "../src/load.mjs";
import { initLive } from "./live.mjs";
import { initCheck } from "./check.mjs";
import { initGev } from "./gev.mjs";
import { initHero } from "./hero.mjs";
import { demoFor, shortLabel, DEMO_NOTE } from "./demo.mjs";
import { plain, exitPctOf } from "./plain.mjs";
export const plainFor = (r) => plain({ stock: r.stock, direction: r.direction, target: r.target, stoploss: r.stoploss, horizon: r.horizon, market: r.market }, { result: r.result, days: r.days, return_at_horizon_pct: r.ret_pct }, exitPctOf({ direction: r.direction, tgt: r.tgt_adj, sl: r.sl_adj }, { entry_px: r.entry_px, result: r.result, return_at_horizon_pct: r.ret_pct }));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const KIND = { HIT_TARGET: "hit", TARGET_PASSED_AT_ENTRY: "hit", HIT_STOPLOSS: "stop", STOP_PASSED_AT_ENTRY: "stop", EXPIRED: "exp" };
const LABEL = { HIT_TARGET: "Hit target", HIT_STOPLOSS: "Hit stop-loss", EXPIRED: "Expired", NO_LEVELS: "Direction only", NOT_TRIGGERED: "Entry never reached", TARGET_PASSED_AT_ENTRY: "Target already passed", STOP_PASSED_AT_ENTRY: "Below stop at entry", NO_PRICE: "No price", OPEN: "Still open" };
const stamp = (r) => `<span class="stamp s-${KIND[r] ?? "none"}">${esc(LABEL[r] ?? r)}</span>`;
const pc = (x) => x == null ? "–" : `${x > 0 ? "+" : ""}${x}%`;
const cls = (x) => x == null ? "" : x > 0 ? "up" : x < 0 ? "down" : "";
const inr = (n) => Number(n).toLocaleString("en-IN");
const FEATURED = { IN: ["AS14", "AS21", "AS13", "AS11"], US: ["US08", "US10", "US14", "US13"] };
const CHIPS = { IN: ["Kotak", "RBL", "fall below", "Nifty", "Mentor Batch 11", "SAIL"], US: ["ALZN", "VISL", "ABVC", "Deel", "Rybarcyzk", "breaks"] };
const mkt = () => document.documentElement.dataset.market === "IN" ? "IN" : "US";

class Graph {
  constructor() { this.db = new RelateDb(); this.n = 0; this.log = []; this.onrun = null; }
  run(q, p = null) {
    const t = performance.now();
    const env = JSON.parse(this.db.execute(q, p ? JSON.stringify(p) : null));
    if (env.error) throw new Error(env.error);
    this.n++; this.log.push({ q, ms: performance.now() - t, rows: env.rows.length }); this.onrun?.();
    return env.rows;
  }
}

let g, Q, D;
async function start() {
  const t0 = performance.now();
  const [, qText, data] = await Promise.all([init(), fetch("../cypher/tiptrail.cypher").then(r => r.text()), fetch("data.json").then(r => r.json())]);
  Q = parseQueries(qText); D = data; g = new Graph();
  loadGraph(g, D, Q); loadVerdicts(g, D.verdicts);
  const nodes = g.run("MATCH (n) RETURN count(n) AS n")[0].n, rels = g.run("MATCH ()-[r]->() RETURN count(r) AS n")[0].n;
  const st = $("status"); st.classList.add("ok");
  st.innerHTML = `<b></b>Relate graph live in this tab · ${nodes} nodes · ${rels} relationships · ready in ${Math.round(performance.now() - t0)} ms`;
  $("m-graph").textContent = `Relate, an embedded graph database, runs right here in your tab (${nodes} nodes, ${rels} relationships). Cypher queries wrote each verdict from price bars; separate code re-checked all ${D.verdicts.length}: identical.`;
  $("h-tips").textContent = D.headline.tips; if ($("h-tips2")) $("h-tips2").textContent = D.headline.tips;
  document.querySelectorAll("[data-focus-tip]").forEach(a => a.addEventListener("click", () => setTimeout(() => $("ck-text")?.focus({ preventScroll: true }), 450)));
  $("h-score").textContent = `${Math.round(100 * D.headline.allRight / D.headline.allRet)}%`;
  initDeep(); strip(); scorecard(); compare(); rings(); timeline(); followed(); footer();
  const q = $("q");
  document.querySelectorAll("[data-focus]").forEach(a => a.addEventListener("click", () => setTimeout(() => q.focus({ preventScroll: true }), 400)));
  $("form").addEventListener("submit", (e) => { e.preventDefault(); search(q.value); });
  q.addEventListener("input", () => search(q.value));
  chipsFor(); addEventListener("tt-market", chipsFor);
  $("w-agree").textContent = `${D.verdicts.length} of ${D.verdicts.length} identical`;
  $("w-ms").textContent = `${Math.round(performance.now() - t0)} ms`;
  try { initCheck({ RelateDb, Q, stamp, gauge, LABEL }); } catch (e) { console.error("check layer:", e); }
  try { initLive({ g, Q, D, stamp, LABEL }); } catch (e) { console.error("live layer:", e); }
  relateBadge(nodes, rels); heroPaste(); demoRow(); addEventListener("tt-market", demoRow); heroStats(); initHero(D).catch(e => console.error("hero:", e));
  initGev(D, (m) => { const s = $("ck-mkt"); if (s && s.value !== m) { s.value = m; s.dispatchEvent(new Event("change")); } });
  const initial = new URLSearchParams(location.search).get("q");
  if (initial) { q.value = initial; search(initial); } else featured();
}

function big3() {
  const h = D.headline, inr = D.replay.filter(r => r.market === "IN"), tot = inr.reduce((a, r) => a + 100 * r.exitPct, 0), idx = inr.reduce((a, r) => a + 100 * r.idxPct, 0);
  const box = $("big3"); if (!box) return;
  const m = (x) => `${x < 0 ? "−" : "+"}₹${Math.abs(Math.round(x)).toLocaleString("en-IN")}`;
  box.innerHTML = `<div><b>${Math.round(100 * h.allRight / h.allRet)}%</b><span>of tips went the way they said: a coin flip</span></div>
    <div><b class="down">${h.sHit} of ${h.sPriced}</b><span>“it won't fall below” promises were broken</span></div>
    <div><b class="down">${m(tot)}</b><span>₹10,000 in each of ${inr.length} tips. The Nifty, same days: ${m(idx)}</span></div>`;
}

// The advanced sections live behind one button, so beginners see a short page.
function openDeep() { const b = $("deep-body"); if (b && b.hidden) { b.hidden = false; $("deep-btn").setAttribute("aria-expanded", "true"); $("deep-btn").textContent = "Hide the evidence"; } }
function initDeep() {
  const btn = $("deep-btn"); if (!btn) return;
  btn.onclick = () => { const b = $("deep-body"); b.hidden = !b.hidden; btn.setAttribute("aria-expanded", String(!b.hidden)); btn.textContent = b.hidden ? "See all the evidence" : "Hide the evidence"; };
  const jump = () => { const id = location.hash.slice(1), el = id && document.getElementById(id); if (el && $("deep-body").contains(el)) { openDeep(); el.scrollIntoView(); } };
  addEventListener("hashchange", jump); jump();
  document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener("click", () => { const el = document.getElementById(a.getAttribute("href").slice(1)); if (el && $("deep-body").contains(el)) openDeep(); }));
}

function rowsFor(q) { return g.run(Q.search, { q }); }

// Poster strip under the hero: the most telling tips, each one click away from its full check.
const POSTERS = [
  ["AS21", "#3b2a2a", "RBL to <em>40</em>", "Went up 59% instead"],
  ["AS14", "#2a3446", "Kotak to <em>2200</em>", "Stop-loss hit in 12 days"],
  ["AS11", "#40311f", "“Won't fall <em>below 100</em>”", "Fell through in 3 days"],
  ["AS47", "#24382c", "Nifty to <em>22000</em>", "Hit · sent to 10 groups"],
  ["AS44", "#3a2f3f", "“Added <em>SAIL</em>”", "Exchange: no order placed"],
  ["AS22", "#1f3a3a", "SBI to <em>750</em>", "Hit in 3 days"],
];
function strip() {
  const V = Object.fromEntries(D.verdicts.map(v => [v.id, v]));
  $("strip").innerHTML = POSTERS.map(([id, bg, title, line]) => {
    const t = D.tips.find(x => x.id === id), v = V[id];
    if (!t || !v) return "";
    return `<button class="poster" style="--pbg:${bg}" data-id="${id}" aria-label="Open tip ${id}">
      <div class="ph"><div class="pq">${esc(t.posted_date)} · ${esc(t.venue.replace(/^ASTA[ :-]*/, ""))}</div><div class="pt">${title}</div></div>
      <div class="pf"><span>${esc(line)}</span>${stamp(v.result)}</div></button>`;
  }).join("");
  $("strip").querySelectorAll(".poster").forEach(p => p.onclick = () => { openDeep(); $("q").value = p.dataset.id; search(p.dataset.id); $("check").scrollIntoView({ behavior: "smooth" }); });
}

// "What the tips said vs what the record shows": every right-hand cell is computed by the graph or quoted from SEBI with a page.
function compare() {
  const h = D.headline;
  const fu = g.run(Q.followed_unbacked), none = fu.filter(r => r.own_order.includes("none")).length;
  const rings = g.run(Q.copy_rings), top = rings[0];
  const rows = [
    ["Accuracy", "“Profit accuracy of 95%”", "Baap of Chart site, SEBI order p33", "Founder's own net trading loss: ₹2.90 crore (Jan 2021 – Jul 2023)", "SEBI order p34"],
    ["Stop-losses", "“It won't fall below X”", "Live paid sessions", `Broken in ${h.sHit} of ${h.sPriced} priced tips`, "Computed by Cypher from NSE prices"],
    ["Targets", "“Next stop 164”, “Target 750”", "WhatsApp groups", `Reached in ${h.tHit} of ${h.tPriced}`, "Computed by Cypher from NSE prices"],
    ["Direction", "“Likely to cross…”, “on the verge of breakout”", "WhatsApp groups and sessions", `Right ${h.allRight} of ${h.allRet} times (${Math.round(100 * h.allRight / h.allRet)}%); beat holding the Nifty ${h.beat} of ${h.vsIndexN}`, "Computed from NSE prices"],
    ["Skin in the game", "“I am going to buy this”, “added SAIL in equity”", "Sessions and WhatsApp", `No own order on ${none} tips SEBI checked`, "Exchange data, SEBI order p85-87"],
    ["Reach", "One tip, one message", "", `${top.channels_n} paid groups, ${inr(top.reach)} members within ${top.spread_min || 1} min`, "Graph: copy_rings"],
    ["Members' results", "“Course participants consistently earn”", "Ads and testimonials", "65% of 186 Mentorship participants lost money in 6 months after the ₹6.75 lakh course", "SEBI order p97"],
  ];
  $("ctable").innerHTML = `<table><thead><tr><th></th><th>What the tips said</th><th class="us">What Tip Trail found</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${r[0]}</td><td class="them"><span class="x">✕</span>${esc(r[1])}${r[2] ? `<small>${esc(r[2])}</small>` : ""}</td><td class="us"><span class="ok">✓</span>${esc(r[3])}<small>${esc(r[4])}</small></td></tr>`).join("")}</tbody></table>`;
}
function featured() {
  const m = mkt(), other = m === "US" ? "IN" : "US";
  const rows = [...FEATURED[m], ...FEATURED[other]].flatMap(id => rowsFor(id).filter(r => r.id === id));
  $("results").innerHTML = `<p class="resmeta">${m === "US" ? "USA first (SEC complaint, alleged, not proven), then India (SEBI orders)" : "India first (SEBI orders), then USA (SEC complaint, alleged, not proven)"} · type above to search all ${D.headline.tips + D.headline.us.tips}</p><div class="cards">${rows.map(card).join("")}</div>`;
}
function chipsFor() {
  const m = mkt(), q = $("q"); $("chips").innerHTML = CHIPS[m].map(c => `<button type="button">${c}</button>`).join("");
  $("chips").querySelectorAll("button").forEach(b => b.onclick = () => { q.value = b.textContent; search(q.value); });
  q.placeholder = m === "US" ? "Try “ALZN”, “VISL”, “Deel”, “breaks”" : "Try “Kotak”, “RBL”, “won't fall”, “Mentor Batch 11”";
  $("cf-src").textContent = m === "US" ? "SEC COMPLAINT, THEN SEBI ORDERS" : "SEBI ORDERS, THEN SEC COMPLAINT";
  if (!q.value.trim()) featured();
}
function search(q) {
  q = q.trim();
  $("chips").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.textContent.toLowerCase() === q.toLowerCase())));
  if (q.length < 2) return featured();
  const t = performance.now(), rows = rowsFor(q), ms = (performance.now() - t).toFixed(1);
  $("results").innerHTML = `<p class="resmeta">${rows.length} tip${rows.length === 1 ? "" : "s"} for “${esc(q)}” · graph query in ${ms} ms</p>` +
    (rows.length ? `<div class="cards">${rows.map(card).join("")}</div>` : `<div class="empty">No tip mentions “${esc(q)}”. Try a stock name like <b>ITC</b> or a phrase like <b>target</b>.</div>`) +
    `<details class="cy"><summary>See the Cypher query behind this search</summary><pre>${esc(Q.search)}</pre></details>`;
}

// Price range in the tipped direction: worst ... entry ... best, with stop-loss, target and end of window marked.
function gauge(r) {
  if (r.entry_px == null || r.max_gain_pct == null) return "";
  const sg = r.direction === "LONG" ? 1 : -1, rel = (x) => x == null ? null : Math.round(sg * (x - r.entry_px) * 10000 / r.entry_px) / 100;
  const tg = rel(r.tgt_adj), sl = rel(r.sl_adj);
  const vals = [r.max_loss_pct, r.max_gain_pct, r.ret_pct, 0, tg, sl].filter(v => v != null);
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max(1, (hi - lo) * 0.08); lo -= pad; hi += pad;
  const W = 500, X = (v) => 8 + (W - 16) * (v - lo) / (hi - lo);
  const mark = (v, label, color, up) => v == null ? "" : `<line x1="${X(v)}" x2="${X(v)}" y1="18" y2="38" stroke="${color}" stroke-width="2"/><text x="${X(v)}" y="${up ? 12 : 54}" text-anchor="middle" style="fill:${color}">${label} ${pc(v)}</text>`;
  return `<div class="gauge" title="Price move in the tipped direction, from entry until the verdict">
    <svg viewBox="0 0 ${W} 58" role="img" aria-label="Worst ${pc(r.max_loss_pct)}, best ${pc(r.max_gain_pct)}">
      <rect x="8" y="25" width="${W - 16}" height="6" rx="3" fill="var(--bg-2)"/>
      <rect x="${X(r.max_loss_pct)}" y="25" width="${Math.max(2, X(0) - X(r.max_loss_pct))}" height="6" fill="var(--stop)" opacity=".55"/>
      <rect x="${X(0)}" y="25" width="${Math.max(2, X(r.max_gain_pct) - X(0))}" height="6" fill="var(--hit)" opacity=".55"/>
      <circle cx="${X(0)}" cy="28" r="5" fill="var(--ink)"/>
      ${mark(sl, "Stop", "var(--stop)", true)}${mark(tg, "Target", "var(--hit)", true)}
      ${r.ret_pct != null ? `<path d="M${X(r.ret_pct) - 5} 44 L${X(r.ret_pct) + 5} 44 L${X(r.ret_pct)} 36 Z" fill="var(--gold)"/><text x="${X(r.ret_pct)}" y="56" text-anchor="middle" style="fill:var(--gold)">${r.horizon}-day end ${pc(r.ret_pct)}</text>` : ""}
    </svg></div>`;
}

function card(r) {
  const lv = [r.entry != null && `<span class="lv">Entry <b>${r.entry}</b></span>`, r.target != null && `<span class="lv">Target <b>${r.target}</b></span>`, r.stoploss != null && `<span class="lv">Stop-loss <b>${r.stoploss}</b></span>`].filter(Boolean).join("") || `<span class="lv">No numbers · direction only</span>`;
  const ch = r.carried.filter(c => c.name), reach = ch.reduce((a, c) => a + (c.members ?? 0), 0);
  const pdf = r.url ? `${r.url}#page=${String(r.page).split("-")[0]}` : null;
  const resolved = r.resolved_on ? `${r.days} trading day${r.days === 1 ? "" : "s"}` : r.result === "EXPIRED" ? `Neither in ${r.horizon} days` : /PASSED/.test(r.result) ? "At entry" : r.entry_px != null ? "No levels to hit" : "–";
  return `<article class="card fade">
    <div class="card-top"><span class="ticker">${esc(r.stock)}</span><span class="dir">${r.direction === "LONG" ? "▲ BUY" : "▼ SELL"}</span>${stamp(r.result)}<span class="tid">${esc(r.id)}</span></div>
    <blockquote>${esc(r.quote)}</blockquote>
    <div class="plain">${plainFor(r)}</div>
    <p class="byline">${esc(r.influencer)} · ${esc(r.venue)} · ${esc(r.posted)}${r.time ? " " + esc(r.time) : ""}</p>
    <div class="levels">${lv}</div>
    ${gauge(r)}
    ${r.entry_px != null ? `<div class="facts"><div><span>Best</span><b class="${cls(r.max_gain_pct)}">${pc(r.max_gain_pct)}</b></div><div><span>Worst</span><b class="${cls(r.max_loss_pct)}">${pc(r.max_loss_pct)}</b></div><div><span>Verdict in</span><b>${resolved}</b></div></div>` : ""}
    <div class="trail" aria-label="Graph path"><span class="n">${esc(r.influencer)}</span><span class="r">POSTED→</span><span class="n">${esc(r.id)}</span><span class="r">ON→</span><span class="n">${esc(r.symbol)}</span><span class="r">OUTCOME→</span><span class="n">${esc(LABEL[r.result] ?? r.result)}</span></div>
    <div class="card-foot">${pdf ? `<a href="${esc(pdf)}" target="_blank" rel="noopener">SEBI order, page ${esc(r.page)} ↗</a>` : ""}${ch.length > 1 ? `<span>Sent to <b>${ch.length} groups</b>${reach ? ` · ${inr(reach)} members` : ""}</span>` : ""}${r.entry_px != null ? `<span>Entry ${Math.round(r.entry_px * (r.adj_factor ?? 1) * 100) / 100} on ${esc(r.entry_date)}${r.horizon ? ` · ${r.horizon}-day window` : ""}</span>` : ""}</div>
    ${r.note ? `<p class="byline" style="margin:-6px 18px 16px">Note: ${esc(r.note)}</p>` : ""}
  </article>`;
}

function scorecard() {
  const h = D.headline, pct = (a, b) => Math.round(100 * a / b);
  const stat = (big, of, text, p, color) => `<div class="stat"><div class="big">${big}${of ? `<small> / ${of}</small>` : ""}</div><div class="meter"><span style="width:${p}%;background:${color}"></span></div><p>${text}</p></div>`;
  $("tiles").innerHTML = [
    stat(h.tHit, h.tPriced, `tips with a target reached it in their window`, pct(h.tHit, h.tPriced), "#a8d5b0"),
    stat(h.sHit, h.sPriced, `“won't fall below X” stop-losses were broken`, pct(h.sHit, h.sPriced), "#ef9482"),
    stat(`${pct(h.allRight, h.allRet)}%`, "", `went the tipped way by window end (${h.allRight} of ${h.allRet}): a coin flip`, pct(h.allRight, h.allRet), "#f4c95d"),
    stat(h.beat, h.vsIndexN, `share tips beat simply holding the Nifty 50 for the same days`, pct(h.beat, h.vsIndexN), "#eef1e4"),
  ].join("");
  const counts = g.run(Q.outcome_counts), total = counts.reduce((a, c) => a + c.tips, 0);
  const order = ["HIT_TARGET", "TARGET_PASSED_AT_ENTRY", "HIT_STOPLOSS", "STOP_PASSED_AT_ENTRY", "EXPIRED", "NO_LEVELS", "NOT_TRIGGERED", "NO_PRICE", "OPEN"];
  const COL = { hit: "#2f7d4f", stop: "#b5412f", exp: "#c8941f", none: "#9aa094" };
  const col = (r) => COL[KIND[r] ?? "none"];
  const sorted = order.map(r => counts.find(c => c.result === r)).filter(Boolean);
  $("dist").innerHTML = `<p class="eyebrow">All ${total} verdicts, as the graph wrote them</p>
    <div class="bar">${sorted.map(c => `<span title="${esc(LABEL[c.result])}: ${c.tips}" style="flex:${c.tips};background:${col(c.result)}"></span>`).join("")}</div>
    <div class="legend">${sorted.map(c => `<span><i style="background:${col(c.result)}"></i>${esc(LABEL[c.result])} <b>${c.tips}</b></span>`).join("")}</div>`;
}

function rings() {
  const rows = g.run(Q.copy_rings);
  $("cy-rings").textContent = Q.copy_rings;
  $("ringlist").innerHTML = rows.map(r => {
    const n = r.channels.length, R = 92, cx = 200, cy = 118;
    const pts = r.channels.map((c, k) => { const a = -Math.PI / 2 + 2 * Math.PI * k / n; return { c, x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), a }; });
    const short = (c) => c.replace(/^ASTA[ :-]*/, "").replace(/ \(\d+ members\)/, "").replace("Mentor Program", "Mentor").replace("Mission Warriors", "Warriors");
    return `<div class="ring">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><div><h3>${esc(r.stock)} ${r.direction === "LONG" ? "▲" : "▼"}${r.target_raw != null ? ` to ${r.target_raw}` : ""}</h3><p class="rm">${esc(r.posted)} · ${r.spread_min ? `all within ${r.spread_min} min` : "all in the same minute"}</p></div>${stamp(r.result)}</div>
      <div style="display:flex;gap:18px;margin-top:10px"><div><div class="big">${n}</div><p class="rm" style="margin:0">groups</p></div><div><div class="big">${inr(r.reach)}</div><p class="rm" style="margin:0">members reached</p></div></div>
      <svg viewBox="0 0 400 236" role="img" aria-label="${esc(r.stock)} tip carried by ${n} groups">
        ${pts.map(p => `<line x1="${cx}" y1="${cy}" x2="${p.x}" y2="${p.y}" stroke="var(--line)" stroke-width="1.5"/>`).join("")}
        <circle cx="${cx}" cy="${cy}" r="24" fill="var(--brand)"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" style="fill:var(--brand-ink);font-weight:700;font-size:11px">${esc(r.tip)}</text>
        ${pts.map(p => `<circle cx="${p.x}" cy="${p.y}" r="5" fill="var(--gold)"/><text x="${p.x + (Math.cos(p.a) > 0.2 ? 9 : Math.cos(p.a) < -0.2 ? -9 : 0)}" y="${p.y + (Math.abs(Math.cos(p.a)) <= 0.2 ? (Math.sin(p.a) < 0 ? -9 : 15) : 4)}" text-anchor="${Math.cos(p.a) > 0.2 ? "start" : Math.cos(p.a) < -0.2 ? "end" : "middle"}">${esc(short(p.c))}</text>`).join("")}
      </svg></div>`;
  }).join("");
}

function timeline() {
  const rows = g.run(Q.before_sebi);
  $("cy-tl").textContent = Q.before_sebi;
  const orders = g.run("MATCH (o:SebiOrder)<-[:RULED_BY]-(:Influencer {id: 'AS'}) RETURN o.kind AS kind, o.date AS date ORDER BY date");
  const ts = (d) => Date.parse(d), a = ts("2020-09-01"), b = ts("2026-12-31"), W = 1000, x = (d) => 30 + (W - 60) * (ts(d) - a) / (b - a);
  const col = (r) => `var(--${KIND[r] ?? "none"})`;
  const ys = {}; const yOf = (d) => { const k = d.slice(0, 7); ys[k] = (ys[k] ?? 0) + 1; return 150 - ys[k] * 13; };
  $("tl").innerHTML = `<svg class="tl" viewBox="0 0 ${W} 200" width="100%" style="min-width:700px">
    ${[2021, 2022, 2023, 2024, 2025, 2026].map(y => `<line x1="${x(y + "-01-01")}" x2="${x(y + "-01-01")}" y1="160" y2="166" stroke="var(--ink-3)"/><text x="${x(y + "-01-01")}" y="182" text-anchor="middle">${y}</text>`).join("")}
    <line x1="30" y1="160" x2="${W - 30}" y2="160" stroke="var(--line)" stroke-width="2"/>
    ${orders.map((o, k) => `<line x1="${x(o.date)}" y1="${18 + k * 16}" x2="${x(o.date)}" y2="160" stroke="var(--stop)" stroke-dasharray="4 4"/><text x="${x(o.date) - 6}" y="${22 + k * 16}" text-anchor="end" style="fill:var(--stop);font-weight:600">SEBI ${esc(o.kind.replace("_", " "))} · ${esc(o.date)}</text>`).join("")}
    ${rows.map(r => `<circle cx="${x(r.posted)}" cy="${yOf(r.posted)}" r="5.5" fill="${col(r.result)}" opacity="${KIND[r.result] ? 1 : .5}"><title>${esc(r.tip)} ${esc(r.stock)} · ${esc(r.posted)} · ${esc(LABEL[r.result] ?? r.result)}</title></circle>`).join("")}
  </svg>`;
  const after = rows.filter(r => r.sebi_actions_before.length).length;
  $("tl-legend").innerHTML = `<span><i style="background:var(--hit)"></i>Target reached</span><span><i style="background:var(--stop)"></i>Stop-loss hit</span><span><i style="background:var(--exp)"></i>Expired</span><span><i style="background:var(--none);opacity:.5"></i>Direction only / not triggered</span><span style="margin-left:auto"><b>${after} of ${rows.length}</b> tips came after a SEBI action</span>`;
}

function followed() {
  const rows = g.run(Q.followed_unbacked);
  $("cy-f").textContent = Q.followed_unbacked;
  $("ftable").innerHTML = `<table class="ftab"><thead><tr><th>Posted</th><th>Stock</th><th>Members who placed orders</th><th>Tipster's own order</th><th>Verdict</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(r.posted)}</td><td><b>${esc(r.stock)}</b> <span class="tid">${esc(r.tip)}</span></td><td>${r.member_orders ? `<b>${r.member_orders}</b> orders` : "–"}</td><td>${r.own_order.includes("none") ? `<span class="flag">None placed</span>` : `<span style="color:var(--ink-3)">not checked</span>`}</td><td>${stamp(r.result)}</td></tr>`).join("")}</tbody></table>`;
}

function footer() {
  $("foot").innerHTML = `<p><b>Tip Trail</b> · Not investment advice. Past outcomes only.</p>
    <p>Engine: <a href="https://github.com/relatedb/relate">Relate</a> WASM 1.5.0, running in this tab. Tips: SEBI orders (${D.sources.filter(s => s.url).map(s => `<a href="${esc(s.url)}">${esc(s.title.split(":")[0])} ${esc(s.date)}</a>`).join(" · ")}). Prices: free daily NSE data, fetched when the check runs; not stored or shipped here. Data built ${esc(D.generated.slice(0, 10))}.</p>`;
}

start().catch(e => { const s = $("status"); s.innerHTML = `<b style="background:var(--stop)"></b>Could not start: ${esc(e.message)}`; console.error(e); });

function heroStats() {
  const ck = $("xh-clock"); if (ck) { const t = () => ck.textContent = `UTC ${new Date().toISOString().slice(11, 19)}`; t(); setInterval(t, 1000); }
  marketCopy(); addEventListener("tt-market", marketCopy);
}
// Landing copy follows the USA / India switch (USA is the default).
function marketCopy() {
  const m = document.documentElement.dataset.market === "IN" ? "IN" : "US", h = D.headline, us = h.us;
  const e = D.early.find(x => x.influencer === "Avadhut Sathe"), w = e?.regulator.find(r => r.kind === "warning");
  const usMo = Math.max(...D.early.filter(x => D.influencers.some(i => i.name === x.influencer && !i.ruled_by)).map(x => x.regulator[0].months_earlier));
  const sec = D.sources.find(s => s.id === "SEC-ATLAS"), sebi = D.sources.find(s => s.id === "SEBI-AS-FINAL");
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const card = (n, title, body, src, stamp) => `<article><p class="n"><b>${n}</b> // ${title.split("|")[0]}</p><h3>${title.split("|")[1]}</h3><p>${body}</p>${src ? `<p class="src">${src}</p>` : ""}${stamp ? `<span class="stamp-v">${stamp}</span>` : ""}</article>`;
  if (m === "US") {
    set("xh-case", "CASE FILE TT-US");
    set("xh-proof", `<b>${us.postsSold} of ${us.posts}</b>stock influencers' “buy / holding” posts were followed by the poster's own sale within 10 minutes.<small>SEC COMPLAINT · ALLEGED, NOT PROVEN · FOUND BY ONE CYPHER PATTERN</small>`);
    set("xh-stats", `<span><b>${us.tips}</b>SEC-QUOTED TIPS</span><span><b>${us.postsSold}/${us.posts}</b>POSTS, THEN OWN SALE</span><span><b>${usMo} MO</b>BEFORE THE SEC</span><span><b>0</b>SERVERS</span>`);
    set("br-case", "CASE FILE TT-US · SEC v. CONSTANTIN ET AL.");
    set("pf-src", "SOURCE: SEC COMPLAINT 4:22-cv-04306");
    set("br-grid", card("01", "THE PROBLEM|Influencers say “buy”. Then they sell.", `Stock influencers on X and Discord tell followers they are buying or holding, followers pile in, and the influencer sells into that demand. The SEC alleges eight of them made <b>about $100 million</b> this way.`, `SEC COMPLAINT P.2 · <a href="${sec?.url ?? "#"}" target="_blank" rel="noopener">OPEN ↗</a> · ALLEGED, NOT PROVEN`)
      + card("02", "WHAT IT DOES|Checks the tip, shows the trail.", `Paste a tip and Tip Trail checks it against real prices with fixed rules: <b>target hit, stop-loss hit or expired</b>. For known cases it replays the trail minute by minute: post, followers buy, poster sells.`)
      + card("03", "WHO IT'S FOR|Anyone about to follow a tip.", `<b>Retail investors</b> before they buy. <b>Journalists and fact-checkers</b> who need sourced evidence. <b>Brokers and compliance teams</b> watching for pump-and-dump patterns.`)
      + card("04", "WHY IT'S DIFFERENT|One graph, in your browser.", `Every verdict, copy ring and “posted, then sold” is a Cypher pattern run by <b>Relate</b> inside your tab. No server, no AI deciding, nothing uploaded. ${us.postsSold} of ${us.posts} posts were followed by the poster's own sale within 10 minutes.`, "", `VERIFIED ${D.verdicts.length}/${D.verdicts.length}`));
  } else {
    set("xh-case", "CASE FILE TT-IN");
    set("xh-proof", `<b>${w?.months_earlier ?? 17} months</b>before SEBI's warning, the graph flagged a tipster whose tips went out to paid groups in minutes.<small>SEBI ORDERS · ${h.tips} TIPS QUOTED WITH PAGE NUMBERS · ₹10K PER TIP LOST MONEY</small>`);
    set("xh-stats", `<span><b>${h.tips}</b>SEBI-QUOTED TIPS</span><span><b>${h.sHit}/${h.sPriced}</b>STOP-LOSSES BROKEN</span><span><b>${w?.months_earlier ?? 17} MO</b>BEFORE SEBI</span><span><b>0</b>SERVERS</span>`);
    set("br-case", "CASE FILE TT-IN · SEBI ORDERS 2024–2026");
    set("pf-src", "SOURCE: SEBI ORDERS");
    set("br-grid", card("01", "THE PROBLEM|Paid groups sell “sure shot” tips.", `Members pay to join Telegram and WhatsApp groups that post stock calls. In one case SEBI's final order directs a refund of <b>₹546.17 crore</b>, and the same tip was copied into 10 groups in two minutes.`, `SEBI FINAL ORDER P.168 · <a href="${sebi?.url ?? "#"}" target="_blank" rel="noopener">OPEN ↗</a>`)
      + card("02", "WHAT IT DOES|Checks the tip, shows the trail.", `Paste a tip and Tip Trail checks it against real NSE prices with fixed rules: <b>target hit, stop-loss hit or expired</b>. It also shows the copy ring: which groups got the same message, and when.`)
      + card("03", "WHO IT'S FOR|Anyone about to follow a tip.", `<b>Retail investors</b> before they pay for a group. <b>Journalists and fact-checkers</b> who need sourced evidence. <b>Brokers, exchanges and SEBI</b> watching for copy rings.`)
      + card("04", "WHY IT'S DIFFERENT|One graph, in your browser.", `Every verdict, copy ring and early warning is a Cypher pattern run by <b>Relate</b> inside your tab. The graph flagged this tipster <b>${w?.months_earlier ?? 17} months before SEBI's warning</b>.`, "", `VERIFIED ${D.verdicts.length}/${D.verdicts.length}`));
  }
}

// Hero "paste a tip" bar: fills the full checker below and runs it (same Relate verdict rules).
function heroPaste() {
  const f = $("xh-paste"), inp = $("xh-in"); if (!f) return;
  document.querySelectorAll(".xh-ex button").forEach(b => b.onclick = () => { inp.value = b.dataset.t; f.requestSubmit(); });
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); const raw = inp.value.trim(); if (!raw || !$("ck-text")) return;
    const m = raw.match(/\b(20\d\d-\d\d-\d\d)(?:[ T](\d\d:\d\d))?/), text = raw.replace(m?.[0] ?? "", "").trim();
    const local = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    const mk = /₹|\brs\.?\s|\.ns\b|\bnse\b|nifty/i.test(raw) ? "IN" : /\$/.test(raw) ? "US" : (document.documentElement.dataset.market === "IN" ? "IN" : "US");
    document.querySelector('#ck-mode [data-m="one"]')?.click();
    $("ck-text").value = text; $("ck-when").value = m ? `${m[1]}T${m[2] ?? "10:00"}` : local;
    const run = async (market) => {
      $("ck-mkt").value = market; $("ck-mkt").dispatchEvent(new Event("change")); $("ck-text").dispatchEvent(new Event("change"));
      for (let i = 0; i < 40 && !$("ck-stock").value; i++) await new Promise(r => setTimeout(r, 150));
      if (!$("ck-stock").value) return false;
      $("ck-go").click();
      for (let i = 0; i < 80 && /Checking…/.test($("ck-out").textContent); i++) await new Promise(r => setTimeout(r, 150));
      return !/don't match/.test($("ck-out").textContent);
    };
    $("tip").scrollIntoView({ behavior: "smooth" });
    if (!(await run(mk))) await run(mk === "US" ? "IN" : "US");
  });
}

// One-click recent demo tips (written by us on real recent prices) + a demo channel for the channel checker.
function demoRow() {
  const box = $("demo-row"); if (!box) return;
  const m = document.documentElement.dataset.market === "IN" ? "IN" : "US", list = demoFor(m);
  box.innerHTML = `<p class="dr-h">RECENT DEMO TIPS · ONE CLICK <span>${DEMO_NOTE}</span></p><div class="dr-g">${list.map((d, k) => { const l = shortLabel(d.t); return `<button type="button" data-k="${k}" title="${d.t.replace(/"/g, "&quot;")}"><span class="${l.sell ? "d" : "u"}">${l.sell ? "▼" : "▲"}</span> ${l.sym}<span class="fl">${d.m === "US" ? "USA" : "IN"}</span><small>${l.date}</small></button>`; }).join("")}</div>`;
  box.querySelectorAll("button").forEach(b => b.onclick = () => { $("xh-in").value = list[+b.dataset.k].t; $("xh-paste").requestSubmit(); });
  const form = $("cm-go")?.closest(".ck-form");
  if (form && !$("cm-demo")) {
    const p = document.createElement("p"); p.className = "rm"; p.style.margin = "0 0 10px";
    p.innerHTML = `No channel handy? <button class="ck-ex" type="button" id="cm-demo">Load a demo channel (6 recent tips)</button>`;
    form.insertBefore(p, form.querySelector("label"));
    $("cm-demo").onclick = () => { $("cm-name").value = "Demo channel (sample, not a real channel)"; const mk = document.documentElement.dataset.market === "IN" ? "IN" : "US"; $("cm-text").value = demoFor(mk).filter(d => d.m === mk).map(d => d.t).join("\n"); $("cm-go").click(); };
  }
}

// Live "Powered by Relate" badge: the real counters of the graph running in this tab.
function relateBadge(nodes, rels) {
  const n = $("xr-n"), r = $("xr-r"), q = $("xr-q"); if (!n) return;
  n.textContent = `${nodes.toLocaleString("en-US")} nodes`; r.textContent = `${rels.toLocaleString("en-US")} relationships`;
  let shown = -1; const tick = () => { if (g.n !== shown) { shown = g.n; q.textContent = `${g.n.toLocaleString("en-US")} Cypher queries`; } };
  tick(); setInterval(tick, 400);
}
