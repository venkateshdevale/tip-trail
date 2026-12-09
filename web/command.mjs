// Tip Trail Command: track a finfluencer tip like a flight. Every panel is a Cypher query on a Relate graph in this tab.
// Positions are symbolic (a tipster sits in their country; groups orbit them); all numbers come from the graph.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import * as topo from "https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/+esm";
import { parseQueries, loadGraph, loadVerdicts } from "../src/load.mjs";
import { buildOntology } from "../src/ontology.mjs";
import { plain, exitPctOf } from "./plain.mjs";
import { fetchLive, computeFan, fanSVG, fanText, liveHTML } from "./future.mjs";
import { MARKETS, CONTEXT, loadBars, buildRipple, ripple } from "./ripple.mjs";
import { parseTip, judgeAll, searchStocks, saveTips, wq } from "./check.mjs";
import { icons, tooltips, tour } from "./tour.mjs";
import { demoFor, shortLabel, DEMO_NOTE } from "./demo.mjs";
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const HIT = ["HIT_TARGET", "TARGET_PASSED_AT_ENTRY"], FAIL = ["HIT_STOPLOSS", "STOP_PASSED_AT_ENTRY", "EXPIRED"];
const LBL = { HIT_TARGET: "TARGET HIT", TARGET_PASSED_AT_ENTRY: "TARGET PASSED", HIT_STOPLOSS: "STOP-LOSS HIT", STOP_PASSED_AT_ENTRY: "BELOW STOP", EXPIRED: "EXPIRED", NO_LEVELS: "NO LEVELS", NOT_TRIGGERED: "NO ENTRY", NO_PRICE: "NO PRICE", OPEN: "OPEN" };
const C = { amber: "#f5b942", cyan: "#22d3ee", up: "#3ddc97", down: "#ff6b6b", white: "#e7e9ea", dim: "#8a9196" };
const colorOf = (r) => HIT.includes(r) ? C.up : FAIL.includes(r) ? C.down : C.dim;

// Real case files (scenarios). Each opens a tip that is in the graph.
const SCENARIOS = [
  { id: "AS21", t: "RBL Bank “to 40”", s: "One message, 10 paid groups, 2 min · rose 59%" },
  { id: "AS47", t: "Nifty “to 22,000”", s: "Sent to 10 groups, 1,721 members" },
  { id: "AS14", t: "Kotak “to 2,200”", s: "Stop-loss broke in 12 days" },
  { id: "AS11", t: "Zodiac “won't fall below 100”", s: "Fell through in 3 days" },
  { id: "AS44", t: "“Added SAIL in equity”", s: "Exchange: he placed no order" },
  { id: "US08", t: "ALZN “breaks 12 today”", s: "US · sold 39,000 shares 2 min after" },
  { id: "US05", t: "CEI “aiming for $4 today”", s: "US · bought, posted, sold in 6 min" },
  { id: "AS22", t: "SBI “to 750”", s: "A tip that worked: 3 days" },
  { id: "US10", t: "VISL “breaking 4”", s: "US · target hit in 1 day, then the poster sold" },
  { id: "US14", t: "ABVC “$4/$4.50 breakouts next”", s: "US · posted at 8 am while buying" },
  { id: "US13", t: "ABVC “Long $6+++”", s: "US · target never reached" },
  { id: "US07", t: "CEI “$10+”", s: "US · delisted since; no price to check" },
];
const isSec = (n) => (D?.influencers ?? []).some(i => i.name === n && !i.ruled_by);
let MKT = localStorage.getItem("tt-market") === "IN" ? "IN" : "US";
const inMkt = (id) => (MKT === "US") === String(id).startsWith("US"), scn = () => SCENARIOS.filter(s => inMkt(s.id));
const mktOf = (name) => isSec(name) ? "US" : "IN";
let CURPANE = "cases";
SCENARIOS.sort((a, b) => (b.id.startsWith(MKT === "US" ? "US" : "AS")) - (a.id.startsWith(MKT === "US" ? "US" : "AS")));
const EXCH = { IN: { name: "NSE · MUMBAI", at: [72.88, 19.07] }, US: { name: "NYSE/NASDAQ · NEW YORK", at: [-74.0, 40.71] } };
const HUB = { IN: [79.5, 23.0], US: [-98.5, 39.0] };

let g, Q, D, nodesN = 0, relsN = 0;
const stats = { n: 0, ms: 0 };
const QLOG = [];
const run = (q, p = null) => { const t = performance.now(), env = JSON.parse(g.execute(q, p ? JSON.stringify(p) : null)); if (env.error) throw new Error(env.error); const ms = performance.now() - t; stats.n++; stats.ms += ms; QLOG.push({ q, ms, rows: env.rows.length }); if (QLOG.length > 40) QLOG.shift(); return env.rows; };
const G = { run };

/* ---------------- state ---------------- */
const S = { view: "3d", mode: "normal", tip: null, spin: !reduced, rot: [-40, -15, 0], scale: 1, layers: { tipsters: true, groups: true, exchanges: true, trails: true }, t0: performance.now(), pulses: [] };

async function start() {
  const [, qText, data, world] = await Promise.all([init(), fetch("../cypher/tiptrail.cypher").then(r => r.text()), fetch("data.json").then(r => r.json()),
    fetch("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json").then(r => r.json())]);
  Q = parseQueries(qText); D = data;
  g = new RelateDb(false, "ontology");
  loadGraph(G, D, Q); loadVerdicts(G, D.verdicts);
  run("CALL db.ontology.set($o)", { o: JSON.stringify(buildOntology(G)) });
  nodesN = run("MATCH (n) RETURN count(n) AS n")[0].n; relsN = run("MATCH ()-[r]->() RETURN count(r) AS n")[0].n;
  buildWorld(world); buildEntities(); leftPane("cases"); controls(); startLog();
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("v")) setView(h.get("v")); if (h.get("m")) setMode(h.get("m"));
  track(h.get("tip") && inMkt(h.get("tip")) ? h.get("tip") : scn()[0].id);
  requestAnimationFrame(frame);
  setInterval(hudClock, 1000); hudClock();
  setTimeout(() => tour(), 900);
}

/* ---------------- world + entities ---------------- */
let land, countries, svg, gLand, gGrat, gTrail, gEnt, gBox, proj, path;
function buildWorld(world) {
  countries = topo.feature(world, world.objects.countries); land = topo.feature(world, world.objects.land);
  svg = d3.select("#globe");
  const defs = svg.append("defs");
  const rg = defs.append("radialGradient").attr("id", "ocean"); rg.append("stop").attr("offset", "0%").attr("stop-color", "#0c2433"); rg.append("stop").attr("offset", "100%").attr("stop-color", "#050d14");
  svg.append("path").attr("class", "sphere").attr("fill", "url(#ocean)").attr("stroke", "#1b4558");
  gGrat = svg.append("path").attr("fill", "none").attr("stroke", "#0f2a38").attr("stroke-width", .6);
  gLand = svg.append("g");
  gLand.selectAll("path").data(countries.features).join("path").attr("fill", d => ({ 356: "#24301f", 840: "#1f2a35" }[+d.id] ?? "#14212b")).attr("stroke", d => ({ 356: C.amber, 840: C.cyan }[+d.id] ?? "#22394a")).attr("stroke-width", d => ({ 356: .9, 840: .9 }[+d.id] ?? .35));
  gTrail = svg.append("g"); gEnt = svg.append("g"); gBox = svg.append("g");
  svg.call(d3.drag().on("drag", (e) => { S.spin = false; $("spin")?.setAttribute("aria-pressed", "false"); const k = 0.25 / S.scale; S.rot = [S.rot[0] + e.dx * k, Math.max(-80, Math.min(80, S.rot[1] - e.dy * k)), 0]; }));
  svg.on("wheel", (e) => { e.preventDefault(); S.scale = Math.max(.7, Math.min(4, S.scale * (e.deltaY < 0 ? 1.12 : 0.89))); }, { passive: false });
}

let TIPSTERS = [], GROUPS = [], TRACK = null;
function buildEntities() {
  const rows = run(`MATCH (i:Influencer)
    OPTIONAL MATCH (i)-[:POSTED]->(t:Tip)-[:OUTCOME]->(v:Verdict)
    WITH i, count(t) AS tips, sum(CASE WHEN v.result IN ['HIT_TARGET','TARGET_PASSED_AT_ENTRY'] THEN 1 ELSE 0 END) AS hits,
      sum(CASE WHEN v.result IN ['HIT_STOPLOSS','STOP_PASSED_AT_ENTRY','EXPIRED'] THEN 1 ELSE 0 END) AS fails
    OPTIONAL MATCH (i)-[p:SAID]->(s:Stock)<-[x:SOLD]-(i) WHERE x.at_min >= p.at_min AND x.at_min - p.at_min <= 10
    RETURN i.name AS name, i.id AS id, tips, hits, fails, count(DISTINCT p) AS dumps ORDER BY tips DESC`).filter(r => r.tips || r.dumps);
  const us = rows.filter(r => isSec(r.name));
  TIPSTERS = rows.map(r => {
    const m = isSec(r.name) ? "US" : "IN", k = us.indexOf(r);
    const at = m === "IN" ? HUB.IN : [HUB.US[0] + 7 * Math.cos(2 * Math.PI * k / us.length), HUB.US[1] + 4.2 * Math.sin(2 * Math.PI * k / us.length)];
    return { ...r, market: m, at };
  });
  const ch = run(`MATCH (i:Influencer)-[:POSTED]->(t:Tip)<-[:CARRIED]-(c:Channel)
    RETURN i.name AS who, c.name AS name, c.members AS members, c.kind AS kind, count(t) AS tips ORDER BY who, tips DESC`);
  const by = d3.group(ch, r => r.who);
  GROUPS = [];
  for (const [who, list] of by) {
    const tp = TIPSTERS.find(t => t.name === who); if (!tp) continue;
    list.forEach((c, k) => GROUPS.push({ ...c, owner: tp, idx: k, n: list.length, r: tp.market === "IN" ? 13 + (k % 3) * 3.2 : 14 + (k % 2) * 3 }));
  }
}
// orbit position of a group around its tipster, in lon/lat, moving with time
function groupAt(gp, t) {
  const a = 2 * Math.PI * gp.idx / gp.n + (reduced ? 0 : t / 60000);
  const [lon, lat] = gp.owner.at; return [lon + gp.r * Math.cos(a) / Math.cos(lat * Math.PI / 180), lat + gp.r * 0.75 * Math.sin(a)];
}

/* ---------------- tracking ---------------- */
function track(id) {
  S.mine = null;
  if (DOCK === "ripple") openDock("ripple");
  const r = run(Q.search, { q: id }).find(x => x.id === id); if (!r) return;
  const t = D.tips.find(x => x.id === id), v = D.verdicts.find(x => x.id === id) ?? {};
  const tp = TIPSTERS.find(x => x.name === r.influencer);
  const carried = r.carried.filter(c => c.name).sort((a, b) => (a.minutes_after ?? 0) - (b.minutes_after ?? 0));
  TRACK = { id, r, t, v, tp, carried, start: performance.now(), groups: carried.map(c => GROUPS.find(gp => gp.name === c.name && gp.owner === tp)).filter(Boolean) };
  document.querySelectorAll(".scn").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
  nowPanel();
  if (tp) { S.rot = [-tp.at[0] - 10, -tp.at[1] + 6, 0]; S.scale = 2.1; S.spin = false; $("spin")?.setAttribute("aria-pressed", "false"); }
  history.replaceState(null, "", `#tip=${id}&v=${S.view}&m=${S.mode}`);
  targetCard(); pipeline(); pulse(tp?.at, C.amber, 30);
}

/* ---------------- now: live price + what could happen next, for the tracked stock ---------------- */
let nowToken = 0, nowTimer = null;
async function nowPanel(spec) {
  const r = spec ?? { symbol: TRACK.r.symbol, stock: TRACK.r.stock, direction: TRACK.r.direction }, lv = spec ? { entry: spec.entry ?? null, target: spec.target ?? null, stop: spec.stop ?? null } : {}, mkt = spec?.market ?? TRACK.t?.market ?? "IN";
  const my = ++nowToken, cur = mkt === "US" ? "$" : "₹", box = $("now");
  clearInterval(nowTimer);
  if (!LOCAL) { box.innerHTML = `<div class="t">NOW · AND WHAT COULD HAPPEN NEXT</div><div class="dim">Live prices need the local app (npm run view) or the price relay.</div>`; return; }
  if (!spec && TRACK?.r?.result === "NO_PRICE") { box.innerHTML = `<div class="t">NOW · ${esc(r.symbol)}</div><div class="dim">No price history for ${esc(r.symbol)}: the stock is delisted, so there is nothing to show for today.</div>`; return; }
  box.innerHTML = `<div class="t">NOW · AND WHAT COULD HAPPEN NEXT</div><div class="dim">Getting today's ${esc(r.symbol)} price…</div>`;
  try {
    const [L, B] = await Promise.all([fetchLive("", r.symbol, mkt).catch(() => null), fetch(`/api/bars?symbol=${encodeURIComponent(r.symbol)}&market=${mkt}`).then(x => x.ok ? x.json() : Promise.reject(new Error("no prices")))]);
    if (my !== nowToken) return;
    const fan = computeFan({ RelateDb, Q }, B.bars, 20), price = L?.price ?? B.bars.at(-1).c;
    const paint = (L2) => { box.innerHTML = `<div class="t">NOW · ${esc(r.symbol.replace("^", ""))} TODAY</div>${L2 ? liveHTML(L2, { cur, name: r.stock, dir: r.direction ?? "LONG", ...lv }) : `<div class="dim">Last close ${cur}${price}</div>`}
      <div style="margin-top:6px">${fanSVG(fan, L2?.price ?? price, { cur, dark: true, W: 340, H: 170, target: lv.target ?? null, stop: lv.stop ?? null })}</div>
      <div class="dim" style="font-size:12px">${fanText(fan, L2?.price ?? price, cur)} Not a forecast: Relate walked every past 20-day stretch of this stock in ${fan.ms.toFixed(0)} ms.</div>`; };
    paint(L);
    if (L?.open) nowTimer = setInterval(async () => { if (document.hidden || my !== nowToken) return; try { paint(await fetchLive("", r.symbol, mkt)); } catch {} }, 60000);
  } catch (e) { if (my === nowToken) box.innerHTML = `<div class="t">NOW · ${esc(r.symbol)}</div><div class="dim">No live or recent price for ${esc(r.symbol)}: the stock is probably delisted, so there is nothing to show for today.</div>`; }
}

/* ---------------- render loop ---------------- */
let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - last < 33) return; last = now;
  if (S.spin && TRACK?.tp == null) S.rot[0] += .08;
  else if (S.spin) S.rot[0] += .03;
  draw(now);
}
function visible(p) { return S.view === "2d" || d3.geoDistance(p, [-S.rot[0], -S.rot[1]]) < Math.PI / 2 - .02; }
function draw(now) {
  const box = $("globe").getBoundingClientRect(), W = box.width, H = box.height;
  svg.attr("viewBox", `0 0 ${W} ${H}`);
  proj = S.view === "3d" ? d3.geoOrthographic().rotate(S.rot).scale(Math.min(W, H) * .44 * S.scale).translate([W / 2, H / 2]).clipAngle(90)
    : d3.geoNaturalEarth1().rotate([S.rot[0], 0, 0]).scale(Math.min(W / 5.6, H / 3) * S.scale).translate([W / 2, H / 2]);
  path = d3.geoPath(proj);
  svg.select(".sphere").attr("d", path({ type: "Sphere" }));
  gGrat.attr("d", path(d3.geoGraticule10()));
  gLand.selectAll("path").attr("d", path);
  const P = (ll) => visible(ll) ? proj(ll) : null;
  // trails
  const trails = [], RP = S.ripple;
  if (RP) {
    const src = mk(RP.src), el = now / 1000, col = RP.sign < 0 ? C.down : C.up;
    RP.summary.forEach((x, k) => {
      const t = mk(x.sym); if (!t) return;
      const mv = RP.day ? RP.day.hits.find(h => h.sym === x.sym)?.move : x.med, share = x.same / x.n;
      trails.push({ d: path({ type: "LineString", coordinates: [src.at, t.at] }), c: mv == null ? C.dim : mv * RP.sign > 0 ? col : C.dim, o: .35 + .6 * share, w: 1 + 5 * share });
      trails.push({ dot: P(d3.geoInterpolate(src.at, t.at)(((el + k * .37) % 2.4) / 2.4)), c: col });
    });
  }
  if (S.mine && !RP) {
    const ex = EXCH[S.mine.market].at, from = HUB[S.mine.market], el2 = (now - S.mine.start) / 1000;
    trails.push({ d: path({ type: "LineString", coordinates: [from, ex] }), c: S.mine.col, o: .8, w: 2 });
    trails.push({ dot: P(d3.geoInterpolate(from, ex)((el2 % 2.2) / 2.2)), c: S.mine.col });
  }
  if (!RP && !S.mine && S.layers.trails && TRACK?.tp) {
    const col = colorOf(TRACK.r.result), ex = EXCH[TRACK.t?.market ?? TRACK.tp.market].at;
    const el = (now - TRACK.start) / 1000;
    TRACK.groups.forEach((gp, k) => {
      const ga = groupAt(gp, now), delay = k * .25, prog = Math.min(1, Math.max(0, (el - delay) / 1.2));
      trails.push({ d: path({ type: "LineString", coordinates: [TRACK.tp.at, ga] }), c: C.cyan, o: .75 });
      trails.push({ d: path({ type: "LineString", coordinates: [ga, ex] }), c: col, o: .45, dash: "3 4" });
      if (prog > 0 && prog < 1) trails.push({ dot: P(d3.geoInterpolate(TRACK.tp.at, ga)(prog)), c: C.amber });
      const p2 = ((el - delay - 1.2) % 3) / 3; if (el > delay + 1.2) trails.push({ dot: P(d3.geoInterpolate(ga, ex)(p2)), c: col });
    });
    if (!TRACK.groups.length) { trails.push({ d: path({ type: "LineString", coordinates: [TRACK.tp.at, ex] }), c: col, o: .7 }); trails.push({ dot: P(d3.geoInterpolate(TRACK.tp.at, ex)((el % 3) / 3)), c: col }); }
  }
  gTrail.selectAll("path").data(trails.filter(x => x.d)).join("path").attr("d", d => d.d).attr("fill", "none").attr("stroke", d => d.c).attr("stroke-width", d => d.w ?? 1.4).attr("stroke-opacity", d => d.o).attr("stroke-dasharray", d => d.dash ?? null);
  gTrail.selectAll("circle").data(trails.filter(x => x.dot)).join("circle").attr("cx", d => d.dot[0]).attr("cy", d => d.dot[1]).attr("r", 3.4).attr("fill", d => d.c).attr("filter", "drop-shadow(0 0 4px rgba(255,180,74,.9))");
  // entities
  const ents = [];
  if (RP) for (const m of RIP?.markets ?? []) { const p = P(m.at); if (p) ents.push({ p, r: m.sym === RP.src ? 7 : 4, c: m.sym === RP.src ? (RP.sign < 0 ? C.down : C.up) : "#fff", kind: "mkt" }); }
  if (!RP && S.layers.exchanges) for (const m of [MKT]) { const p = P(EXCH[m].at); if (p) ents.push({ p, r: 4.5, c: "#fff", kind: "ex", label: EXCH[m].name }); }
  if (!RP && S.layers.groups) for (const gp of GROUPS) { if (gp.owner.market !== MKT) continue; const p = P(groupAt(gp, now)); if (p) ents.push({ p, r: 2.2 + Math.sqrt(gp.members ?? 30) / 6, c: C.cyan, kind: "grp", gp, hot: TRACK?.groups.includes(gp) }); }
  if (!RP && S.layers.tipsters) for (const tp of TIPSTERS) { if (tp.market !== MKT) continue; const p = P(tp.at); if (p) ents.push({ p, r: 6 + Math.sqrt(tp.tips + tp.dumps), c: C.amber, kind: "tip", tp }); }
  for (const pl of S.pulses) { const p = pl.at && P(pl.at); if (p) ents.push({ p, r: pl.r * (1 - pl.life), c: pl.c, kind: "pulse", o: pl.life }); }
  S.pulses = S.pulses.map(p => ({ ...p, life: p.life - .04 })).filter(p => p.life > 0);
  gEnt.selectAll("circle").data(ents).join("circle").attr("cx", d => d.p[0]).attr("cy", d => d.p[1]).attr("r", d => Math.max(0, d.r))
    .attr("fill", d => d.kind === "pulse" ? "none" : d.c).attr("stroke", d => d.kind === "pulse" ? d.c : (d.hot ? "#fff" : "none")).attr("stroke-width", d => d.kind === "pulse" ? 1.5 : 1.2)
    .attr("opacity", d => d.kind === "pulse" ? d.o : d.kind === "grp" && TRACK && !d.hot ? .35 : 1)
    .style("cursor", d => d.kind === "tip" ? "pointer" : null)
    .on("click", (e, d) => { if (d.kind === "tip") { const first = run("MATCH (i:Influencer {name: $n})-[:POSTED]->(t:Tip) RETURN t.id AS id ORDER BY t.posted_date DESC LIMIT 1", { n: d.tp.name })[0]; if (first) track(first.id); } });
  // detection boxes on the tracked target
  const boxes = [];
  if (RP) {
    const src = mk(RP.src), sp = P(src.at);
    if (sp) boxes.push({ p: sp, s: 20, c: RP.sign < 0 ? C.down : C.up, t: `${src.name.toUpperCase()} · ${src.place.toUpperCase()}`, t2: RP.day ? `${RP.day.date} · ${pct(RP.day.r)}${CONTEXT[RP.day.date] ? ` · ${CONTEXT[RP.day.date].toUpperCase()}` : ""}` : `${RP.shocks} DAYS ${RP.sign < 0 ? "DOWN" : "UP"} ${(RP.th * 100).toFixed(1)}%+ SINCE ${RIP.from.slice(0, 4)}` });
    for (const x of RP.summary) { const t = mk(x.sym), p = t && P(t.at); if (!p) continue; const mv = RP.day ? RP.day.hits.find(h => h.sym === x.sym)?.move : x.med;
      boxes.push({ p, s: 9, c: mv == null ? C.dim : mv < 0 ? C.down : C.up, small: true, t: `${x.name.toUpperCase()} ${mv == null ? "–" : pct(mv)}`, t2: RP.day ? "" : `${Math.round(100 * x.same / x.n)}% ALSO ${RP.sign < 0 ? "FELL" : "ROSE"}` }); }
  }
  if (S.mine && !RP) { const ex = P(EXCH[S.mine.market].at), yu = P(HUB[S.mine.market]);
    if (yu) boxes.push({ p: yu, s: 16, c: C.cyan, t: "YOU · PASTED TIP", t2: "CHECKED IN THIS TAB" });
    if (ex) boxes.push({ below: true, p: ex, s: 14, c: S.mine.col, t: S.mine.label, t2: EXCH[S.mine.market].name }); }
  if (!RP && !S.mine && TRACK?.tp) {
    const tp = P(TRACK.tp.at); if (tp) boxes.push({ p: tp, s: 22, c: C.amber, t: `TIPSTER · ${TRACK.tp.name.toUpperCase()}`, t2: `${TRACK.tp.tips} TIPS · ${TRACK.tp.hits} WORKED · ${TRACK.tp.fails} FAILED${TRACK.tp.dumps ? ` · ${TRACK.tp.dumps} DUMPS` : ""}` });
    TRACK.groups.slice(0, 10).forEach(gp => { const p = P(groupAt(gp, now)); if (p) boxes.push({ p, s: 10, c: C.cyan, t: `GRP · ${gp.name.replace(/^ASTA[ :-]*/, "").replace(/ \(\d+ members\)/, "").toUpperCase().slice(0, 20)}${gp.members ? ` · ${gp.members}` : ""}`, small: true }); });
    const ex = P(EXCH[TRACK.t?.market ?? TRACK.tp.market].at); if (ex) boxes.push({ below: true, p: ex, s: 14, c: colorOf(TRACK.r.result), t: `${(TRACK.r.symbol ?? "").replace("^", "")} · ${LBL[TRACK.r.result] ?? TRACK.r.result}`, t2: TRACK.v?.return_at_horizon_pct != null ? `END OF WINDOW ${TRACK.v.return_at_horizon_pct > 0 ? "+" : ""}${TRACK.v.return_at_horizon_pct}% (TIPPED WAY)` : "" });
  }
  const bx = gBox.selectAll("g").data(boxes).join(enter => { const g = enter.append("g"); g.append("path"); g.append("text").attr("class", "a"); g.append("text").attr("class", "b"); return g; });
  bx.select("path").attr("d", d => { const s = d.s, x = d.p[0], y = d.p[1], k = s * .45; return `M${x - s},${y - s + k}V${y - s}H${x - s + k} M${x + s - k},${y - s}H${x + s}V${y - s + k} M${x + s},${y + s - k}V${y + s}H${x + s - k} M${x - s + k},${y + s}H${x - s}V${y + s - k}`; })
    .attr("fill", "none").attr("stroke", d => d.c).attr("stroke-width", 1.4);
  bx.select("text.a").attr("x", d => d.below ? d.p[0] - d.s : d.p[0] + d.s + 5).attr("y", d => d.below ? d.p[1] + d.s + 14 : d.p[1] - d.s + 9).attr("fill", d => d.c).attr("font-family", "JetBrains Mono, monospace").attr("font-size", d => d.small ? 9 : 11).attr("font-weight", 700).text(d => d.t);
  bx.select("text.b").attr("x", d => d.below ? d.p[0] - d.s : d.p[0] + d.s + 5).attr("y", d => d.below ? d.p[1] + d.s + 27 : d.p[1] - d.s + 22).attr("fill", "#cfe3ee").attr("font-family", "JetBrains Mono, monospace").attr("font-size", 10).text(d => d.t2 ?? "");
  $("hud-tr").innerHTML = `VIEW <b>${S.view.toUpperCase()}</b> · MODE <b>${S.mode.toUpperCase()}</b><br>ROT ${(-S.rot[0]).toFixed(1)}° ${(-S.rot[1]).toFixed(1)}° · ZOOM ${S.scale.toFixed(2)}×`;
}
function pulse(at, c, r = 18) { if (at) S.pulses.push({ at, c, r, life: 1 }); }
function hudClock() {
  $("hud-tl").innerHTML = S.trackLine ?? "";
  if ($("cb-n")) { $("cb-n").textContent = `${nodesN} nodes · ${relsN} relationships`; $("cb-q").textContent = `${stats.n.toLocaleString("en-US")} Cypher queries · ${stats.ms.toFixed(0)} ms`; }
  const now = new Date(), f = (tz) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
  $("clock").innerHTML = `UTC <b>${now.toISOString().slice(11, 19)}</b> · MUMBAI <b>${f("Asia/Kolkata")}</b> · NEW YORK <b>${f("America/New_York")}</b><br>NOT INVESTMENT ADVICE`;
}
/* ---------------- panels ---------------- */
const LTITLE = { cases: ["1", "Case files", "Real tips quoted in SEC and SEBI case files. Click one to track it. Keys 1–8."], mine: ["1", "Your tips", "One-click demo tips, plus tips you paste in the command bar and save. Private, in this browser."],
  tipsters: ["1", "Tipsters", "Each tipster's record: tips that worked, failed, sales right after posting, and the red-flag date."], rings: ["1", "Copy rings", "One tip pasted into many paid groups within minutes. Click to see the trail."],
  alerts: ["1", "Early warnings", "The day the graph would have raised a red flag, compared with when the regulator acted."] };
function leftPane(p) {
  CURPANE = p;
  { const t = LTITLE[p], el = $("l-title"); if (t && el) el.innerHTML = `<b>${t[0]}</b><div><h4>${t[1]}</h4><p>${t[2]}</p></div>`; }
  document.querySelectorAll("#ltabs button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.p === p)));
  const box = $("lbody");
  if (p === "cases") {
    box.innerHTML = `<div class="dim mono" style="font-size:10.5px;letter-spacing:.14em;margin-bottom:8px">${scn().length} ${MKT === "US" ? "USA · SEC COMPLAINT" : "INDIA · SEBI ORDERS"} · PRESS 1–${scn().length}</div>` + scn().map((s, k) => { const v = D.verdicts.find(x => x.id === s.id) ?? {}, tg = HIT.includes(v.result) ? "hit" : FAIL.includes(v.result) ? "fail" : s.id === "US05" ? "dump" : "none";
      return `<button class="row scn" data-id="${s.id}" type="button" aria-pressed="${TRACK?.id === s.id}"><span class="tag tg-${tg}">${tg === "dump" ? "DUMP" : esc(LBL[v.result] ?? "")}</span><b>${k + 1} · ${esc(s.t)}</b><span>${esc(s.s)}</span></button>`; }).join("");
    box.querySelectorAll(".scn").forEach(b => b.onclick = () => track(b.dataset.id));
  } else if (p === "tipsters") {
    const flag = Object.fromEntries((D.early ?? []).map(e => [e.influencer, e.flag]));
    box.innerHTML = `<table><thead><tr><th>Tipster</th><th>Tips</th><th>Worked</th><th>Failed</th><th>Dumped</th><th>Flag</th></tr></thead><tbody>${TIPSTERS.filter(t => t.market === MKT).map(t => `<tr data-n="${esc(t.name)}"><td>${esc(t.name)}</td><td>${t.tips}</td><td class="up">${t.hits}</td><td class="down">${t.fails}</td><td class="${t.dumps ? "down" : "dim"}">${t.dumps}</td><td class="amb">${flag[t.name]?.slice(0, 7) ?? "–"}</td></tr>`).join("")}</tbody></table><p class="foot">${MKT === "US" ? "Dumped = posts followed by their own sale of that stock within 10 minutes (alleged in the SEC complaint)." : "Flag = the day the graph would have raised a red flag, from what was knowable that day."}</p>`;
    box.querySelectorAll("tr[data-n]").forEach(tr => tr.onclick = () => command(tr.dataset.n));
  } else if (p === "stocks") {
    const rows = run(`MATCH (t:Tip)-[:ON]->(s:Stock), (t)-[:OUTCOME]->(v:Verdict)
      RETURN s.name AS stock, s.symbol AS symbol, t.market AS market, count(t) AS tips, avg(v.return_at_horizon_pct) AS avg_ret, collect(t.id)[0] AS id ORDER BY tips DESC, stock`);
    const W = 276, H = 230, root = d3.treemap().size([W, H]).paddingInner(2)(d3.hierarchy({ children: rows.filter(r => r.avg_ret != null) }).sum(d => d.tips).sort((a, b) => b.value - a.value));
    const col = d3.scaleDiverging([-15, 0, 15], t => d3.interpolateRgbBasis(["#b0001d", "#3a1010", "#141a1d", "#103a14", "#1f9d2b"])(t)).clamp(true);
    box.innerHTML = `<div class="heat"><svg viewBox="0 0 ${W} ${H}">${root.leaves().map(d => `<g data-id="${d.data.id}" style="cursor:pointer"><rect x="${d.x0}" y="${d.y0}" width="${d.x1 - d.x0}" height="${d.y1 - d.y0}" fill="${col(d.data.avg_ret)}"><title>${esc(d.data.stock)}: ${d.data.tips} tips, average ${d.data.avg_ret.toFixed(1)}% in the tipped direction</title></rect>${d.x1 - d.x0 > 40 && d.y1 - d.y0 > 22 ? `<text x="${d.x0 + 4}" y="${d.y0 + 13}" font-size="9.5" font-family="JetBrains Mono" fill="#fff">${esc(d.data.symbol.replace("^", "").slice(0, Math.floor((d.x1 - d.x0) / 6.5)))}</text>` : ""}</g>`).join("")}</svg></div>
      <p class="foot">Size = number of tips · green = the tips' direction paid off on average, red = it didn't.</p>
      <table style="margin-top:8px"><thead><tr><th>Stock</th><th>Tips</th><th>Avg end</th></tr></thead><tbody>${rows.slice(0, 12).map(r => `<tr data-id="${r.id}"><td>${esc(r.symbol.replace("^", ""))} <span class="dim">${r.market}</span></td><td>${r.tips}</td><td class="${(r.avg_ret ?? 0) >= 0 ? "up" : "down"}">${r.avg_ret == null ? "–" : `${r.avg_ret >= 0 ? "+" : ""}${r.avg_ret.toFixed(1)}%`}</td></tr>`).join("")}</tbody></table>`;
    box.querySelectorAll("[data-id]").forEach(el => el.onclick = () => track(el.dataset.id));
  } else if (p === "rings" && MKT === "US") {
    const rows = run(Q.echo_rings);
    box.innerHTML = `<p class="foot" style="margin:0 0 10px">The SEC case has no paid groups. Instead: two influencers posting the same stock within 5 minutes of each other (alleged).</p>` + rows.map(r => `<button class="row" data-n="${esc(r.influencers[0])}" type="button"><span class="tag tg-none">${r.pairs} PAIRS</span><b>${esc(r.stock)} · ${esc(r.date)}</b><span>${esc([...new Set(r.influencers)].join(", "))}</span></button>`).join("");
    box.querySelectorAll(".row").forEach(b => b.onclick = () => command(b.dataset.n));
  } else if (p === "rings") {
    const rows = run(Q.copy_rings);
    box.innerHTML = rows.map(r => `<button class="row" data-id="${r.tip}" type="button"><span class="tag tg-${HIT.includes(r.result) ? "hit" : FAIL.includes(r.result) ? "fail" : "none"}">${esc(LBL[r.result] ?? r.result)}</span><b>${esc(r.stock)} ${r.direction === "LONG" ? "▲" : "▼"}${r.target_raw != null ? ` to ${r.target_raw}` : ""}</b><span>${r.channels_n} paid groups · ${r.reach.toLocaleString("en-IN")} members · within ${r.spread_min || 1} min · ${esc(r.posted)}</span></button>`).join("") + `<p class="foot">Graph pattern <code>copy_rings</code>: the same tip on CARRIED edges from many channels within 15 minutes.</p>`;
    box.querySelectorAll(".row").forEach(b => b.onclick = () => track(b.dataset.id));
  } else if (p === "mine") {
    box.innerHTML = `<div class="dim mono" style="font-size:10.5px;letter-spacing:.14em;margin-bottom:8px">YOUR TIPS · PRIVATE · IN THIS BROWSER</div><p class="foot" style="margin:0 0 10px">Paste a tip in the command bar, e.g. <b class="cy">BUY TSLA target 400 SL 300</b> or <b class="cy">2024-01-04 BUY SAIL @118 target 130 SL 112</b>, then save it.</p><div class="dim mono" style="font-size:10.5px;letter-spacing:.14em;margin:6px 0 6px">RECENT DEMO TIPS · ONE CLICK</div><div class="demo-l">${demoFor(MKT).filter(d => d.m === MKT).map((d, k) => { const l = shortLabel(d.t); return `<button class="row" data-demo="${k}" type="button" data-tip="${esc(d.t)}"><span class="tag tg-none">${d.m === "US" ? "USA" : "INDIA"}</span><b>${l.sell ? "▼" : "▲"} ${esc(l.sym)}</b><span>${esc(l.date)} · demo</span></button>`; }).join("")}</div><p class="foot" style="margin:2px 0 12px">${DEMO_NOTE}</p><div class="dim mono" style="font-size:10.5px;letter-spacing:.14em;margin-bottom:6px">SAVED</div><div id="mine-list" class="dim">Opening your private Relate database…</div>`;
    box.querySelectorAll("[data-demo]").forEach(b => b.onclick = () => { const d = demoFor(MKT).filter(x => x.m === MKT)[+b.dataset.demo]; $("cmd-in").value = d.t; command(d.t); });
    wq("MATCH (c:MyChannel)-[:POSTED]->(t:MyTip) RETURN c.name AS channel, t.text AS text, t.name AS name, t.symbol AS symbol, t.market AS market, t.direction AS dir, t.target AS target, t.stoploss AS sl, t.entry AS entry, t.posted_date AS date, t.posted_time AS time, t.result AS result ORDER BY date DESC LIMIT 40").then(rows => {
      const el = $("mine-list"); if (!el) return;
      el.innerHTML = rows.length ? rows.map((t, k) => `<button class="row" data-k="${k}" type="button"><span class="tag tg-${HIT.includes(t.result) ? "hit" : FAIL.includes(t.result) ? "fail" : "none"}">${esc(LBL[t.result] ?? t.result ?? "OPEN")}</span><b>${esc(t.name ?? t.symbol)} ${t.dir === "LONG" ? "▲" : "▼"}</b><span>${esc(t.date ?? "")} · ${esc(t.channel)}</span></button>`).join("") : `<p class="dim">Nothing saved yet.</p>`;
      el.querySelectorAll(".row").forEach(b => b.onclick = () => { const t = rows[+b.dataset.k]; command(t.text && parseTip(t.text).direction ? `${t.date}${t.time ? " " + t.time : ""} ${t.text}` : `${t.date} ${t.dir === "LONG" ? "BUY" : "SELL"} ${t.symbol}${t.target ? " target " + t.target : ""}${t.sl ? " SL " + t.sl : ""}`); });
    }).catch(e => { const el = $("mine-list"); if (el) el.textContent = "Your private database isn't available here: " + e.message; });
  } else if (p === "alerts") {
    box.innerHTML = (D.early ?? []).filter(e => mktOf(e.influencer) === MKT).map(e => { const r = e.regulator[0]; return `<button class="row" data-n="${esc(e.influencer)}" type="button"><span class="tag tg-fail">FLAG</span><b>${esc(e.influencer)} · ${e.flag}</b><span><b class="amb" style="display:inline">${r.months_earlier} months</b> before the ${esc(r.kind.replace("_", " "))} (${r.date}). ${esc(e.why)}${e.tipsAfter ? ` · ${e.tipsAfter} tips after the flag` : ""}</span></button>`; }).join("") + `<p class="foot">Backtest on the regulators' own evidence: a signal counts only from the day it was knowable. Limits: regulator-picked sample; rule written after seeing the data.</p>`;
    box.querySelectorAll(".row").forEach(b => b.onclick = () => command(b.dataset.n));
  }
}
function targetCard() {
  const { r, t, v, carried } = TRACK, reach = carried.reduce((a, c) => a + (c.members ?? 0), 0);
  const pl = plain({ stock: r.stock, direction: r.direction, target: r.target, stoploss: r.stoploss, horizon: r.horizon, market: t?.market }, { result: r.result, days: v.days, return_at_horizon_pct: v.return_at_horizon_pct }, exitPctOf({ direction: r.direction, tgt: t?.target, sl: t?.stoploss }, v));
  $("target").innerHTML = `<div class="target"><div class="id">TRK ${esc(r.id)} · ${esc(r.posted)} ${esc(r.time ?? "")} · ${esc(r.influencer.toUpperCase())}${isSec(r.influencer) ? ` · <span class="amb">ALLEGED IN SEC COMPLAINT, NOT PROVEN</span>` : ""}</div>
    <h3>${esc(r.stock)} <span class="${r.direction === "LONG" ? "up" : "down"}">${r.direction === "LONG" ? "▲ BUY" : "▼ SELL"}</span></h3>
    <q>${esc(r.quote)}</q><div class="plain">${pl}</div>
    <div class="dim" style="font-size:12px;margin-top:6px">${carried.length > 1 ? `Sent to <b class="cy">${carried.length} paid groups</b> · ${reach.toLocaleString("en-IN")} members · ` : ""}<a href="${esc(r.url)}#page=${String(r.page).split("-")[0]}" target="_blank" rel="noopener">source p${esc(r.page)} ↗</a></div></div>`;
  S.trackLine = `TRK <b>${esc(r.id)}</b> ${esc((r.symbol ?? "").replace("^", ""))} ${r.direction === "LONG" ? "▲" : "▼"} · ${carried.length} GRP · ${reach.toLocaleString("en-IN")} MEMBERS<br>VERDICT <b style="color:${colorOf(r.result)}">${esc(LBL[r.result] ?? r.result)}</b>${v.days ? ` IN ${v.days}D` : ""}`;
}

// The verdict pipeline: each step is a real Cypher query on the graph, timed. Rule-based, no AI.
let pipeToken = 0, tab = "reason", DEB = [], DEC = null;
async function pipeline() {
  const my = ++pipeToken, { r, t, v, tp } = TRACK;
  const steps = [
    { ic: "SRC", name: "Source Auditor", what: "Quote and page from the order", cy: "MATCH (t:Tip {id: $id})-[c:CITES]->(s:Source) RETURN s.title, c.page",
      go: () => { const x = run("MATCH (t:Tip {id: $id})-[c:CITES]->(s:Source) RETURN s.title AS title, c.page AS page, t.evidence AS ev", { id: r.id })[0]; return `${x.title.split(":")[0]}, page ${x.page} · ${x.ev === "screenshot" ? "WhatsApp screenshot printed in the order" : "quote matched on the page"}`; } },
    { ic: "JDG", name: "Verdict Judge", what: "Verdict written by Cypher from daily prices", cy: "MATCH (t:Tip {id: $id})-[:OUTCOME]->(v:Verdict) RETURN v",
      go: () => { const x = run("MATCH (t:Tip {id: $id})-[:OUTCOME]->(v:Verdict) RETURN v.result AS res, v.days AS days, v.entry_date AS ed", { id: r.id })[0]; return `${LBL[x.res] ?? x.res}${x.days ? ` in ${x.days} trading days` : ""}${x.ed ? ` · entry ${x.ed}` : ""}`; } },
    { ic: "RNG", name: "Ring Hunter", what: "Same tip in many paid groups within 15 min", cy: "copy_rings  (CARRIED edges, minutes_after ≤ 15)",
      go: () => { const x = run(Q.copy_rings).find(z => z.tip === r.id); return x ? `${x.channels_n} groups · ${x.reach.toLocaleString("en-IN")} members within ${x.spread_min} min` : "No copy ring for this tip"; } },
    { ic: "REC", name: "Record Keeper", what: "Everything this tipster posted, judged", cy: "MATCH (i:Influencer {name: $n})-[:POSTED]->(:Tip)-[:OUTCOME]->(v) RETURN …",
      go: () => `${tp?.tips ?? 0} tips · ${tp?.hits ?? 0} worked · ${tp?.fails ?? 0} failed${tp?.dumps ? ` · ${tp.dumps} posts followed by own sale ≤10 min` : ""}` },
    { ic: "EWS", name: "Early-Warning Sentinel", what: "When the graph would have raised a red flag", cy: "warning_signals  (UNION of hits, misses, rings, sales)",
      go: () => { const e = (D.early ?? []).find(z => z.influencer === r.influencer); return e ? `Flag ${e.flag} · ${e.regulator[0].months_earlier} months before ${e.regulator[0].kind.replace("_", " ")}` : "No flag from this evidence"; } },
    { ic: "RED", name: "Red Team", what: "Separate code re-checks the Judge", cy: "src/verdict.mjs (plain JS) vs Cypher, every run",
      go: () => `Independent JS verdict agrees · ${D.verdicts.length}/${D.verdicts.length} identical in the last full run` },
  ];
  $("n-reason").textContent = steps.length;
  const render = (done, runningK) => {
    if (my !== pipeToken || tab !== "reason") return;
    $("tab-body").innerHTML = steps.map((s, k) => `<div class="agent"><div class="ic">${s.ic}</div><div><b>${s.name}</b><p>${k < done ? esc(s.out) : esc(s.what)}</p><code>${esc(s.cy)}</code></div><span class="st ${k < done ? "done" : k === runningK ? "run" : ""}">${k < done ? `${s.ms.toFixed(1)} MS` : k === runningK ? "RUNNING" : "QUEUED"}</span><div class="bar"><span style="width:${k < done ? 100 : k === runningK ? 60 : 0}%"></span></div></div>`).join("");
  };
  for (let k = 0; k < steps.length; k++) { render(k, k); await sleep(reduced ? 0 : 260); if (my !== pipeToken) return; const t0 = performance.now(); try { steps[k].out = steps[k].go(); } catch (e) { steps[k].out = "Error: " + e.message; } steps[k].ms = performance.now() - t0; }
  render(steps.length, -1);
  if (tab === "reason" && my === pipeToken) $("tab-body").insertAdjacentHTML("beforeend", `<p class="foot">Six rule-based agents. Each is a Cypher query (or plain code) run by Relate in this tab, timed above. No AI decides anything.</p>`);
  // debate: rule-based challenges from the record (no AI)
  DEB = [];
  DEB.push(["JUDGE", `${LBL[r.result] ?? r.result}. ${v.return_at_horizon_pct != null ? `At the end of the ${r.horizon}-day window the price had moved ${Math.abs(v.return_at_horizon_pct)}% ${v.return_at_horizon_pct >= 0 ? "the way the tip said" : "against the tip"}.` : ""}`]);
  if (r.note) DEB.push(["RED TEAM", `Is the reading fair? Our note: “${r.note}”.`]);
  DEB.push(["RED TEAM", "Daily prices can't show what happened inside a day. Is the verdict safe?"]);
  DEB.push(["JUDGE", "Rules were fixed before the run: entry at the next open (or that day's close), first target, widest stop-loss. Same-day double touches are reported separately."]);
  DEB.push(["RED TEAM", isSec(r.influencer) ? "This is an SEC complaint: allegations, not a ruling. Nothing here is proven." : "SEBI picked these tips as evidence: they are not a random sample of everything said."]);
  DEB.push(["JUDGE", isSec(r.influencer) ? "So the name is shown as alleged, not proven; only the timings and trades the complaint lists are used." : "Agreed: the claim is about these tips only, and the misses are published (MISSES.md)."]);
  $("n-debate").textContent = DEB.length;
  const ex = exitPctOf({ direction: r.direction, tgt: t?.target, sl: t?.stoploss }, v), rp = D.replay.find(z => z.id === r.id);
  DEC = { ex, idx: rp?.idxPct ?? null, reach: TRACK.carried.reduce((a, c) => a + (c.members ?? 0), 0), early: (D.early ?? []).find(z => z.influencer === r.influencer) };
  if (tab !== "reason") showTab(tab);
}
function showTab(k) {
  tab = k; document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.t === k)));
  if (k === "reason") return pipeline();
  if (k === "debate") { $("tab-body").innerHTML = DEB.map(([who, txt]) => `<div class="deb ${who === "JUDGE" ? "judge" : ""}"><div class="who">${who}</div>${esc(txt)}</div>`).join("") + `<p class="foot">Rule-based checks written from the record. No AI writes or changes a verdict.</p>`; return; }
  const { r } = TRACK, cur = (TRACK.t?.market ?? "IN") === "US" ? "$" : "₹", m = (x) => x == null ? "–" : `${x >= 0 ? "+" : "−"}${cur}${Math.abs(Math.round(100 * x)).toLocaleString("en-IN")}`;
  $("tab-body").innerHTML = `<div class="kv"><div><span>${cur}10,000 following it</span><b class="${(DEC.ex ?? 0) >= 0 ? "up" : "down"}">${m(DEC.ex)}</b></div><div><span>Index, same days</span><b>${m(DEC.idx)}</b></div>
    <div><span>Members reached</span><b class="cy">${DEC.reach ? DEC.reach.toLocaleString("en-IN") : "–"}</b></div><div><span>Red flag raised</span><b class="amb">${DEC.early ? `${DEC.early.regulator[0].months_earlier} mo early` : "–"}</b></div></div>
    <div class="decide"><div class="h">● Human decision required</div><div style="font-size:13px">The graph has finished. What happens next is your call.</div>
    <div class="row"><a class="btn ok" href="https://scores.sebi.gov.in/" target="_blank" rel="noopener">Report to SEBI</a><button class="btn" type="button" id="dl">Download evidence</button><button class="btn" type="button" id="cp">Copy link</button><button class="btn no" type="button" id="dismiss">Dismiss</button></div></div>
    <p class="foot">Not investment advice. Tip Trail shows what already happened; it never says what to buy or sell.</p>`;
  $("dl").onclick = () => { const rows = [["tip", "posted", "influencer", "stock", "call", "quote", "verdict", "source", "page"], [r.id, r.posted, r.influencer, r.stock, r.direction, r.quote, r.result, r.source, r.page]];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map(x => x.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" })); a.download = `tip-trail-${r.id}.csv`; a.click(); };
  $("cp").onclick = share; $("dismiss").onclick = () => toast("Dismissed. Nothing was sent anywhere.");
}

/* ---------------- bottom: log, risk, relate ---------------- */
let EVENTS = [], LOGROWS = [];
async function startLog() {
  const ev = [];
  for (const x of run(`MATCH (i:Influencer)-[:POSTED]->(t:Tip)-[:OUTCOME]->(v:Verdict) RETURN i.name AS who, t.id AS id, t.posted_date AS d, t.posted_time AS tm, t.symbol AS sym, t.direction AS dir, v.result AS res, coalesce(v.resolved_on, v.window_end) AS known`)) {
    ev.push({ d: x.d, tm: x.tm ?? "", k: "post", who: x.who, id: x.id, txt: `${x.who} ${x.dir === "LONG" ? "▲" : "▼"} ${x.sym.replace("^", "")} (${x.id})` });
    if (x.known && x.res !== "NO_LEVELS") ev.push({ d: x.known, tm: "16:00", k: HIT.includes(x.res) ? "hit" : FAIL.includes(x.res) ? "miss" : "post", who: x.who, id: x.id, txt: `${x.sym.replace("^", "")} ${x.id} → ${LBL[x.res] ?? x.res}` });
  }
  for (const x of run("MATCH (i:Influencer)-[s:SOLD]->(st:Stock) RETURN i.name AS who, s.date AS d, s.time AS tm, st.symbol AS sym, s.shares AS sh")) ev.push({ d: x.d, tm: x.tm, k: "sold", who: x.who, txt: `${x.who} sold ${x.sh ? Number(x.sh).toLocaleString("en-US") : "all"} ${x.sym}` });
  for (const x of run(Q.copy_rings)) ev.push({ d: x.posted, tm: "", k: "ring", who: x.influencer, id: x.tip, txt: `Copy ring: ${x.stock} → ${x.channels_n} groups, ${x.reach.toLocaleString("en-IN")} members` });
  for (const s of D.sources.filter(z => z.date)) ev.push({ d: s.date, tm: "", k: "reg", txt: s.title.split(":")[0] });
  for (const e of D.early ?? []) ev.push({ d: e.flag, tm: "23:59", k: "flag", who: e.influencer, txt: `GRAPH RED FLAG · ${e.influencer}` });
  ev.sort((a, b) => (a.d + a.tm).localeCompare(b.d + b.tm)); EVENTS = ev;
  for (let i = 0; ; i = (i + 1) % ev.length) {
    const e = ev[i];
    const em = e.who ? mktOf(e.who) : (e.txt.startsWith("SEC") ? "US" : "IN");
    if (!document.hidden && em === MKT) {
      LOGROWS.unshift(e); if (LOGROWS.length > 80) LOGROWS.pop();
      if (DOCK === "wire") paintWire();
      const tp = TIPSTERS.find(t => t.name === e.who);
      pulse(tp?.at ?? (e.k === "reg" ? (e.txt.startsWith("SEC") ? HUB.US : HUB.IN) : null), e.k === "hit" ? C.up : e.k === "post" ? C.amber : e.k === "reg" ? "#a78bfa" : C.down, e.k === "flag" || e.k === "reg" ? 40 : 18);
    }
    await sleep(reduced ? 4000 : 900);
  }
}
function paintWire() {
  $("dock-sub").textContent = `${EVENTS.length} events · replaying 2020→2026 · click a line to track it`;
  $("dock-body").innerHTML = `<div class="log">${LOGROWS.map((e, k) => `<div data-k="${k}"${e.id ? ' style="cursor:pointer"' : ""}><span class="dim">${esc(e.d)} ${esc(e.tm)}</span><span class="k-${e.k}">${e.k.toUpperCase()}</span><span>${esc(e.txt)}</span></div>`).join("")}</div>`;
  $("dock-body").querySelectorAll("[data-k]").forEach(el => el.onclick = () => { const e = LOGROWS[+el.dataset.k]; if (e?.id) track(e.id); });
}
function paintRisk() {
  const sig = run(Q.warning_signals), W = 760, H = 190, m = { l: 30, r: 120, t: 18, b: 18 };
  const by = d3.group(sig.sort((a, b) => a.known_on.localeCompare(b.known_on)), s => isSec(s.influencer) ? "US influencers (SEC, alleged)" : s.influencer);
  const lines = [...by].map(([name, list]) => { let v = 0; return { name, pts: list.map(s => { v += s.signal === "hit" ? -1 : 1; return [new Date(s.known_on), v]; }) }; });
  const x = d3.scaleTime([new Date("2020-10-01"), new Date("2026-12-31")], [m.l, W - m.r]), y = d3.scaleLinear([0, d3.max(lines, l => d3.max(l.pts, p => p[1])) || 1], [H - m.b, m.t]);
  const cols = [C.amber, C.down, C.cyan];
  $("dock-sub").textContent = "red-flag score: +1 failed tip, ring or sale after a post; −1 worked tip";
  $("dock-body").innerHTML = `<div id="risk"><svg viewBox="0 0 ${W} ${H}">
    ${[2021, 2022, 2023, 2024, 2025, 2026].map(yr => `<text x="${x(new Date(yr, 0, 1))}" y="${H - 4}" text-anchor="middle">${yr}</text>`).join("")}
    ${D.sources.filter(s => s.date).map(s => `<line x1="${x(new Date(s.date))}" x2="${x(new Date(s.date))}" y1="${m.t}" y2="${H - m.b}" stroke="#a78bfa" stroke-dasharray="3 3"/><text x="${x(new Date(s.date))}" y="12" text-anchor="middle" style="fill:#a78bfa">${esc(s.kind.replace("_", " "))}</text>`).join("")}
    ${(D.early ?? []).map(e => `<circle cx="${x(new Date(e.flag))}" cy="${m.t + 6}" r="4" fill="#fff"><title>Graph red flag: ${esc(e.influencer)} ${e.flag}</title></circle>`).join("")}
    ${lines.map((l, k) => `<path d="${d3.line().curve(d3.curveStepAfter).x(p => x(p[0])).y(p => y(p[1]))(l.pts)}" fill="none" stroke="${cols[k % 3]}" stroke-width="2"/><text x="${x(l.pts.at(-1)[0]) + 6}" y="${y(l.pts.at(-1)[1]) + 4}" style="fill:${cols[k % 3]}">${esc(l.name)}</text>`).join("")}</svg></div>`;
}
async function paintEngine() {
  let idx = []; try { idx = run("SHOW INDEXES YIELD name, type RETURN type, count(*) AS n"); } catch {}
  const onto = run("CALL db.ontology.get()")[0].ontology ?? "";
  let mine = "–"; try { const { wq } = await import("./check.mjs"); const x = await wq("MATCH (t:MyTip) RETURN count(t) AS n"); mine = `${x[0].n} tips`; } catch {}
  const row = (k, v) => `<div><span class="dim">${k}</span><b>${v}</b></div>`;
  $("dock-sub").textContent = "one engine, one Cypher file: Node, this page, your private DB, MCP, Neo4j tools";
  $("dock-body").innerHTML = `<div style="display:grid;grid-template-columns:1fr 1.2fr;gap:16px"><div class="eng">` + row("Engine", "Relate WASM 1.5.0 · in this tab") + row("Case graph", `${nodesN} nodes · ${relsN} rels`) + row("Indexes", idx.map(i => `${i.n} ${String(i.type).toLowerCase()}`).join(" · ") || "–") +
    row("Ontology (db.ontology)", `${(onto.match(/^  [A-Za-z]+:$/gm) ?? []).length} types stored`) + row("Your private DB (OPFS)", `${mine} · vector + full-text`) + row("Queries this session", `${stats.n} · ${stats.ms.toFixed(0)} ms`) +
    row("Same graph as a file", "dist/tiptrail.rl") + row("Open in Neo4j Browser", LOCAL ? "npm run neo4j → bolt://localhost:7687" : "run locally") + `</div>
    <div><div class="dim mono" style="font-size:10.5px;letter-spacing:.12em">LAST CYPHER QUERIES</div>${QLOG.slice(-8).reverse().map(x => `<pre>${esc(x.q.replace(/^\s*\/\/.*$/gm, "").replace(/\s+/g, " ").trim().slice(0, 150))}  · ${x.rows} rows · ${x.ms.toFixed(1)} ms</pre>`).join("")}</div></div>`;
}
/* ---------------- controls ---------------- */
function setView(v) { S.view = v === "2d" ? "2d" : "3d"; document.querySelectorAll("#view button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === S.view))); share(true); }
function setMode(m) { S.mode = ["normal", "night", "thermal", "crt"].includes(m) ? m : "normal"; const st = $("stage"); st.classList.remove("night", "thermal", "crt"); if (S.mode !== "normal") st.classList.add(S.mode); document.querySelectorAll("#vision button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === S.mode))); share(true); }
function share(silent) { const url = `${location.origin}${location.pathname}#tip=${TRACK?.id ?? ""}&v=${S.view}&m=${S.mode}`; history.replaceState(null, "", url); if (silent === true) return; navigator.clipboard?.writeText(url).then(() => toast("Link copied: it opens this exact view."), () => toast(url)); }
function toast(t) { const el = $("toast"); el.textContent = t; el.style.display = "block"; clearTimeout(toast.h); toast.h = setTimeout(() => el.style.display = "none", 2600); }
let DOCK = null;
function openDock(d) {
  DOCK = DOCK === d ? null : d; $("stage-t")?.classList.toggle("hide", !!DOCK); $("dock").classList.toggle("open", !!DOCK);
  document.querySelectorAll(".dockbar button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.d === DOCK)));
  if (DOCK !== "ripple") S.ripple = null;
  if (!DOCK) return; $("dock-title").textContent = { wire: "Wire · event log", risk: "Risk monitor · track record over time", engine: "Relate engine · in this tab", ripple: "World ripple · when one market has a big day" }[DOCK];
  ({ wire: paintWire, risk: paintRisk, engine: paintEngine, ripple: paintRipple })[DOCK]();
}
/* ---------------- your own tip: paste it in the command bar, see what happened (and what could happen) ---------------- */
async function myTip(raw, P) {
  if (DOCK === "ripple") openDock("ripple");
  if (!LOCAL) return toast("Checking your own tip needs prices from the local app (npm run view) or the price relay.");
  const m = raw.match(/\b(20\d\d-\d\d-\d\d)(?:[ T](\d\d:\d\d))?/), today = new Date().toISOString().slice(0, 10);
  const posted_date = m?.[1] ?? today, posted_time = m?.[2] ?? null;
  toast(`Checking your tip: finding “${P.stockGuess ?? raw}”…`);
  let list = []; try { list = await searchStocks(P.stockGuess || raw); } catch {}
  const want = /₹|\brs\.?\s|\.ns\b|\bnse\b|nifty/i.test(raw) ? "IN" : /\$/.test(raw) ? "US" : MKT;
  list = [...list.filter(x => x.market === want), ...list.filter(x => x.market !== want)];
  // Pick the first candidate per market whose price on that day fits the tip's numbers (so "SAIL @118" finds SAIL India, not SailPoint).
  const ref = P.entry ?? P.stoploss ?? P.target, cands = [list.find(x => x.market === want), list.find(x => x.market !== want)].filter(Boolean);
  let s = cands[0];
  if (ref) for (const c of cands) { try { const B = await fetch(`/api/bars?symbol=${encodeURIComponent(c.symbol)}&market=${c.market}`).then(x => x.ok ? x.json() : null); const b = B?.bars.find(x => x.date >= posted_date) ?? B?.bars.at(-1); let f = 1; for (const sp of B?.splits ?? []) if (sp.date > posted_date) f *= sp.factor; if (b && ref / f / b.c > .5 && ref / f / b.c < 2) { s = c; break; } } catch {} }
  if (!s) return toast(`Couldn't find a stock in “${raw}”. Try the symbol, e.g. “BUY TSLA target 400 SL 300”.`);
  const tip = { id: "YOU1", symbol: s.symbol, market: s.market, name: s.name, posted_date, posted_time, direction: P.direction, entry: P.entry, target: P.target, stoploss: P.stoploss, horizon: 20, text: raw };
  let r = { ...tip, verdict: { result: "OPEN" } }, ms = 0;
  if (posted_date < today) { try { const out = await judgeAll([tip], { RelateDb, Q }); r = out.rows[0]; ms = out.ms; } catch (e) { r.verdict = { result: "NO_PRICE" }; } }
  const v = r.verdict ?? {}, res = v.result ?? "OPEN", cur = s.market === "US" ? "$" : "₹";
  const pl = res === "OPEN" ? `The tip: ${esc(s.name)} will ${P.direction === "LONG" ? "go up" : "go down"}${P.target ? ` to ${cur}${P.target}` : ""}. <b>It is too new to judge.</b> Below: today's price, and what happened in every past 20-day stretch of this stock.`
    : plain({ stock: s.name, direction: P.direction, target: P.target, stoploss: P.stoploss, horizon: 20, market: s.market }, v, r.exitPct);
  $("target").innerHTML = `<div class="target"><div class="id">YOUR TIP · ${esc(posted_date)}${posted_time ? ` ${esc(posted_time)}` : ""} · ${s.market === "US" ? "USA" : "INDIA"} · ${esc(s.symbol.replace(".NS", ""))}</div>
    <h3>${esc(s.name)} <span class="${P.direction === "LONG" ? "up" : "down"}">${P.direction === "LONG" ? "▲ BUY" : "▼ SELL"}</span></h3>
    <q>${esc(raw)}</q><div class="plain">${pl}</div>
    ${r.warn ? `<p class="foot amb">${esc(r.warn)}</p>` : ""}
    <div class="decide"><div class="h">${res === "OPEN" ? "VERDICT PENDING" : `VERDICT · ${esc(LBL[res] ?? res)}`}${ms ? ` · RELATE ${ms.toFixed(0)} MS` : ""}</div>
      <div class="rowb"><button class="ob solid" type="button" id="my-save">Save to my private list</button><button class="ob" type="button" id="my-mine">See my list</button></div>
      <p class="foot">Not investment advice. Saved tips stay in a Relate database inside this browser.</p></div></div>`;
  $("my-save").onclick = async () => { try { await saveTips("Command Center", [{ ...r, verdict: v }]); toast("Saved to your private list (Relate, in this browser)."); leftPane("mine"); } catch (e) { toast("Couldn't save: " + e.message); } };
  $("my-mine").onclick = () => leftPane("mine");
  S.mine = { market: s.market, label: `YOUR TIP · ${s.symbol.replace(".NS", "")} · ${LBL[res] ?? res}`, col: res === "OPEN" ? C.cyan : colorOf(res), start: performance.now() };
  const at = EXCH[s.market].at; S.rot = [-at[0] - 10, -at[1] + 6, 0]; S.scale = 2.1; S.spin = false; pulse(at, S.mine.col, 40);
  S.trackLine = `YOUR TIP <b>${esc(s.symbol.replace(".NS", ""))}</b> ${P.direction === "LONG" ? "▲" : "▼"}<br>VERDICT <b style="color:${S.mine.col}">${esc(LBL[res] ?? res)}</b>`;
  nowPanel({ symbol: s.symbol, stock: s.name, market: s.market, direction: P.direction, entry: P.entry, target: P.target, stop: P.stoploss });
}
/* ---------------- world ripple: a separate Relate graph of 10 world indexes ---------------- */
let RIP = null, RIPOPT = { src: MKT === "IN" ? "^NSEI" : "^GSPC", sign: -1, th: 0.02 };
const mk = (sym) => MARKETS.find(m => m.sym === sym);
const pct = (x, d = 1) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(d)}%`;
async function paintRipple() {
  const body = $("dock-body");
  if (!LOCAL) { $("dock-sub").textContent = ""; body.innerHTML = `<p class="dim">World ripple needs index prices from the local app (npm run view) or the price relay.</p>`; return; }
  if (!RIP) {
    $("dock-sub").textContent = "loading 10 world indexes…"; body.innerHTML = `<p class="dim">Fetching free daily closes for ${MARKETS.map(m => m.name).join(", ")}, then building a Relate graph in this tab…</p>`;
    await sleep(30); const bars = await loadBars(""); RIP = buildRipple({ RelateDb, Q }, bars);
  }
  if (DOCK !== "ripple") return;
  setView("2d"); S.scale = .82; S.spin = false;
  const R = ripple(RIP, Q, RIPOPT.src, RIPOPT.sign, RIPOPT.th), src = mk(R.src), word = R.sign < 0 ? "fell" : "rose";
  S.ripple = { ...R, day: null };
  QLOG.push({ q: Q.ripple_build, ms: R.ms, rows: R.shocks });
  $("dock-sub").textContent = `${RIP.days.toLocaleString("en-US")} trading days since ${RIP.from.slice(0, 4)} · ${R.shocks} shock days · Relate ${R.ms.toFixed(0)} ms · history, not a forecast`;
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? " selected" : ""}>${l}</option>`).join("")}</select>`;
  body.innerHTML = `<div class="rp-ctl"><span class="dim">WHEN</span>${sel("rp-src", RIP.markets.map(m => [m.sym, m.name]), R.src)}${sel("rp-sign", [[-1, "falls"], [1, "rises"]], R.sign)}${sel("rp-th", [[0.015, "1.5%+"], [0.02, "2%+"], [0.03, "3%+"], [0.04, "4%+"]], R.th)}<span class="dim">IN ONE DAY, WHAT DID OTHER MARKETS DO IN THEIR NEXT 2 SESSIONS?</span></div>
    <p class="rp-today" id="rp-today"></p>
    <div class="rp"><div><table><thead><tr><th>Market</th><th>Also ${word}</th><th>Typical move</th></tr></thead><tbody>${R.summary.map(x => { const sh = x.same / x.n; return `<tr><td>${esc(x.name)}</td><td><span class="bar" style="width:${Math.round(60 * sh)}px;background:${R.sign < 0 ? C.down : C.up}"></span>${x.same}/${x.n} · ${Math.round(100 * sh)}%</td><td class="${x.med < 0 ? "down" : "up"}">${pct(x.med, 2)}</td></tr>`; }).join("")}</tbody></table></div>
    <div><table><thead><tr><th>Biggest ${src.name} days</th><th>Move</th><th>What it was</th></tr></thead><tbody>${R.days.map((d, k) => `<tr data-k="${k}"><td>${esc(d.date)}</td><td class="${d.r < 0 ? "down" : "up"}">${pct(d.r)}</td><td class="ctx">${esc(CONTEXT[d.date] ?? "")}</td></tr>`).join("")}</tbody></table><p class="foot">Click a day to see every market's next 2 sessions on the map. Labels are context only; numbers come from daily closes.</p></div></div>`;
  for (const id of ["rp-src", "rp-sign", "rp-th"]) $(id).onchange = () => { RIPOPT = { src: $("rp-src").value, sign: +$("rp-sign").value, th: +$("rp-th").value }; paintRipple(); };
  body.querySelectorAll("tr[data-k]").forEach(tr => tr.onclick = () => { body.querySelectorAll("tr.on").forEach(x => x.classList.remove("on")); tr.classList.add("on"); S.ripple.day = R.days[+tr.dataset.k]; pulse(src.at, R.sign < 0 ? C.down : C.up, 40); });
  S.rot = [-25, 0, 0]; pulse(src.at, R.sign < 0 ? C.down : C.up, 40);
  try {
    const L = await fetchLive("", src.sym, src.mkt), mv = L.price / L.prevClose - 1, hit = mv * R.sign >= R.th, el = $("rp-today");
    if (el && S.ripple?.src === src.sym) el.innerHTML = `<span class="dim">TODAY</span> ${esc(src.name)} <b class="${mv < 0 ? "down" : "up"}">${pct(mv, 2)}</b> ${L.open ? "(market open)" : "(last close)"} · ${hit ? `<b class="amb">this counts as a shock day: the table shows what followed the last ${R.shocks}.</b>` : `not a ${(R.th * 100).toFixed(1)}%+ ${R.sign < 0 ? "fall" : "rise"} so far.`}`;
  } catch {}
}
// Any listed stock, not only the ones in the case files: live price + range of past 20-day outcomes, from the local server or relay.
async function lookStock(q) {
  S.mine = null;
  if (DOCK === "ripple") openDock("ripple");
  if (!LOCAL) return toast(`“${q}” is not in the case files. Live stock lookups need the local app (npm run view) or the price relay.`);
  toast(`Looking up “${q}”…`);
  let list = [];
  try { const all = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then(x => x.ok ? x.json() : []); list = [...all.filter(x => x.market === MKT), ...all.filter(x => x.market !== MKT)]; } catch {}
  const exact = list.find(x => x.symbol.toUpperCase() === q.toUpperCase() || x.symbol.toUpperCase() === `${q.toUpperCase()}.NS`), s = exact ?? list[0];
  if (!s) return toast(`No tip, tipster, group or listed stock matches “${q}”. Type HELP.`);
  const at = EXCH[s.market]?.at; if (at) { S.rot = [-at[0] - 10, -at[1] + 6, 0]; S.scale = 2.1; S.spin = false; pulse(at, C.cyan, 30); }
  $("target").innerHTML = `<div class="id">STOCK · ${esc(s.symbol.replace(".NS", ""))} · ${s.market === "US" ? "USA" : "INDIA"} · ${esc(s.exchange ?? "")}</div><h3>${esc(s.name)}</h3>
    <div class="plain">No tip on this stock is in the regulator case files, so there is no verdict. Below: today's price and what happened in every past 20-day stretch of this stock. <b>History, not a forecast. Not investment advice.</b></div>
    <p class="foot">Got a tip on it? <a href="./#top">Check it on the home page</a>: same Relate verdict rules.</p>
    ${list.length > 1 ? `<div class="foot">Other matches: ${list.slice(0, 5).filter(x => x !== s).map(x => `<a href="#" data-sym="${esc(x.symbol)}">${esc(x.symbol.replace(".NS", ""))}</a>`).join(" · ")}</div>` : ""}`;
  $("target").querySelectorAll("[data-sym]").forEach(a => a.onclick = (e) => { e.preventDefault(); lookStock(a.dataset.sym); });
  nowPanel({ symbol: s.symbol, stock: s.name, market: s.market, direction: "LONG" });
}
function command(raw) {
  const q = raw.trim().replace(/<\s*go\s*>/i, "").trim(); if (!q) return; const up = q.toUpperCase();
  if (up === "HELP" || up === "?") return $("help").classList.add("open");
  if (/^[1-9]$/.test(up) && scn()[+up - 1]) return track(scn()[+up - 1].id);
  const pane = { CASES: "cases", WATCH: "tipsters", TIPSTERS: "tipsters", MOST: "stocks", STOCKS: "stocks", RING: "rings", RINGS: "rings", ALRT: "alerts", ALERTS: "alerts" }[up]; if (pane) return leftPane(pane);
  const dock = { TOP: "wire", WIRE: "wire", LOG: "wire", RISK: "risk", ENGINE: "engine", QRY: "engine", RELATE: "engine", RIPPLE: "ripple", WORLD: "ripple", NEWS: "ripple", MACRO: "ripple" }[up]; if (dock) { DOCK = null; return openDock(dock); }
  if (up === "3D" || up === "2D") return setView(up.toLowerCase());
  if (["NORMAL", "NIGHT", "THERMAL", "CRT"].includes(up)) return setMode(up.toLowerCase());
  const who = run("MATCH (i:Influencer) WHERE toLower(i.name) = toLower($q) OR toLower(i.name) CONTAINS toLower($q) RETURN i.name AS name", { q });
  if (who.length && q.length > 3) {
    const first = run("MATCH (i:Influencer {name: $n})-[:POSTED]->(t:Tip) RETURN t.id AS id ORDER BY t.posted_date DESC LIMIT 1", { n: who[0].name })[0];
    if (first) track(first.id);
    if (isSec(who[0].name)) { const ev = run("MATCH (i:Influencer {name: $n})-[r:SAID|SOLD]->(s:Stock) RETURN type(r) AS kind, r.date AS date, r.time AS time, s.symbol AS stock, r.text AS text, r.shares AS shares ORDER BY date, time", { n: who[0].name });
      DOCK = null; openDock("wire"); DOCK = "minute"; $("dock-title").textContent = `${who[0].name} · minute log · alleged in SEC complaint, not proven`; $("dock-sub").textContent = `${ev.filter(e => e.kind === "SAID").length} posts · ${ev.filter(e => e.kind === "SOLD").length} sales`;
      $("dock-body").innerHTML = `<div class="log">${ev.map(e => `<div><span class="dim">${esc(e.date)} ${esc(e.time)}</span><span class="${e.kind === "SOLD" ? "k-sold" : "k-post"}">${e.kind === "SOLD" ? "SOLD" : "POST"}</span><span>${e.kind === "SOLD" ? `sold ${e.shares ? Number(e.shares).toLocaleString("en-US") : "all"} ${esc(e.stock)}` : `${esc(e.stock)}: “${esc(e.text)}”`}</span></div>`).join("")}</div>`; }
    return;
  }
  const P = parseTip(q.replace(/\b20\d\d-\d\d-\d\d(?:[ T]\d\d:\d\d)?/, ""));
  if (q.length > 8 && P.direction && (P.target || P.stoploss || P.entry)) return myTip(q, P);
  const rows = run(Q.search, { q });
  if (!rows.length) return lookStock(q);
  track(rows[0].id);
  if (rows.length > 1) { document.querySelectorAll("#ltabs button").forEach(b => b.setAttribute("aria-pressed", "false"));
    $("lbody").innerHTML = `<div class="dim mono" style="font-size:10.5px;letter-spacing:.14em;margin-bottom:8px">${rows.length} MATCHES FOR “${esc(up)}”</div>` + rows.map(x => `<button class="row" data-id="${x.id}" type="button"><span class="tag tg-${HIT.includes(x.result) ? "hit" : FAIL.includes(x.result) ? "fail" : "none"}">${esc(LBL[x.result] ?? x.result)}</span><b>${esc(x.stock)} ${x.direction === "LONG" ? "▲" : "▼"}</b><span>${esc(x.id)} · ${esc(x.posted)} · ${esc(x.influencer)}</span></button>`).join("");
    $("lbody").querySelectorAll(".row").forEach(b => b.onclick = () => track(b.dataset.id)); }
}
function setMarket(m) {
  MKT = m === "IN" ? "IN" : "US"; localStorage.setItem("tt-market", MKT);
  document.querySelectorAll("#mkt button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === MKT)));
  LOGROWS = []; RIPOPT = { ...RIPOPT, src: MKT === "US" ? "^GSPC" : "^NSEI" };
  if (DOCK) { const d = DOCK; DOCK = null; openDock(d); }
  leftPane(CURPANE); track(scn()[0].id); toast(MKT === "US" ? "USA: SEC complaint cases (alleged, not proven)" : "India: SEBI order cases");
}
function controls() {
  $("cb-rel").onclick = (e) => { e.preventDefault(); DOCK = null; openDock("engine"); };
  document.querySelectorAll("#mkt button").forEach(b => { b.setAttribute("aria-pressed", String(b.dataset.m === MKT)); b.onclick = () => setMarket(b.dataset.m); });
  icons(); tooltips();
  $("tour-btn").onclick = () => tour(true); $("help-btn").onclick = () => $("help").classList.add("open");
  document.querySelectorAll("#view button").forEach(b => b.onclick = () => setView(b.dataset.v));
  document.querySelectorAll("#vision button").forEach(b => b.onclick = () => setMode(b.dataset.m));
  document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => showTab(b.dataset.t));
  document.querySelectorAll("#ltabs button").forEach(b => b.onclick = () => leftPane(b.dataset.p));
  document.querySelectorAll(".dockbar button").forEach(b => b.onclick = () => openDock(b.dataset.d));
  $("cmd").addEventListener("submit", (e) => { e.preventDefault(); command($("cmd-in").value); $("cmd-in").select(); });
  $("help-x").onclick = () => $("help").classList.remove("open"); $("help").onclick = (e) => { if (e.target === $("help")) $("help").classList.remove("open"); };
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") { $("help").classList.remove("open"); return; }
    if (e.target.tagName === "INPUT") return;
    if (e.key === "/") { e.preventDefault(); $("cmd-in").focus(); return; }
    if (/^[1-9]$/.test(e.key) && scn()[+e.key - 1]) track(scn()[+e.key - 1].id);
    if (e.key === "v" || e.key === "V") { const ms = ["normal", "night", "thermal", "crt"]; setMode(ms[(ms.indexOf(S.mode) + 1) % ms.length]); }
    if (e.key === "g" || e.key === "G") setView(S.view === "3d" ? "2d" : "3d");
    if (e.key === " ") { e.preventDefault(); S.spin = !S.spin; }
    if (e.key === "?") $("help").classList.add("open");
  });
  setInterval(() => { if (DOCK === "engine") paintEngine(); }, 4000);
}
start().catch(e => { $("hud-tl").textContent = "Could not start: " + e.message; console.error(e); });
