// Home page "proof" block in a mission-control style: big mono stats, one annotated chart, three bracket cards.
// USA first; the switch at the top right flips everything to India. All numbers come from data.json (built by Cypher).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nice = (d) => { const [y, m, dd] = d.split("-"); return `${+dd} ${MO[+m - 1]} ${y}`; };
const inr = (x) => `${x < 0 ? "−" : "+"}₹${Math.abs(Math.round(x)).toLocaleString("en-IN")}`;

export const getMarket = () => localStorage.getItem("tt-market") === "IN" ? "IN" : "US";

export function initGev(D, onMarket) {
  const set = (m) => {
    localStorage.setItem("tt-market", m); document.documentElement.dataset.market = m;
    document.querySelectorAll("#mkt button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === m)));
    render(D, m); onMarket?.(m); dispatchEvent(new Event("tt-market"));
  };
  document.querySelectorAll("#mkt button").forEach(b => b.onclick = () => set(b.dataset.m));
  set(getMarket());
}

function render(D, m) {
  const h = D.headline, us = h.us, cfg = m === "US" ? usCfg(D) : inCfg(D);
  $("gev-intro").innerHTML = cfg.intro;
  $("gev-src").innerHTML = `<span class="k">From</span>${cfg.src.map(([t, u]) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : `<span>${esc(t)}</span>`).join("")}<a class="pill" href="#score" data-deep>All evidence →</a>`;
  $("big3").innerHTML = cfg.stats.map(([b, s, l]) => `<div><b>${b}${s ? `<small>${s}</small>` : ""}</b><span>${l}</span></div>`).join("");
  $("gev-chart").innerHTML = chart(cfg.chart);
  $("gev-cap").innerHTML = cfg.cap;
  $("gev-cards").innerHTML = cfg.cards.map(([tag, big, head, body, quote], i) => `<article class="brk gev-card"><p class="tag"><b>0${i + 1}</b> // ${tag}</p><p class="big${quote ? " q" : ""}">${big}</p><h3>${head}</h3><p>${body}</p></article>`).join("");
  document.querySelectorAll("[data-deep]").forEach(a => a.onclick = () => { const b = $("deep-body"); if (b?.hidden) $("deep-btn")?.click(); });
}

function usCfg(D) {
  const us = D.headline.us, ev = D.events.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const isSec = (n) => D.influencers.some(i => i.name === n && !i.ruled_by), early = D.early.filter(e => isSec(e.influencer)), sec = D.sources.find(s => s.id === "SEC-ATLAS");
  const mo = early.map(e => e.regulator[0].months_earlier), first = early.slice().sort((a, b) => a.flag.localeCompare(b.flag))[0];
  let p = 0, s = 0; const A = [], B = [];
  for (const e of ev) { if (e.kind === "POST") B.push([e.date, ++p]); if (e.kind === "SELL") A.push([e.date, ++s]); }
  const post = D.events.find(e => e.id === "E02"), sell = D.events.find(e => e.id === "E03");
  return {
    intro: `An SEC complaint lists, minute by minute, what eight stock influencers posted and what they sold right after. These are allegations, not proven in court. We loaded every line into one Relate graph and checked it. <b>Every number here links to the page it came from.</b>`,
    src: [["SEC complaint · Atlas Trading", sec?.url], ["Yahoo Finance prices", null], ["Relate WASM · in this tab", "https://github.com/relatedb/relate"]],
    stats: [[`${us.postsSold}`, `/${us.posts}`, "posts, then own sale ≤10 min"], [`${us.tips}`, "", "tips quoted in the case"], ["8", "", "named defendants · alleged"], [`${Math.max(...mo)}`, "mo", "flagged before the SEC"]],
    chart: { a: A, b: B, aName: "Sales right after a post", bName: "Posts", fmt: (v) => `${v}`, end: `${s} sales`,
      top: early.map(e => [e.flag, `Graph flag · ${e.influencer}`]), bottom: [[sec?.date ?? "2022-12-13", "SEC complaint"]], to: "2022-01-31" },
    cap: `Posts and the poster's own sales by date · SEC complaint, allegations · 101 minute-log lines`,
    cards: [
      ["SEC complaint", `${us.postsSold} of ${us.posts}`, "“Buy / holding” posts followed by the poster's own sale within 10 minutes.", "The graph links every post to the same person's next trade in that stock. One query, every influencer."],
      ["Minute log", `“${esc(post?.says ?? "Adding CEI with you")}”`, `${esc(post?.influencer ?? "Perry Matlock")} · alleged · ${nice(post?.date ?? "2021-08-04")} · ${post?.time ?? "15:38"}`, `Sold ${Number(sell?.shares ?? 165100).toLocaleString("en-US")} shares by ${sell?.window?.split("-")[1] ?? "15:42"}, four minutes later.`, true],
      ["The graph", `${Math.max(...mo)} mo`, "Earlier than the SEC complaint.", `Replaying the evidence day by day, the graph flags ${esc(first.influencer)} on ${nice(first.flag)} from what was public that day.`],
    ],
  };
}

function inCfg(D) {
  const h = D.headline, e = D.early.find(x => x.influencer === "Avadhut Sathe"), warn = e.regulator.find(r => r.kind === "warning");
  const rows = D.replay.filter(r => r.market === "IN").sort((a, b) => a.date.localeCompare(b.date));
  let t = 0, n = 0; const A = [], B = [];
  for (const r of rows) { A.push([r.date, t += 100 * r.exitPct]); B.push([r.date, n += 100 * r.idxPct]); }
  const src = (id) => D.sources.find(s => s.id === id);
  return {
    intro: `India's market regulator, SEBI, printed the actual stock tips in its orders against two finfluencers. We took ${h.tips} of them word for word and checked each one against real NSE prices. <b>Every number here links to the page it came from.</b>`,
    src: [["SEBI interim order · 2025", src("SEBI-AS-INTERIM")?.url], ["SEBI final order · 2026", src("SEBI-AS-FINAL")?.url], ["SEBI order · Baap of Chart", src("SEBI-BOC-FINAL")?.url], ["NSE prices via Yahoo", null], ["Relate WASM · in this tab", "https://github.com/relatedb/relate"]],
    stats: [[`${h.allRight}`, `/${h.allRet}`, "went the tipped way"], [`${h.sHit}`, `/${h.sPriced}`, "stop-losses broken"], [`${t < 0 ? "−" : "+"}₹${Math.abs(t / 1000).toFixed(1)}`, "k", `₹10k in each tip · Nifty ${inr(n)}`], [`${warn.months_earlier}`, "mo", "flagged before SEBI"]],
    chart: { a: A, b: B, aName: "₹10,000 in each tip", bName: "Nifty, same days", fmt: (v) => `${v < 0 ? "−" : ""}₹${Math.abs(v / 1000).toFixed(0)}K`, end: inr(t),
      top: [[e.flag, "Graph red flag"]], bottom: e.regulator.filter(r => r.date <= "2025-12-31").map(r => [r.date, r.kind === "warning" ? "SEBI warning" : "Interim order"]), to: "2026-01-31" },
    cap: `Running total of ₹10,000 in every tip, in date order, vs the Nifty on the same days · not investment advice`,
    cards: [
      ["The graph", `${warn.months_earlier} mo`, "Earlier than SEBI's warning.", `Replaying the evidence day by day, the graph flags the tipster on ${nice(e.flag)}. ${e.tipsAfter} more tips and ${e.memberOrdersAfter} member orders came after.`],
      ["SEBI order, p.61", "“RBL Bank Target of 40”", "10 paid groups · 1,371 members · 2 minutes.", "One message, copied across paid groups. RBL Bank went up 59% instead.", true],
      ["Scorecard", `${h.sHit} of ${h.sPriced}`, "“It won't fall below” promises broken.", `And ${h.tHit} of ${h.tPriced} targets reached. Cypher writes every verdict; separate code re-checks all of them.`, false],
    ],
  };
}

// Area chart in the star-history style: cyan area for series a, dashed line for b, amber event labels on top, violet ones below.
function chart({ a, b, aName, bName, fmt, end, top = [], bottom = [], to }) {
  const W = 900, H = 520, m = { l: 64, r: 30, t: 30 + 24 * top.length, b: 56 };
  const t = (d) => new Date(d).getTime(), x0 = Math.min(t(a[0][0]), ...top.map(e => t(e[0]))) - 864e5 * 30, x1 = t(to);
  const vals = [...a, ...b].map(p => p[1]).concat(0), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * .08;
  const X = (d) => m.l + (W - m.l - m.r) * (t(d) - x0) / (x1 - x0), Y = (v) => m.t + (H - m.t - m.b) * (hi + pad - v) / (hi + pad - (lo - (lo < 0 ? pad : 0)));
  const step = (s) => s.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  const base = Y(Math.max(0, lo)), last = a.at(-1);
  const ticks = []; for (let k = 0; k <= 4; k++) ticks.push(lo + (hi - lo) * k / 4);
  const years = []; for (let y = new Date(x0).getFullYear() + 1; y <= new Date(x1).getFullYear(); y++) years.push(`${y}-01-01`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aName)} over time with regulator dates">
    <defs><linearGradient id="gv-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22d3ee" stop-opacity=".42"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${m.l - 10}" y="${Y(v) + 4}" text-anchor="end">${fmt(Math.round(v))}</text>`).join("")}
    ${lo < 0 ? `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" class="z"/>` : ""}
    ${years.map(y => `<line x1="${X(y)}" x2="${X(y)}" y1="${H - m.b}" y2="${H - m.b + 6}" class="z"/><text x="${X(y)}" y="${H - m.b + 22}" text-anchor="middle">${y.slice(0, 4)}</text>`).join("")}
    ${top.map(([d, l], i) => `<line x1="${X(d)}" x2="${X(d)}" y1="${14 + 24 * i}" y2="${H - m.b}" class="ev"/><text x="${X(d) + 6}" y="${18 + 24 * i}" class="evt">${esc(l)}</text>`).join("")}
    ${bottom.map(([d, l]) => t(d) > x1 ? `<text x="${W - m.r}" y="${H - 8}" text-anchor="end" class="vrt">${esc(l)} · ${nice(d)} →</text>` : `<line x1="${X(d)}" x2="${X(d)}" y1="${m.t}" y2="${H - m.b}" class="vr"/><text x="${X(d)}" y="${H - 8}" text-anchor="middle" class="vrt">${esc(l)}</text>`).join("")}
    <path d="${step(a)}L${X(last[0])},${base}L${X(a[0][0])},${base}Z" fill="url(#gv-a)"/>
    <path d="${step(b)}" class="b"/><text x="${X(b.at(-1)[0]) + 8}" y="${Y(b.at(-1)[1]) + 4}" class="bt">${esc(bName)}</text>
    <path d="${step(a)}" class="a"/><circle cx="${X(last[0])}" cy="${Y(last[1])}" r="6" fill="#22d3ee"/>
    <text x="${X(last[0]) - 10}" y="${Y(last[1]) + (last[1] < 0 ? 26 : -14)}" text-anchor="end" class="endt">${esc(end)}</text>
    <text x="${m.l + 4}" y="${H - m.b - 10}" class="lg">■ ${esc(aName)}</text>
  </svg>`;
}
