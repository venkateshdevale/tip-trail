// npm run check: the whole pipeline in one command.
//   tips (SEBI orders + your own CSVs) -> NSE prices (fetched now, cached) -> Relate graph -> verdicts in Cypher
//   -> the same verdicts again in plain JS (must agree) -> copy rings, timeline -> RESULTS.md, MISSES.md, web/data.json
// Not investment advice. Past outcomes only.
import fs from "node:fs";
import { readCsv } from "./csv.mjs";
import { getBars, adjFactor } from "./prices.mjs";
import { Graph } from "./db.mjs";
import { parseQueries, loadGraph, loadBarsAndJudge, minutesOf } from "./load.mjs";
import { judge } from "./verdict.mjs";
import { buildOntology } from "./ontology.mjs";

const refresh = process.argv.includes("--refresh");
const D = (f) => readCsv(`data/${f}`);
const Q = parseQueries(fs.readFileSync("cypher/tiptrail.cypher", "utf8"));
const num = (x) => x == null ? null : +x;
const t0 = Date.now();

// 1. Tips: SEBI orders + optional entrant files (same columns): data/my_tips.csv, data/telegram_tips.csv
const HOURS = { IN: [555, 930], US: [570, 960] };   // local exchange open/close, minutes after midnight
const rawTips = [...D("tips.csv"), ...D("us_tips.csv"), ...D("my_tips.csv"), ...D("telegram_tips.csv")].map(t => ({ ...t, market: t.market ?? "IN" }));
const events = D("us_events.csv");
const sources = [...D("sources.csv"), ...D("my_sources.csv")];
const influencers = [...D("influencers.csv"), ...D("my_influencers.csv")];
const channels = [...D("channels.csv"), ...D("my_channels.csv")];
const postings = [...D("postings.csv"), ...D("my_postings.csv")];
const adjustments = D("adjustments.csv");

// "No quote, no tip": every number we use must appear in the quoted words.
const misses = [];
const quoteOk = (t) => ["entry", "target", "stoploss"].every(k => t[k] == null || (t.quote ?? "").replace(/,/g, "").includes(String(+t[k])) || (t.quote ?? "").includes(t[k]));
const tips0 = rawTips.filter(t => { if (quoteOk(t)) return true; misses.push({ id: t.id, stage: "quote check", why: "a number in the tip is not in its quote" }); return false; });

// 2. Prices
const symbols = [...new Set(tips0.map(t => t.symbol))];
const marketOf = Object.fromEntries(tips0.map(t => [t.symbol, t.market]));
const series = {};
for (const s of symbols) {
  try { series[s] = await getBars(s, { refresh, market: marketOf[s] }); }
  catch (e) { misses.push({ id: s, stage: "price fetch", why: e.message }); }
}
// 3. Adjust levels into the price series' units, with a sanity check against the price on the day.
const tips = [];
for (const t of tips0) {
  const S = series[t.symbol];
  const base = { ...t, entry_raw: num(t.entry), target_raw: num(t.target), stoploss_raw: num(t.stoploss), horizon: +(t.horizon_days ?? t.horizon ?? 20), posted_min: minutesOf(t.posted_time), open_min: HOURS[t.market][0], close_min: HOURS[t.market][1] };
  if (!S) { tips.push({ ...base, entry: null, target: null, stoploss: null, adj_factor: null, adj_note: "no price series" }); continue; }
  const { factor, used } = adjFactor(S.splits, adjustments, t.symbol, t.posted_date);
  const a = (x) => x == null ? null : Math.round(+x / factor * 10000) / 10000;
  const tip = { ...base, entry: a(t.entry), target: a(t.target), stoploss: a(t.stoploss), adj_factor: factor, adj_note: used.join("; ") || null };
  // entry/stop-loss must sit near that day's price; a target may be far (e.g. "RBL to 40" from 81), so it gets a wider band
  const near = tip.entry ?? tip.stoploss, ref = near ?? tip.target, band = near != null ? [0.6, 1.67] : [0.4, 2.5];
  const day = S.bars.find(b => b.date >= t.posted_date);
  if (ref != null && day) {
    const ratio = ref / day.c;
    if (ratio < band[0] || ratio > band[1]) { misses.push({ id: t.id, stage: "level check", why: `stated level ${ref} vs close ${day.c} on ${day.date} (x${ratio.toFixed(2)}): corporate action not accounted for` }); tip.symbol = t.symbol; tip.level_check = "FAILED"; }
  }
  tips.push(tip);
}
const judged = tips.filter(t => t.level_check !== "FAILED");
// bars: global index per symbol; load only the windows the tips need
const barsBySymbol = {}, needBySymbol = {};
for (const t of judged) {
  const S = series[t.symbol]; if (!S) continue;
  S.bars.forEach((b, i) => b.i = i);
  const k = S.bars.findIndex(b => b.date >= t.posted_date);
  if (k < 0) continue;
  const lo = Math.max(0, k - 2), hi = Math.min(S.bars.length - 1, k + 2 * t.horizon + 5);
  needBySymbol[t.symbol] = needBySymbol[t.symbol] ?? new Set();
  for (let i = lo; i <= hi; i++) needBySymbol[t.symbol].add(i);
}
for (const [s, set] of Object.entries(needBySymbol)) barsBySymbol[s] = [...set].sort((a, b) => a - b).map(i => series[s].bars[i]);

// 4. Graph
const data = { sources, influencers, channels, postings, events, tips: judged, followers: D("followers.csv"), selfTrades: D("self_trades.csv"), facts: D("facts.csv") };
const g = new Graph("ontology");
const tl = Date.now();
loadGraph(g, data, Q);
loadBarsAndJudge(g, barsBySymbol, Q);
const graphMs = Date.now() - tl;
const verdicts = g.run(Q.verdict_rows);
// Store the ontology inside the database (Relate preview feature) and keep a copy for AI tools and the .rl bundle.
g.run("CALL db.ontology.set($o)", { o: JSON.stringify(buildOntology(g)) });
fs.mkdirSync("ontology", { recursive: true });
fs.writeFileSync("ontology/tip-trail.ontology.yaml", g.run("CALL db.ontology.get()")[0].ontology);

// 5. Same verdicts in plain JS; must agree
const disagree = [];
for (const t of judged) {
  const js = judge(t, barsBySymbol[t.symbol] ?? []);
  const cy = verdicts.find(v => v.id === t.id);
  const same = cy && cy.result === js.result && ["entry_px", "max_gain_pct", "max_loss_pct", "return_at_horizon_pct", "days", "window_end", "entry_date", "resolved_on"].every(k => (cy[k] ?? null) === null ? (js[k] ?? null) === null : (typeof cy[k] === 'string' ? cy[k] === js[k] : Math.abs(cy[k] - js[k]) < 0.011));
  if (!same) disagree.push({ id: t.id, cypher: cy, js });
}

// 6. Queries for the write-up
const counts = g.run(Q.outcome_counts);
const rings = g.run(Q.copy_rings);
const ringCh = g.run(Q.ring_channels);
const timeline = g.run(Q.before_sebi);
const fu = g.run(Q.followed_unbacked);
const nodes = g.run("MATCH (n) RETURN count(n) AS n")[0].n, rels = g.run("MATCH ()-[r]->() RETURN count(r) AS n")[0].n;

const V = Object.fromEntries(verdicts.map(v => [v.id, v]));
const res = (t) => V[t.id]?.result;
const pct = (a, b) => b ? `${(100 * a / b).toFixed(0)}%` : "n/a";
const n = (arr, f) => arr.filter(f).length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const round2 = (x) => Math.round(x * 100) / 100;
// Headline numbers for one market. The baseline (JS, supplementary) is the market index over the same days.
async function stats(sub, indexSym, market) {
  const leveled = sub.filter(t => t.target != null || t.stoploss != null);
  const withT = sub.filter(t => t.target != null), withS = sub.filter(t => t.stoploss != null);
  const priced = sub.filter(t => !["NO_PRICE", "NOT_TRIGGERED"].includes(res(t)));
  const lev = leveled.filter(t => priced.includes(t));
  const H = { tips: sub.length, judged: sub.length, priced: priced.length, leveled: lev.length,
    hitT: n(lev, t => res(t) === "HIT_TARGET"), hitS: n(lev, t => res(t) === "HIT_STOPLOSS"), exp: n(lev, t => res(t) === "EXPIRED"),
    passed: n(lev, t => /PASSED_AT_ENTRY/.test(res(t))), both: n(lev, t => res(t) === "BOTH_SAME_DAY") };
  const tPriced = withT.filter(t => priced.includes(t)), sPriced = withS.filter(t => priced.includes(t));
  const tHit = n(tPriced, t => res(t) === "HIT_TARGET" || res(t) === "TARGET_PASSED_AT_ENTRY");
  const sHit = n(sPriced, t => res(t) === "HIT_STOPLOSS" || res(t) === "STOP_PASSED_AT_ENTRY");
  const allRet = priced.filter(t => V[t.id].return_at_horizon_pct != null);
  const allRight = n(allRet, t => V[t.id].return_at_horizon_pct > 0);
  const medRet = median(allRet.map(t => V[t.id].return_at_horizon_pct));
  const idxS = series[indexSym] ?? await getBars(indexSym, { refresh, market });
  const nIdx = new Map(idxS.bars.map(b => [b.date, b]));
  const vsIndex = [];
  for (const t of allRet) {
    const v = V[t.id]; if (t.symbol.startsWith("^")) continue;
    const a = nIdx.get(v.entry_date), z = nIdx.get(v.window_end); if (!a || !z) continue;
    const idx = (z.c - a.c) * 100 / a.c * (t.direction === "LONG" ? 1 : -1);
    vsIndex.push({ id: t.id, tip: v.return_at_horizon_pct, index: round2(idx), excess: round2(v.return_at_horizon_pct - idx) });
  }
  const beat = n(vsIndex, x => x.excess > 0), medEx = median(vsIndex.map(x => x.excess));
  return { H, priced, tPriced, tHit, sPriced, sHit, allRet, allRight, medRet, vsIndex, beat, medEx, nIdx };
}
const IN = await stats(judged.filter(t => t.market === "IN"), "^NSEI", "IN");
const US = await stats(judged.filter(t => t.market === "US"), "^GSPC", "US");
const { H, priced, tPriced, tHit, sPriced, sHit, allRet, allRight, medRet, vsIndex, beat, medEx } = IN;

// Replay data (JS, supplementary): put 10,000 into every priced tip, exit at the verdict
// (target or stop-loss level, else the window-end close), against the same money in the market index for the same days.
// Shipped to the page as % moves only (no prices).
const replay = [];
for (const t of judged) {
  const v = V[t.id]; if (!v || v.entry_px == null || ["NOT_TRIGGERED", "NO_PRICE", "OPEN"].includes(v.result)) continue;
  const bars = barsBySymbol[t.symbol] ?? [], sg = t.direction === "LONG" ? 1 : -1;
  const startI = bars.find(b => b.date === v.entry_date)?.i; if (startI == null) continue;
  const endDate = v.resolved_on ?? v.window_end ?? v.entry_date;
  const path = bars.filter(b => b.i >= startI && b.date <= endDate).map(b => round2(sg * (b.c - v.entry_px) * 100 / v.entry_px));
  let exitPct = v.return_at_horizon_pct;
  if (v.result === "HIT_TARGET") exitPct = round2(sg * (t.target - v.entry_px) * 100 / v.entry_px);
  else if (v.result === "HIT_STOPLOSS") exitPct = round2(sg * (t.stoploss - v.entry_px) * 100 / v.entry_px);
  else if (/PASSED_AT_ENTRY/.test(v.result)) exitPct = 0;
  if (path.length) path[path.length - 1] = exitPct;
  const M = t.market === "US" ? US : IN, a = M.nIdx.get(v.entry_date), z = M.nIdx.get(endDate);
  const idxPct = a && z && !t.symbol.startsWith("^") ? round2((z.c - a.c) * 100 / a.c) : 0;
  replay.push({ id: t.id, market: t.market, date: t.posted_date, stock: t.stock, direction: t.direction, result: v.result, exitPct, idxPct, days: path.length, path });
}
replay.sort((a, b) => a.date.localeCompare(b.date));
// Early-warning backtest (the "would the graph have warned people earlier?" test).
// Rule, fixed in RULES below: India = a copy ring to 5+ paid groups AND 5+ resolved tips with levels where misses >= hits.
// US = 3+ posts each followed by the poster's own sale of that stock within 10 minutes. A signal counts from the day it was knowable.
const RULE = { ringGroups: 5, minResolved: 5, usSoldAfter: 3 };
const signals = g.run(Q.warning_signals);
const actions = { "Avadhut Sathe": sources.filter(x => x.id.startsWith("SEBI-AS")).map(x => ({ kind: x.kind, date: x.date, id: x.id })) };
const secDate = sources.find(x => x.id === "SEC-ATLAS")?.date;
const monthsBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / (30.44 * 864e5));
const early = [];
for (const name of [...new Set(signals.map(x => x.influencer))]) {
  const sig = signals.filter(x => x.influencer === name).sort((a, b) => a.known_on.localeCompare(b.known_on));
  let hits = 0, misses = 0, ring = null, sold = 0, flag = null, why = null;
  for (const x of sig) {
    if (x.signal === "hit") hits++; else if (x.signal === "miss") misses++; else if (x.signal === "ring") ring ??= x; else if (x.signal === "sold_after_post") sold++;
    if (!flag && ring && hits + misses >= RULE.minResolved && misses >= hits) { flag = x.known_on; why = `copy ring (${ring.evidence}, ${ring.known_on}) + ${misses} of ${hits + misses} resolved tips missed`; }
    if (!flag && sold >= RULE.usSoldAfter) { flag = x.known_on; why = `${sold} posts followed by own sale within 10 minutes`; }
  }
  if (!flag) continue;
  const regs = actions[name] ?? (secDate ? [{ kind: "SEC complaint", date: secDate, id: "SEC-ATLAS" }] : []);
  const after = judged.filter(t => t.influencer === name && t.posted_date > flag);
  const followersAfter = D("followers.csv").filter(f => after.some(t => t.id === f.tip_id)).reduce((a, f) => a + +f.members_buy + +f.members_sell, 0);
  early.push({ influencer: name, flag, why, regulator: regs.map(r => ({ ...r, months_earlier: monthsBetween(flag, r.date) })).sort((a, b) => a.date.localeCompare(b.date)), tipsAfter: after.length, memberOrdersAfter: followersAfter });
}
const usSold = g.run(Q.sold_while_promoting), usRings = g.run(Q.echo_rings), usSum = g.run(Q.us_summary)[0];
const warn = sources.find(s => s.id === "SEBI-AS-WARNING")?.date;
const afterWarn = judged.filter(t => t.influencer === "Avadhut Sathe" && warn && t.posted_date >= warn);
const fmt = (x) => x == null ? "" : String(x);

// 7. Write RESULTS.md
const L = [];
L.push(`# RESULTS (generated by \`npm run check\` on ${new Date().toISOString().slice(0, 10)})`, "",
  "> Not investment advice. These are past outcomes of tips quoted in SEBI orders, checked against daily NSE prices. Nothing here recommends any stock.", "",
  "## Headline", "",
  `1. **${H.tips} tips** taken word for word from SEBI orders (every one with document + page). ${H.priced} could be priced (NSE shares and the Nifty 50 index).`,
  `2. **Of ${tPriced.length} priced tips with a target, ${tHit} reached it (${pct(tHit, tPriced.length)})** inside their window (20 trading days unless the tip said otherwise).`,
  `3. **Of ${sPriced.length} priced tips with a stop-loss, ${sHit} hit the stop-loss (${pct(sHit, sPriced.length)}).**`,
  `4. **Tips with levels (${H.leveled}):** ${H.hitT} hit target first, ${H.hitS} hit stop-loss first, ${H.exp} expired with neither, ${H.passed} were already past a level on entry, ${H.both} touched both on the same day.`,
  `5. **Direction only:** across all ${allRet.length} priced tips, the price moved the tipped way by the end of the window in ${allRight} (${pct(allRight, allRet.length)}); median move ${medRet}% in the tipped direction.`,
  `5b. **Against a simple baseline:** on ${vsIndex.length} share tips, the tip beat simply holding the Nifty 50 over the same days in ${beat} (${pct(beat, vsIndex.length)}); median difference ${medEx} percentage points.`,
  `6. **Copy rings:** ${rings.length} tips were carried by 2+ paid groups within 15 minutes; the largest reached ${rings[0]?.channels_n} groups / ${rings[0]?.reach?.toLocaleString("en-IN")} members in one go (${rings[0]?.tip}, ${rings[0]?.stock}).`,
  `7. **After SEBI's warning:** ${afterWarn.length} of ${judged.filter(t => t.influencer === "Avadhut Sathe").length} tips were posted after SEBI's administrative warning of ${warn}.`,
  `8. **Followed but not backed:** SEBI counted members trading on ${fu.filter(r => r.member_orders > 0).length} of these tips; on ${fu.filter(r => r.own_order.includes("none")).length} tips the exchanges show the tipster placed no order himself.`,
  `8b. **USA (SEC complaint, ${US.H.tips} price-target tips, 8 influencers named as defendants: allegations, not proven):** targets reached ${US.tHit} of ${US.tPriced.length}; moved the tipped way ${US.allRight} of ${US.allRet.length}; beat holding the S&P 500 ${US.beat} of ${US.vsIndex.length}. In the minute-by-minute log, ${usSum.posts_followed_by_own_sale} of ${usSum.posts} posts were followed by the poster's own sale of that stock within 10 minutes.`,
  `8c. **₹10,000 / $10,000 into every tip:** ${(() => { const r = (m) => replay.filter(x => x.market === m); const tot = (a, k) => Math.round(a.reduce((s, x) => s + 10000 * x[k] / 100, 0)); const i = r("IN"), u = r("US"); return `India ${i.length} tips: tips ${tot(i, "exitPct") >= 0 ? "+" : ""}₹${tot(i, "exitPct").toLocaleString("en-IN")} vs Nifty ${tot(i, "idxPct") >= 0 ? "+" : ""}₹${tot(i, "idxPct").toLocaleString("en-IN")}; USA ${u.length} tips: tips ${tot(u, "exitPct") >= 0 ? "+" : "-"}$${Math.abs(tot(u, "exitPct")).toLocaleString("en-US")} vs S&P 500 ${tot(u, "idxPct") >= 0 ? "+" : "-"}$${Math.abs(tot(u, "idxPct")).toLocaleString("en-US")}`; })()} (exit at the verdict; same days in the index).`,
  `9. **Two implementations agree:** verdicts computed in Cypher (Relate) and again in plain JS: ${judged.length - disagree.length}/${judged.length} identical.`,
  "", `Graph: ${nodes.toLocaleString("en-IN")} nodes, ${rels.toLocaleString("en-IN")} relationships, ${g.statements} Cypher statements, built and judged in ${graphMs} ms (Relate WASM 1.5.0, Node). Whole run ${Date.now() - t0} ms.`, "",
  "## Facts quoted from the orders (not computed by us)", "",
  ...D("facts.csv").map((f, k) => `${k + 1}. ${f.text} (${f.source} p${f.page})`), "",
  "## Every tip", "",
  "| Tip | Posted | Stock | Call | Levels (as said) | Result | Entry | Resolved | Max gain | Max loss | End of window | Source |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const t of judged) {
  const v = V[t.id] ?? {};
  const lv = [t.entry_raw != null ? `entry ${t.entry_raw}` : "", t.target_raw != null ? `target ${t.target_raw}` : "", t.stoploss_raw != null ? `SL ${t.stoploss_raw}` : ""].filter(Boolean).join(", ") || "direction only";
  L.push(`| ${t.id} | ${t.posted_date} ${fmt(t.posted_time)} | ${t.stock} | ${t.direction} | ${lv}${t.adj_factor && t.adj_factor !== 1 ? ` (${t.adj_factor > 1 ? "÷" + +t.adj_factor.toFixed(4) : "×" + +(1 / t.adj_factor).toFixed(2)} for ${t.adj_note})` : ""} | **${v.result}** | ${fmt(v.entry_px)} ${fmt(v.entry_date)} | ${fmt(v.resolved_on)}${v.days ? ` (${v.days}d)` : ""} | ${fmt(v.max_gain_pct)}% | ${fmt(v.max_loss_pct)}% | ${fmt(v.return_at_horizon_pct)}% | ${t.source} p${t.page} |`);
}
L.push("", "## Early warning: would the graph have flagged them before the regulator? (Cypher: `warning_signals`)", "",
  `Rule: India = a copy ring to ${RULE.ringGroups}+ paid groups AND ${RULE.minResolved}+ resolved tips with a target or stop-loss where misses >= hits. US = ${RULE.usSoldAfter}+ posts each followed by the poster's own sale of that stock within 10 minutes. A signal counts only from the day it could be known (a verdict from the day it resolved).`, "",
  "| Influencer | Graph flag | Why | Regulator action | Months earlier | Tips posted after the flag | Member orders SEBI counted after the flag |", "|---|---|---|---|---|---|---|",
  ...early.map(e => `| ${e.influencer} | ${e.flag} | ${e.why} | ${e.regulator.map(r => `${r.kind} ${r.date}`).join("; ")} | ${e.regulator.map(r => r.months_earlier).join(" / ")} | ${e.tipsAfter} | ${e.memberOrdersAfter || ""} |`),
  "", "**Honest limits:** (1) these tips were chosen by the regulators as evidence, so a flag here does not prove the rule works on a random channel; (2) the rule was written after we had seen this data; (3) with no clean set of honest channels we cannot yet measure false alarms. The same rule runs on any channel you check in the page, so it can be tested forward.");
L.push("", "## USA: said one thing, did another (Cypher: `sold_while_promoting`)", "",
  "Minute-by-minute log from the SEC complaint (allegations in a complaint, not proven). A post counts when the same person sold the same stock within 10 minutes after it.", "",
  "| Date | Posted | Influencer | Stock | They said | First own sale after | Shares sold in the next 10 min | Source |", "|---|---|---|---|---|---|---|---|",
  ...usSold.map(r => `| ${r.date} | ${r.posted} | ${r.influencer} | ${r.stock} | ${String(r.said).replace(/\|/g, "/")} | ${r.first_sale_after_min} min | ${r.shares_sold ? r.shares_sold.toLocaleString("en-US") : "all"} | ${r.source} |`),
  "", "Echo rings (Cypher: `echo_rings`, two influencers posting the same stock within 5 minutes):", "",
  ...usRings.map((r, k) => `${k + 1}. ${r.stock} ${r.date}: ${r.pairs} pairs (${[...new Set(r.influencers)].join(", ")})`));
L.push("", "## Copy rings (Cypher: `copy_rings`)", "", "| Tip | Stock | Groups | Members reached | Spread (min) | Result |", "|---|---|---|---|---|---|",
  ...rings.map(r => `| ${r.tip} | ${r.stock} | ${r.channels_n} | ${r.reach.toLocaleString("en-IN")} | ${r.spread_min} | ${r.result} |`),
  "", "Groups most often in a ring (Cypher: `ring_channels`):", "", ...ringCh.slice(0, 8).map((r, k) => `${k + 1}. ${r.channel} (${r.members ?? "?"} members): co-posted with ${r.partners} other groups`),
  "", "## Followed, and was it backed? (Cypher: `followed_unbacked`)", "", "| Tip | Posted | Stock | Member orders SEBI counted | Tipster's own order | Result |", "|---|---|---|---|---|---|",
  ...fu.map(r => `| ${r.tip} | ${r.posted} | ${r.stock} | ${r.member_orders || ""} | ${r.own_order.join(", ") || "not checked"} | ${r.result} |`),
  "", "## Rules (pre-registered, same in Cypher and JS)", "",
  "1. **Entry:** posted before 09:15 IST or on a non-trading day → next session's open. Posted during the session, or a live session with no clock time → that day's close, checking starts the next day. Posted after 15:30 → next day's open.",
  "2. **\"Entry at X\" tips** start only if the price trades at X inside the window; otherwise NOT_TRIGGERED.",
  "3. **Window:** 20 trading days, unless the tip names its own (\"2-3 months\" = 60, \"a year\" = 250, \"Monday\" = 1).",
  "4. **Several levels said:** first target, widest stop-loss (the most lenient reading for the tipster).",
  "5. **Daily bars only:** if one day's range touches both target and stop-loss, the result is BOTH_SAME_DAY (order unknown).",
  "6. **Splits/bonuses:** levels are divided by the corporate-action factor after the post date, then checked against that day's price (entry/stop-loss more than ×1.67 away, or a target more than ×2.5 away → excluded, listed in MISSES.md).");
fs.writeFileSync("RESULTS.md", L.join("\n") + "\n");

// 8. MISSES.md
const M = ["# MISSES (generated by `npm run check`)", "", "Everything we could not check, or checked and got a weak answer for. Nothing is hidden.", "",
  "## Tips that could not get a verdict", "", ...(() => {
    const rows = [...misses.map(m => `- **${m.id}** (${m.stage}): ${m.why}`),
      ...judged.filter(t => ["NO_PRICE", "NOT_TRIGGERED", "OPEN"].includes(res(t))).map(t => `- **${t.id}** ${t.stock}: ${res(t)}${res(t) === "NOT_TRIGGERED" ? ` (entry ${t.entry_raw} never traded inside the window)` : ""}`)];
    return rows.length ? rows : ["- none"]; })(),
  "", "## Calls in the orders we did not turn into tips", "", ...D("excluded.csv").map(x => `- ${x.what} ${x.date ? `(${x.date})` : ""}: ${x.reason}. ${x.source} p${x.page}`),
  "", "## Weak spots in the method", "",
  "1. **Sample, not census.** SEBI printed these tips as illustrations of advice, not a full record. They are not a random sample of everything said.",
  "2. **Daily prices only.** We cannot see intraday order: a tip whose day touched both levels is BOTH_SAME_DAY, and a same-day intraday move on the posting day is ignored (entry at close).",
  "2b. **\"Today\" tips** (e.g. \"it breaks 12 today\") are judged on that day's daily bar, so a high reached before the post counts as a hit (generous to the tipster).",
  "2c. **Delisted US stocks.** Camber Energy (CEI) and Torchlight (TRCH) are delisted; the free daily feed has no history, so their tips are unpriced (NO_PRICE). Their minute-by-minute posts and sales still come from the SEC complaint.",
  "2d. **US influencers are named as in the SEC complaint, marked \"alleged, not proven\".** A complaint is allegations, not a ruling; no court has found them liable here.",
  "3. **Futures and options said as shares.** AS09 was said on IDFC First Bank futures; the share price is used as a proxy.",
  "4. **Free price feed.** Yahoo Finance daily data, split-adjusted. Bajaj Finance's 2025 bonus is missing from the feed's split list and is added by hand (data/adjustments.csv).",
  "5. **Directional tips** (no numbers) are scored only by the price at the end of the window.",
  "", "## Conflicts inside the source documents", "",
  "1. **AS47 Nifty message date:** Table 17 (p59) says 21/02/2025 2:02 AM; the Table 19 screenshot (p73) and Table 20 (p78) say 22/02/2025. We use 22/02/2025.",
  "2. **AS31 ITC message time:** Table 21 (p85) says 26/04/2024 9:40 AM; its own screenshot shows 7:52 PM and Table 17 (p65) says 25/04/2024 07:52 PM. We use 25/04/2024 19:52.",
  "3. **AS21 RBL Bank broadcast time:** Table 17 (p61) says 12:13 AM; the Table 19 screenshot (p74) shows 00:15:40.",
  "", disagree.length ? `## Cypher vs JS disagreements\n\n${disagree.map(d => `- ${d.id}: cypher ${JSON.stringify(d.cypher)} js ${JSON.stringify(d.js)}`).join("\n")}` : "## Cypher vs JS disagreements\n\nNone: every verdict is identical in both implementations."];
fs.writeFileSync("MISSES.md", M.join("\n") + "\n");

// 9. Browser data: the graph without raw prices (prices are not redistributed), plus the Cypher verdicts
fs.mkdirSync("web", { recursive: true });
fs.writeFileSync("web/data.json", JSON.stringify({ generated: new Date().toISOString(), ...data,
  tips: judged.map(({ i, ...t }) => t), verdicts, headline: { ...H, tPriced: tPriced.length, tHit, sPriced: sPriced.length, sHit, allRet: allRet.length, allRight, medRet, beat, vsIndexN: vsIndex.length, medEx, rings: rings.length, afterWarn: afterWarn.length,
    us: { tips: US.H.tips, priced: US.priced.length, tPriced: US.tPriced.length, tHit: US.tHit, allRet: US.allRet.length, allRight: US.allRight, beat: US.beat, vsIndexN: US.vsIndex.length, posts: usSum.posts, postsSold: usSum.posts_followed_by_own_sale } },
  replay, early, earlyRule: RULE }));

console.log(`Tip Trail: ${H.tips} tips, ${H.priced} priced. Target hit ${tHit}/${tPriced.length}; stop-loss hit ${sHit}/${sPriced.length}; moved the tipped way ${allRight}/${allRet.length}.`);
console.log(`Outcomes: ${counts.map(c => `${c.result} ${c.tips}`).join(", ")}`);
console.log(`Copy rings: ${rings.length}. Cypher vs JS: ${judged.length - disagree.length}/${judged.length} identical. Graph ${nodes} nodes / ${rels} rels in ${graphMs} ms.`);
console.log("Wrote RESULTS.md, MISSES.md, web/data.json. Not investment advice.");
if (disagree.length) { console.error("DISAGREEMENT:", JSON.stringify(disagree, null, 1)); process.exit(1); }
