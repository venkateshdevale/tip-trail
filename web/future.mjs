// "Live now" and "What could happen next", shared by the tip checker and the Command Center.
// Live: today's price from /api/live (local server or relay). Future: NOT a forecast; Relate walks every past N-day stretch
// of the stock's own price path ((:Bar)-[:NEXT*1..N]->) and the spread of what happened is drawn forward from today's price.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export async function fetchLive(api, symbol, market) {
  const r = await fetch(`${api}/api/live?symbol=${encodeURIComponent(symbol)}&market=${market}`);
  if (!r.ok) throw new Error("live price unavailable");
  return r.json();
}

// bars: [{c}] full daily history (split-adjusted). Returns percentiles of return by day ahead, computed by Cypher.
export function computeFan({ RelateDb, Q }, bars, H = 20) {
  const db = new RelateDb(), t0 = performance.now();
  const run = (q, p = null) => { const env = JSON.parse(db.execute(q, p ? JSON.stringify(p) : null)); if (env.error) throw new Error(env.error); return env.rows; };
  run("CREATE INDEX bar_i IF NOT EXISTS FOR (b:Bar) ON (b.i)");
  run("UNWIND $rows AS x CREATE (:Bar {i: x.i, c: x.c})", { rows: bars.map((b, i) => ({ i, c: b.c })) });
  run(Q.odds_link);
  const h = Math.min(60, H), rows = run(Q.fan, { h, last: bars.length - 1 - h });
  db.free?.();
  return { rows, ms: performance.now() - t0, days: rows[0]?.n ?? 0, from: bars[0]?.date };
}

// SVG fan: price bands forward from `price`, with optional target / stop-loss lines (same units as price).
export function fanSVG(fan, price, { target = null, stop = null, cur = "₹", W = 520, H = 210, dark = false } = {}) {
  const rows = fan.rows; if (!rows.length) return "";
  const pts = [{ day: 0, p05: 0, p25: 0, p50: 0, p75: 0, p95: 0 }, ...rows];
  const lv = [price * (1 + Math.min(...rows.map(r => r.p05))), price * (1 + Math.max(...rows.map(r => r.p95))), target, stop].filter(v => v != null);
  const lo = Math.min(...lv) * .98, hi = Math.max(...lv) * 1.02, m = { l: 52, r: 86, t: 12, b: 22 };
  const X = (d) => m.l + (W - m.l - m.r) * d / rows.at(-1).day, Y = (v) => m.t + (H - m.t - m.b) * (hi - v) / (hi - lo);
  const band = (a, b) => pts.map(p => `${X(p.day)},${Y(price * (1 + p[a]))}`).join(" ") + " " + pts.slice().reverse().map(p => `${X(p.day)},${Y(price * (1 + p[b]))}`).join(" ");
  const ink = dark ? "#cfe3ee" : "var(--ink-2, #4b5249)", grid = dark ? "#16303f" : "var(--line, #e4e2d6)";
  const lvl = (v, col, label) => v == null ? "" : `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${col}" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${W - m.r + 6}" y="${Y(v) + 4}" font-size="11" fill="${col}" font-weight="600">${label} ${cur}${(+v).toFixed(v < 100 ? 2 : 0)}</text>`;
  const end = rows.at(-1);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Range of past outcomes drawn forward from today's price">
    ${[lo, (lo + hi) / 2, hi].map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${grid}"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="10" fill="${ink}">${cur}${v.toFixed(v < 100 ? 1 : 0)}</text>`).join("")}
    <polygon points="${band("p95", "p05")}" fill="#43a5ff" opacity=".14"/>
    <polygon points="${band("p75", "p25")}" fill="#43a5ff" opacity=".28"/>
    <polyline points="${pts.map(p => `${X(p.day)},${Y(price * (1 + p.p50))}`).join(" ")}" fill="none" stroke="#43a5ff" stroke-width="2"/>
    ${lvl(target, "#2fbf6a", "Target")}${lvl(stop, "#e5484d", "Stop")}
    <circle cx="${X(0)}" cy="${Y(price)}" r="4.5" fill="#ffb44a"/><text x="${X(0) + 8}" y="${Y(price) - 8}" font-size="11" fill="#ffb44a" font-weight="600">Now ${cur}${(+price).toFixed(2)}</text>
    <text x="${X(end.day)}" y="${H - 6}" text-anchor="end" font-size="10" fill="${ink}">${end.day} trading days ahead</text><text x="${m.l}" y="${H - 6}" font-size="10" fill="${ink}">today</text>
    <text x="${W - m.r + 6}" y="${Y(price * (1 + end.p95)) + 4}" font-size="10" fill="${ink}">best 5%</text><text x="${W - m.r + 6}" y="${Y(price * (1 + end.p50)) + 4}" font-size="10" fill="${ink}">middle</text><text x="${W - m.r + 6}" y="${Y(price * (1 + end.p05)) + 4}" font-size="10" fill="${ink}">worst 5%</text>
  </svg>`;
}

export function fanText(fan, price, cur = "₹") {
  const e = fan.rows.at(-1); if (!e) return "";
  const v = (p) => `${cur}${(price * (1 + p)).toFixed(price < 100 ? 2 : 0)}`;
  return `In ${fan.days.toLocaleString("en-IN")} past ${e.day}-day stretches since ${String(fan.from).slice(0, 4)}, the middle half ended between <b>${v(e.p25)}</b> and <b>${v(e.p75)}</b>; 9 in 10 between <b>${v(e.p05)}</b> and <b>${v(e.p95)}</b>.`;
}

export function liveHTML(L, { entry = null, target = null, stop = null, dir = "LONG", cur = "₹", name = "" } = {}) {
  const sg = dir === "LONG" ? 1 : -1, pct = (a, b) => ((a - b) * 100 / b);
  const since = entry ? sg * pct(L.price, entry) : null, toT = target ? sg * pct(target, L.price) : null, toS = stop ? sg * pct(L.price, stop) : null;
  const hitT = target && (dir === "LONG" ? L.dayHigh >= target : L.dayLow <= target), hitS = stop && (dir === "LONG" ? L.dayLow <= stop : L.dayHigh >= stop);
  const when = new Date(L.time * 1000).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });
  const spark = L.minutes?.length > 2 ? (() => { const c = L.minutes.map(m => m.c), lo = Math.min(...c), hi = Math.max(...c) || 1, w = 160, h = 34; return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><polyline fill="none" stroke="${c.at(-1) >= c[0] ? "#2fbf6a" : "#e5484d"}" stroke-width="1.6" points="${c.map((v, k) => `${(w * k / (c.length - 1)).toFixed(1)},${(h - 2 - (h - 4) * (v - lo) / (hi - lo || 1)).toFixed(1)}`).join(" ")}"/></svg>`; })() : "";
  return `<div class="live-row"><span class="live-dot ${L.open ? "on" : ""}"></span><b>${esc(name)} ${cur}${(+L.price).toFixed(2)}</b><span class="dim">${L.open ? "market open · updates every minute" : `market closed · last ${when}`}</span>${spark}</div>
    <div class="live-kv">${since != null ? `<span>Since the tip <b class="${since >= 0 ? "up" : "down"}">${since >= 0 ? "+" : ""}${since.toFixed(1)}%</b></span>` : ""}${toT != null ? `<span>To target <b>${toT > 0 ? toT.toFixed(1) + "% away" : "reached"}</b></span>` : ""}${toS != null ? `<span>To stop-loss <b class="${toS <= 0 ? "down" : ""}">${toS > 0 ? toS.toFixed(1) + "% away" : "broken"}</b></span>` : ""}</div>
    ${hitT || hitS ? `<p class="live-flag">${hitT ? "🎯 Today's range touched the target." : ""} ${hitS ? "⚠ Today's range touched the stop-loss." : ""} <span class="dim">(live and provisional; the verdict updates after the close)</span></p>` : ""}`;
}
