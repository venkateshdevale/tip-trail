// Judge one tip in Node with the same Cypher as `npm run check` and the browser: used by the MCP server.
import fs from "node:fs";
import { Graph } from "./db.mjs";
import { getBars, adjFactor } from "./prices.mjs";
import { parseQueries, loadBarsAndJudge } from "./load.mjs";
import { plain, exitPctOf } from "../web/plain.mjs";
const Q = parseQueries(fs.readFileSync(new URL("../cypher/tiptrail.cypher", import.meta.url), "utf8"));
const HOURS = { IN: [555, 930], US: [570, 960] };

export async function judgeTip(tip) {
  const S = await getBars(tip.symbol, { market: tip.market, maxAgeHours: 24 });
  const all = S.bars.map((b, i) => ({ ...b, i }));
  const { factor } = adjFactor(S.splits, [], tip.symbol, tip.posted_date);
  const a = (x) => x == null ? null : x / factor;
  const g = new Graph();
  g.run("CREATE (:Stock {symbol: $s})", { s: tip.symbol });
  const pm = tip.posted_time ? +tip.posted_time.slice(0, 2) * 60 + +tip.posted_time.slice(3, 5) : null;
  g.run(`MATCH (s:Stock {symbol: $s}) CREATE (t:Tip {id: 'T', market: $m, open_min: $o, close_min: $c, posted_date: $d, posted_time: $tm, posted_min: $pm,
    direction: $dir, entry_type: 'market', entry: $e, target: $tg, stoploss: $sl, horizon: $h})-[:ON]->(s)`,
    { s: tip.symbol, m: tip.market, o: HOURS[tip.market][0], c: HOURS[tip.market][1], d: tip.posted_date, tm: tip.posted_time ?? null, pm, dir: tip.direction, e: a(tip.entry), tg: a(tip.target), sl: a(tip.stoploss), h: tip.horizon });
  const k = all.findIndex(b => b.date >= tip.posted_date);
  loadBarsAndJudge(g, { [tip.symbol]: k < 0 ? [] : all.slice(Math.max(0, k - 2), k + 2 * tip.horizon + 5) }, Q);
  const v = g.run(Q.verdict_rows)[0] ?? { result: "NO_PRICE" };
  const exitPct = exitPctOf({ direction: tip.direction, tgt: a(tip.target), sl: a(tip.stoploss) }, v);
  // history: walk every H-day stretch of this stock's price path
  const og = new Graph(), H = Math.min(tip.horizon, 60), dir = tip.direction === "LONG" ? 1 : -1, ref = v.entry_px ?? all.at(-1).c;
  og.run("CREATE INDEX bar_i IF NOT EXISTS FOR (b:Bar) ON (b.i)");
  og.run("UNWIND $rows AS x CREATE (:Bar {i: x.i, h: x.h, l: x.l, c: x.c})", { rows: all });
  og.run(Q.odds_link);
  const up = tip.target == null ? null : dir * (a(tip.target) - ref) / ref, dn = tip.stoploss == null ? null : dir * (ref - a(tip.stoploss)) / ref;
  const odds = og.run(Q.odds, { up: up > 0 ? up : null, dn: dn > 0 ? dn : null, dir, h: H, last: all.length - 1 - H });
  const n = odds.reduce((x, r) => x + r.days, 0), get = (o) => odds.find(r => r.outcome === o)?.days ?? 0;
  return {
    stock: tip.name ?? tip.symbol, symbol: tip.symbol, market: tip.market, verdict: v.result, entry_price_used: v.entry_px == null ? null : Math.round(v.entry_px * factor * 100) / 100,
    entry_date: v.entry_date ?? null, resolved_on: v.resolved_on ?? null, trading_days: v.days ?? null, best_pct: v.max_gain_pct ?? null, worst_pct: v.max_loss_pct ?? null,
    result_on_10000_pct: exitPct, plain_english: plain({ stock: tip.name ?? tip.symbol, direction: tip.direction, target: tip.target, stoploss: tip.stoploss, horizon: tip.horizon, market: tip.market }, v, exitPct).replace(/<[^>]+>/g, ""),
    history: { since: S.bars[0].date, days_checked: n, horizon_days: H, target_first_pct: n ? Math.round(100 * get("target_first") / n) : null, stop_first_pct: n ? Math.round(100 * get("stop_first") / n) : null, neither_pct: n ? Math.round(100 * (get("neither") + get("same_day")) / n) : null, ended_tipped_way_pct: n ? Math.round(100 * odds.reduce((x, r) => x + r.right_dir, 0) / n) : null },
    computed_by: "Relate (embedded graph) running the shared Cypher in cypher/tiptrail.cypher", note: "Past outcomes and history only. Not investment advice.",
  };
}
