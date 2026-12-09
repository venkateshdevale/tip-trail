// Tip Trail interactive layer: replay, minute-by-minute dump, live graph explorer, ask-the-graph, Relate console.
// Everything here reads the same in-tab Relate graph the rest of the page uses.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function initLive({ g, Q, D, stamp, LABEL }) {
  early(D);
  replay(D, stamp);
  dump(g, Q, D);
  explorer(g, LABEL);
  ask(g);
  consolePanel(g);
}

/* ---------- 0. Early-warning backtest ---------- */
function early(D) {
  const root = $("early-app"); if (!root || !D.early?.length) return;
  const ts = (d) => Date.parse(d), lo = ts("2020-09-01"), hi = ts("2027-01-01"), W = 900, X = (d) => 20 + (W - 40) * (ts(d) - lo) / (hi - lo);
  const label = (k) => ({ warning: "SEBI warning", interim_order: "SEBI interim order", final_order: "SEBI final order" }[k] ?? k);
  root.innerHTML = `<div class="ew">${D.early.map(e => {
    const first = e.regulator[0];
    return `<div class="ew-row fade"><div class="ew-head"><div><h3>${esc(e.influencer)}</h3><p class="ew-why">Graph flag on <b>${esc(e.flag)}</b>: ${esc(e.why)}</p></div>
      <div class="ew-big">${first.months_earlier}<small> months before ${esc(label(first.kind))}</small></div></div>
      <svg viewBox="0 0 ${W} 74" role="img" aria-label="Flag date vs regulator actions">
        ${[2021, 2022, 2023, 2024, 2025, 2026].map(y => `<text x="${X(y + "-01-01")}" y="70" text-anchor="middle" style="fill:var(--ink-3)">${y}</text>`).join("")}
        <line x1="20" x2="${W - 20}" y1="40" y2="40" stroke="var(--line)" stroke-width="2"/>
        <rect x="${X(e.flag)}" y="36" width="${Math.max(2, X(first.date) - X(e.flag))}" height="8" rx="4" fill="var(--stop)" opacity=".25"/>
        <circle cx="${X(e.flag)}" cy="40" r="8" fill="var(--hit)"/><text x="${X(e.flag)}" y="20" text-anchor="middle" style="font-weight:600">Graph flag</text>
        ${e.regulator.map((r, k) => `<circle cx="${X(r.date)}" cy="40" r="7" fill="var(--stop)"/><text x="${X(r.date)}" y="${k % 2 ? 62 : 20}" text-anchor="middle" style="fill:var(--stop)">${esc(label(r.kind))}</text>`).join("")}
      </svg>
      ${e.tipsAfter ? `<p class="ew-why">After the flag: <b>${e.tipsAfter} more tips</b> were posted${e.memberOrdersAfter ? ` and SEBI counted <b>${e.memberOrdersAfter} member orders</b> on them` : ""}.</p>` : ""}</div>`; }).join("")}
    <div class="ew-limits"><b>Honest limits.</b> These tips were picked by the regulators as evidence, so this is not proof the rule works on any channel. The rule (copy ring to 5+ paid groups and 5+ resolved tips with misses ≥ hits; in the US, 3 posts each followed by the poster's own sale within 10 minutes) was written after seeing this data, and we have no clean set of honest channels to measure false alarms yet. The same rule runs on any channel you check above, so it can be tested going forward.</div></div>`;
}

/* ---------- 1. Replay: 10,000 into every tip ---------- */
function replay(D, stamp) {
  const root = $("replay-app"); if (!root) return;
  let market = "IN", playing = false, token = 0;
  const cur = (m) => m === "US" ? "$" : "₹", loc = (m) => m === "US" ? "en-US" : "en-IN";
  const money = (m, x) => `${x < 0 ? "−" : "+"}${cur(m)}${Math.abs(Math.round(x)).toLocaleString(loc(m))}`;
  root.innerHTML = `
    <div class="rp-top">
      <div class="seg" role="tablist"><button data-m="IN" aria-pressed="true">India · ₹</button><button data-m="US" aria-pressed="false">USA · $</button></div>
      <button class="btn sm" id="rp-play">Play the replay</button>
    </div>
    <div class="rp-grid">
      <div class="rp-chart"><svg id="rp-svg" viewBox="0 0 720 320" role="img" aria-label="Running profit of following every tip vs the index"></svg></div>
      <div class="rp-side">
        <div class="rp-tot"><span>Following every tip</span><b id="rp-a">–</b></div>
        <div class="rp-tot idx"><span id="rp-idxname">Same days in the Nifty 50</span><b id="rp-b">–</b></div>
        <div class="rp-card" id="rp-card"><p class="rm">Press play: each tip gets 10,000, sold at its verdict.</p></div>
      </div>
    </div>`;
  const svg = d3.select("#rp-svg");
  const draw = (rows, upto) => {
    const W = 720, H = 320, m = { l: 64, r: 16, t: 16, b: 30 };
    let a = 0, b = 0; const A = [[0, 0]], B = [[0, 0]];
    rows.forEach((r, i) => { a += 10000 * r.exitPct / 100; b += 10000 * r.idxPct / 100; A.push([i + 1, a]); B.push([i + 1, b]); });
    const all = [...A, ...B].map(p => p[1]);
    const x = d3.scaleLinear([0, rows.length], [m.l, W - m.r]), y = d3.scaleLinear([Math.min(0, ...all) * 1.15, Math.max(0, ...all) * 1.15 || 1], [H - m.b, m.t]);
    svg.selectAll("*").remove();
    svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(v => `${cur(market)}${d3.format("~s")(v)}`)).call(s => s.select(".domain").remove()).call(s => s.selectAll("line").attr("x2", W - m.l - m.r).attr("stroke", "var(--line)")).call(s => s.selectAll("text").attr("fill", "var(--ink-3)"));
    svg.append("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "var(--ink-3)").attr("stroke-dasharray", "3 3");
    svg.append("text").attr("x", W - m.r).attr("y", H - 8).attr("text-anchor", "end").attr("fill", "var(--ink-3)").attr("font-size", 11).text(`${rows.length} tips, in the order they were posted →`);
    const line = d3.line().x(p => x(p[0])).y(p => y(p[1])).curve(d3.curveMonotoneX);
    svg.append("path").attr("d", line(B.slice(0, upto + 1))).attr("fill", "none").attr("stroke", "var(--exp)").attr("stroke-width", 2.5).attr("stroke-dasharray", "6 4");
    svg.append("path").attr("d", line(A.slice(0, upto + 1))).attr("fill", "none").attr("stroke", a >= b ? "var(--hit)" : "var(--stop)").attr("stroke-width", 3.5);
    const last = A[upto], lastB = B[upto];
    svg.append("circle").attr("cx", x(last[0])).attr("cy", y(last[1])).attr("r", 6).attr("fill", "var(--forest)");
    svg.append("circle").attr("cx", x(lastB[0])).attr("cy", y(lastB[1])).attr("r", 5).attr("fill", "var(--exp)");
    $("rp-a").textContent = money(market, last[1]); $("rp-a").className = last[1] >= 0 ? "up" : "down";
    $("rp-b").textContent = money(market, lastB[1]);
    return { A, B };
  };
  const card = (r, i, n) => {
    const spark = r.path.length > 1 ? (() => { const w = 220, h = 46, lo = Math.min(0, ...r.path), hi = Math.max(0, ...r.path) || 1, X = (k) => 4 + (w - 8) * k / (r.path.length - 1), Y = (v) => 4 + (h - 8) * (hi - v) / (hi - lo || 1);
      return `<svg viewBox="0 0 ${w} ${h}" class="spark"><line x1="0" x2="${w}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/><polyline fill="none" stroke="${r.exitPct >= 0 ? "var(--hit)" : "var(--stop)"}" stroke-width="2" points="${r.path.map((v, k) => `${X(k)},${Y(v)}`).join(" ")}"/></svg>`; })() : "";
    $("rp-card").innerHTML = `<p class="rm">Tip ${i} of ${n} · ${esc(r.date)}</p><h3>${esc(r.stock)} ${r.direction === "LONG" ? "▲" : "▼"}</h3>${stamp(r.result)}${spark}
      <p class="rp-line"><b class="${r.exitPct >= 0 ? "up" : "down"}">${money(market, 10000 * r.exitPct / 100)}</b> on 10,000 in ${r.days} day${r.days === 1 ? "" : "s"} · index ${money(market, 10000 * r.idxPct / 100)}</p>`;
  };
  const rowsFor = () => D.replay.filter(r => r.market === market);
  const reset = () => { token++; playing = false; $("rp-play").textContent = "Play the replay"; const rows = rowsFor(); draw(rows, rows.length);
    $("rp-idxname").textContent = market === "US" ? "Same days in the S&P 500" : "Same days in the Nifty 50";
    const tot = rows.reduce((s, r) => s + 10000 * r.exitPct / 100, 0);
    $("rp-card").innerHTML = `<p class="rm">${rows.length} priced tips · ${cur(market)}10,000 each = ${cur(market)}${(rows.length * 10000).toLocaleString(loc(market))} put in</p><h3>${tot >= 0 ? "Made" : "Lost"} ${money(market, tot).slice(1)}</h3><p class="rm">Press play to watch it happen, tip by tip.</p>`; };
  root.querySelectorAll(".seg button").forEach(b => b.onclick = () => { market = b.dataset.m; root.querySelectorAll(".seg button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); reset(); });
  $("rp-play").onclick = async () => {
    if (playing) return reset();
    const my = ++token; playing = true; $("rp-play").textContent = "Stop";
    const rows = rowsFor();
    for (let i = 1; i <= rows.length; i++) { if (my !== token) return; draw(rows, i); card(rows[i - 1], i, rows.length); await sleep(reduced ? 0 : 420); }
    playing = false; $("rp-play").textContent = "Play again";
  };
  reset();
}

/* ---------- 2. Said hold, sold in minutes (US, SEC complaint) ---------- */
function dump(g, Q, D) {
  const root = $("dump-app"); if (!root || !D.events?.length) return;
  const toMin = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const groups = d3.groups(D.events, e => `${e.ticker}|${e.date}`).filter(([, ev]) => ev.length >= 6).sort((a, b) => b[1].length - a[1].length);
  root.innerHTML = `<div class="rp-top"><div class="seg" id="dp-seg">${groups.map(([k], i) => { const [t, d] = k.split("|"); return `<button data-k="${k}" aria-pressed="${i === 0}">$${t} · ${d.slice(5)}</button>`; }).join("")}</div><button class="btn sm" id="dp-play">Play minute by minute</button></div>
    <div class="dp-grid"><div class="dp-chart"><svg id="dp-svg" role="img" aria-label="Posts and sales by minute"></svg></div>
    <div class="dp-side"><div class="dp-counters"><div><b id="dp-posts">0</b><span>“buy / holding / adding” posts</span></div><div><b id="dp-sold" class="down">0</b><span>shares the posters sold</span></div><div><b id="dp-fast">–</b><span>fastest sale after a post</span></div></div><ol class="dp-feed" id="dp-feed"></ol></div></div>`;
  let key = groups[0][0], token = 0;
  const render = (upto) => {
    const ev = groups.find(([k]) => k === key)[1].slice().sort((a, b) => toMin(a.time) - toMin(b.time) || (a.kind === "POST" ? -1 : 1));
    const [ticker, date] = key.split("|");
    const pairs = g.run(Q.sold_while_promoting).filter(r => r.stock === ticker && r.date === date);
    const people = [...new Set(ev.map(e => e.influencer))];
    const t0 = toMin(ev[0].time) - 1, t1 = Math.max(...ev.map(e => toMin(e.time))) + 2;
    const W = 720, lane = 64, H = 40 + lane * people.length, ml = 96;
    const x = d3.scaleLinear([t0, t1], [ml, W - 12]), y = (p) => 30 + lane * people.indexOf(p) + lane / 2;
    const svg = d3.select("#dp-svg").attr("viewBox", `0 0 ${W} ${H}`); svg.selectAll("*").remove();
    const clock = upto == null ? t1 : upto;
    people.forEach(p => { svg.append("line").attr("x1", ml).attr("x2", W - 12).attr("y1", y(p)).attr("y2", y(p)).attr("stroke", "var(--line)"); svg.append("text").attr("x", 8).attr("y", y(p) + 4).attr("fill", "var(--ink-2)").attr("font-size", 12).attr("font-weight", 600).text(p.replace("Influencer ", "Influencer "));});
    for (let m = Math.ceil(t0 / 5) * 5; m <= t1; m += 5) svg.append("text").attr("x", x(m)).attr("y", 16).attr("text-anchor", "middle").attr("fill", "var(--ink-3)").attr("font-size", 10).text(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    const shown = ev.filter(e => toMin(e.time) <= clock);
    pairs.filter(pr => toMin(pr.posted) + pr.first_sale_after_min <= clock).forEach(pr => {
      const a = x(toMin(pr.posted)), b = x(toMin(pr.posted) + pr.first_sale_after_min), yy = y(pr.influencer);
      svg.append("path").attr("d", `M${a},${yy - 10} Q${(a + b) / 2},${yy - 34} ${b},${yy - 10}`).attr("fill", "none").attr("stroke", "var(--stop)").attr("stroke-width", 1.5).attr("opacity", .7);
      svg.append("text").attr("x", (a + b) / 2).attr("y", yy - 26).attr("text-anchor", "middle").attr("fill", "var(--stop)").attr("font-size", 10).attr("font-weight", 600).text(`+${pr.first_sale_after_min}m`);
    });
    const maxS = d3.max(ev, e => +e.shares || 0) || 1;
    shown.forEach(e => {
      const cx = x(toMin(e.time)), cy = y(e.influencer);
      if (e.kind === "POST") svg.append("circle").attr("cx", cx).attr("cy", cy).attr("r", 7).attr("fill", "var(--hit)").append("title").text(`${e.time} ${e.influencer}: ${e.says}`);
      else if (e.kind === "SELL") { const h = 8 + 26 * Math.sqrt((+e.shares || maxS / 3) / maxS); svg.append("rect").attr("x", cx - 4).attr("y", cy - h / 2).attr("width", 8).attr("height", h).attr("rx", 3).attr("fill", "var(--stop)").append("title").text(`${e.time} ${e.influencer} sold ${e.shares ? (+e.shares).toLocaleString("en-US") : "all"} shares`); }
      else svg.append("rect").attr("x", cx - 4).attr("y", cy - 6).attr("width", 8).attr("height", 12).attr("rx", 3).attr("fill", "var(--ink-3)");
    });
    if (upto != null) svg.append("line").attr("x1", x(clock)).attr("x2", x(clock)).attr("y1", 22).attr("y2", H - 4).attr("stroke", "var(--forest)").attr("stroke-width", 2);
    $("dp-posts").textContent = shown.filter(e => e.kind === "POST").length;
    $("dp-sold").textContent = d3.sum(shown.filter(e => e.kind === "SELL"), e => +e.shares || 0).toLocaleString("en-US");
    const vis = pairs.filter(pr => toMin(pr.posted) + pr.first_sale_after_min <= clock);
    $("dp-fast").textContent = vis.length ? `${d3.min(vis, p => p.first_sale_after_min)} min` : "–";
    $("dp-feed").innerHTML = shown.slice().reverse().slice(0, 9).map(e => `<li class="${e.kind.toLowerCase()}"><time>${esc(e.time)}</time> <b>${esc(e.influencer)}</b> ${e.kind === "POST" ? `posted <q>${esc(e.says)}</q>` : e.kind === "SELL" ? `<span class="down">sold ${e.shares ? (+e.shares).toLocaleString("en-US") : "all his"} shares</span>${e.price ? ` at $${e.price}` : ""}` : `bought ${(+e.shares).toLocaleString("en-US")} shares`} <a href="https://www.sec.gov/litigation/complaints/2022/comp-pr2022-221.pdf#page=${String(e.page).split("-")[0]}" target="_blank" rel="noopener">p${esc(e.page)}</a></li>`).join("");
    return [t0, t1];
  };
  root.querySelectorAll("#dp-seg button").forEach(b => b.onclick = () => { token++; key = b.dataset.k; root.querySelectorAll("#dp-seg button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); render(); });
  $("dp-play").onclick = async () => { const my = ++token; const [t0, t1] = render(0); for (let m = t0; m <= t1; m++) { if (my !== token) return; render(m); await sleep(reduced ? 0 : 520); } render(); };
  render();
}

/* ---------- 3. Live graph explorer ---------- */
function explorer(g, LABEL) {
  const root = $("graph-app"); if (!root) return;
  const COLORS = { Influencer: "#2a4232", Tip: "#6f9a78", Stock: "#c9952b", Verdict: "#9aa094", Channel: "#4e7154", SebiOrder: "#b5412f", Source: "#7d847a", Fact: "#946200" };
  const VC = { HIT_TARGET: "#2f7d4f", TARGET_PASSED_AT_ENTRY: "#2f7d4f", HIT_STOPLOSS: "#b5412f", STOP_PASSED_AT_ENTRY: "#b5412f", EXPIRED: "#c8941f" };
  root.innerHTML = `<div class="gx-top"><div class="seg" id="gx-seed"><button data-s="RING" aria-pressed="true">Start: the RBL copy ring</button><button data-s="AS">Start: Avadhut Sathe</button><button data-s="D">Start: Gary Deel (US, alleged)</button></div><span class="rm">Click any node to expand it. Drag to move.</span></div>
    <div class="gx-grid"><div class="gx-canvas"><svg id="gx-svg" viewBox="0 0 760 520"></svg></div><div class="gx-side"><p class="eyebrow">Last Cypher run</p><pre id="gx-cy"></pre><p class="rm" id="gx-stat"></p><div id="gx-node"></div></div></div>`;
  const nodes = new Map(), links = new Map();
  const name = (n) => { const p = n.props, L = n.labels[0];
    return L === "Tip" ? (nodes.size > 18 ? p.id : `${p.id} ${p.stock}`) : L === "Verdict" ? (LABEL[p.result] ?? p.result) : L === "Channel" ? p.name.replace(/^ASTA[ :-]*/, "").replace(/ \(\d+ members\)/, "") : L === "Stock" ? (p.symbol ?? p.name) : L === "SebiOrder" ? `SEBI ${p.kind?.replace("_", " ")} ${p.date ?? ""}` : L === "Source" ? p.id : L === "Fact" ? p.id : p.name ?? p.id; };
  const svg = d3.select("#gx-svg"), gL = svg.append("g"), gN = svg.append("g");
  const sim = d3.forceSimulation().force("link", d3.forceLink().id(d => d.id).distance(70).strength(.6)).force("charge", d3.forceManyBody().strength(-320)).force("center", d3.forceCenter(380, 260)).force("collide", d3.forceCollide(22)).on("tick", tick);
  function tick() {
    gL.selectAll("line").attr("x1", d => d.source.x).attr("y1", d => d.source.y).attr("x2", d => d.target.x).attr("y2", d => d.target.y);
    gL.selectAll("text").attr("x", d => (d.source.x + d.target.x) / 2).attr("y", d => (d.source.y + d.target.y) / 2);
    gN.selectAll("g.nd").attr("transform", d => `translate(${Math.max(20, Math.min(740, d.x))},${Math.max(20, Math.min(500, d.y))})`);
  }
  const show = (q, params, rows, ms) => { $("gx-cy").textContent = q.replace("$id", params.id ?? "$id"); $("gx-stat").textContent = `${rows} rows · ${ms.toFixed(1)} ms · Relate WASM in this tab`; };
  function render() {
    const L = [...links.values()], N = [...nodes.values()];
    gL.selectAll("line").data(L, d => d.key).join("line").attr("stroke", "var(--line)").attr("stroke-width", 1.4);
    gL.selectAll("text").data(L.length > 18 ? [] : L, d => d.key).join("text").text(d => d.type).attr("font-size", 8.5).attr("fill", "var(--ink-3)").attr("text-anchor", "middle");
    const sel = gN.selectAll("g.nd").data(N, d => d.id).join(enter => {
      const e = enter.append("g").attr("class", "nd").style("cursor", "pointer");
      e.append("circle").attr("r", d => d.labels[0] === "Influencer" ? 15 : d.labels[0] === "Tip" ? 9 : 11).attr("fill", d => d.labels[0] === "Verdict" ? (VC[d.props.result] ?? COLORS.Verdict) : COLORS[d.labels[0]] ?? "#999").attr("stroke", "var(--card)").attr("stroke-width", 2);
      e.append("text").attr("y", d => d.labels[0] === "Influencer" ? 28 : 22).attr("text-anchor", "middle").attr("font-size", 10).attr("fill", "var(--ink)").attr("paint-order", "stroke").attr("stroke", "var(--card)").attr("stroke-width", 3);
      e.append("title");
      e.on("click", (ev, d) => expand(d.id)).call(d3.drag().on("start", (ev, d) => { if (!ev.active) sim.alphaTarget(.3).restart(); d.fx = d.x; d.fy = d.y; }).on("drag", (ev, d) => { d.fx = ev.x; d.fy = ev.y; }).on("end", (ev, d) => { if (!ev.active) sim.alphaTarget(0); d.fx = null; d.fy = null; }));
      return e;
    });
    sel.select("text").text(d => name(d).slice(0, 24)); sel.select("title").text(d => `${d.labels[0]}: ${name(d)}`);
    sim.nodes(N); sim.force("link").links(L); sim.alpha(.8).restart();
  }
  const Qx = "MATCH (n)-[r]-(m) WHERE id(n) = $id\nRETURN id(m) AS id, labels(m) AS labels, properties(m) AS props,\n       type(r) AS type, id(startNode(r)) AS src\nLIMIT 40";
  function add(id, labels, props) { if (!nodes.has(id)) nodes.set(id, { id, labels, props, x: 380 + Math.random() * 40, y: 260 + Math.random() * 40 }); }
  function expand(id) {
    const t = performance.now(), rows = g.run(Qx, { id }), ms = performance.now() - t;
    for (const r of rows) { add(r.id, r.labels, r.props); const a = r.src === id ? id : r.id, b = r.src === id ? r.id : id; links.set(`${a}-${r.type}-${b}`, { key: `${a}-${r.type}-${b}`, source: a, target: b, type: r.type }); }
    show(Qx, { id }, rows.length, ms); render();
    const n = nodes.get(id);
    $("gx-node").innerHTML = `<p class="eyebrow" style="margin-top:14px">${esc(n.labels[0])}</p><h3 style="margin:0 0 6px">${esc(name(n))}</h3><dl>${Object.entries(n.props).filter(([k, v]) => v != null && !/^(at_min|f_i|scan_from|posted_min|open_min|close_min|mode)$/.test(k)).slice(0, 9).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v).slice(0, 160))}</dd>`).join("")}</dl>`;
  }
  function seed(s) {
    nodes.clear(); links.clear();
    const q = s === "RING" ? "MATCH (t:Tip {id: 'AS21'}) RETURN id(t) AS id, labels(t) AS labels, properties(t) AS props" : `MATCH (i:Influencer {id: '${s}'}) RETURN id(i) AS id, labels(i) AS labels, properties(i) AS props`;
    const r = g.run(q)[0]; add(r.id, r.labels, r.props); expand(r.id);
  }
  root.querySelectorAll("#gx-seed button").forEach(b => b.onclick = () => { root.querySelectorAll("#gx-seed button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); seed(b.dataset.s); });
  seed("RING");
}

/* ---------- 4. Ask the graph ---------- */
function ask(g) {
  const root = $("ask-app"); if (!root) return;
  const QS = [
    ["Which paid group carried the most tips?", "MATCH (c:Channel)-[:CARRIED]->(t:Tip)\nRETURN c.name AS paid_group, c.members AS members, count(t) AS tips\nORDER BY tips DESC LIMIT 8"],
    ["Which stocks were tipped most, and how did they do?", "MATCH (t:Tip)-[:ON]->(s:Stock), (t)-[:OUTCOME]->(v:Verdict)\nRETURN s.name AS stock, count(t) AS tips,\n  sum(CASE WHEN v.result IN ['HIT_TARGET','TARGET_PASSED_AT_ENTRY'] THEN 1 ELSE 0 END) AS targets_hit,\n  sum(CASE WHEN v.result IN ['HIT_STOPLOSS','STOP_PASSED_AT_ENTRY'] THEN 1 ELSE 0 END) AS stops_hit\nORDER BY tips DESC LIMIT 8"],
    ["What was the worst fall after a tip?", "MATCH (t:Tip)-[:OUTCOME]->(v:Verdict)\nWHERE v.max_loss_pct IS NOT NULL\nRETURN t.id AS tip, t.stock AS stock, t.posted_date AS posted, v.max_loss_pct AS worst_pct, v.result AS verdict\nORDER BY worst_pct LIMIT 8"],
    ["Who sold fastest after telling followers to buy? (US)", "MATCH (i:Influencer)-[p:SAID]->(s:Stock)<-[x:SOLD]-(i)\nWHERE x.at_min >= p.at_min AND x.at_min - p.at_min <= 10\nRETURN i.name AS influencer, count(DISTINCT p) AS posts_then_sold,\n  min(x.at_min - p.at_min) AS fastest_minutes\nORDER BY posts_then_sold DESC"],
    ["Which tips did members trade on, and how did those end?", "MATCH (c:Channel)-[m:MEMBERS_TRADED]->(t:Tip)-[:OUTCOME]->(v:Verdict)\nRETURN t.id AS tip, t.stock AS stock, v.result AS verdict, sum(m.buy + m.sell) AS member_orders\nORDER BY member_orders DESC LIMIT 8"],
    ["How many tips came after SEBI's warning?", "MATCH (i:Influencer)-[:POSTED]->(t:Tip), (i)-[:RULED_BY]->(o:SebiOrder)\nWHERE o.date <= t.posted_date\nRETURN o.kind AS sebi_action, o.date AS date, count(DISTINCT t) AS tips_posted_after\nORDER BY date"],
  ];
  root.innerHTML = `<div class="chips ask-chips">${QS.map((q, i) => `<button type="button" data-i="${i}">${esc(q[0])}</button>`).join("")}</div>
    <div class="ask-grid"><div><p class="eyebrow">Cypher (edit and run)</p><textarea id="ask-cy" spellcheck="false" aria-label="Cypher query"></textarea><button class="btn sm" id="ask-run" type="button">Run on the graph</button><p class="rm" id="ask-stat"></p></div><div class="panel scroll" id="ask-out"></div></div>`;
  const run = () => {
    const q = $("ask-cy").value; const t = performance.now();
    try { const rows = g.run(q), ms = performance.now() - t; const cols = rows.length ? Object.keys(rows[0]) : [];
      $("ask-stat").textContent = `${rows.length} rows in ${ms.toFixed(1)} ms · Relate WASM, in this tab, no server`;
      $("ask-out").innerHTML = rows.length ? `<table class="ftab"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${esc(typeof r[c] === "object" && r[c] !== null ? JSON.stringify(r[c]).slice(0, 120) : r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="rm">No rows.</p>`;
    } catch (e) { $("ask-stat").textContent = "Relate says: " + e.message; $("ask-out").innerHTML = ""; }
  };
  root.querySelectorAll(".ask-chips button").forEach(b => b.onclick = () => { root.querySelectorAll(".ask-chips button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); $("ask-cy").value = QS[+b.dataset.i][1]; run(); });
  $("ask-run").onclick = run;
  root.querySelector(".ask-chips button").click();
}

/* ---------- 5. Relate console: every query this page ran ---------- */
function consolePanel(g) {
  const btn = document.createElement("button"); btn.className = "rc-btn"; btn.type = "button";
  const panel = document.createElement("aside"); panel.className = "rc-panel"; panel.hidden = true;
  document.body.append(btn, panel);
  const upd = () => { const L = g.log, tot = L.reduce((s, x) => s + x.ms, 0);
    btn.innerHTML = `<i></i>Relate · ${L.length} queries · ${tot.toFixed(0)} ms`;
    if (!panel.hidden) panel.innerHTML = `<div class="rc-head"><b>Relate console</b><span>${L.length} Cypher statements run in this tab · ${tot.toFixed(0)} ms total · no server</span><button type="button" aria-label="Close">✕</button></div><ol>${L.slice().reverse().slice(0, 60).map(x => `<li><code>${esc(x.q.replace(/^\s*\/\/.*$/gm, "").replace(/\s+/g, " ").trim().slice(0, 140))}</code><span>${x.rows} rows · ${x.ms.toFixed(1)} ms</span></li>`).join("")}</ol>`;
    panel.querySelector("button")?.addEventListener("click", () => { panel.hidden = true; }); };
  btn.onclick = () => { panel.hidden = !panel.hidden; upd(); };
  g.onrun = upd; upd();
}
