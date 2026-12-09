// Shuffle (placebo) test for the US "posted, then sold within 10 minutes" pattern.
// Question: is 31 of 43 a real timing pattern, or would any post on a day with heavy selling match by chance?
// Method: keep every sale where it is. Move each post to a random minute of the SAME trading day
// (09:30-16:00 New York, same stock, same person), re-run the SAME Cypher query (us_summary) in Relate, repeat 1,000 times.
// Seeded random numbers, so the result is the same on every run. Writes data-free numbers to dist/shuffle.json.
import fs from "node:fs";
import { readCsv } from "./csv.mjs";
import { Graph } from "./db.mjs";
import { parseQueries } from "./load.mjs";

const RUNS = +(process.argv[2] || 1000), SEED = 20261209;
const Q = parseQueries(fs.readFileSync(new URL("../cypher/tiptrail.cypher", import.meta.url), "utf8"));
const events = readCsv(new URL("../data/us_events.csv", import.meta.url));
const day = (d) => Math.round(Date.parse(d + "T00:00:00Z") / 86400000);
const atMin = (d, t) => day(d) * 1440 + (+t.slice(0, 2)) * 60 + (+t.slice(3, 5));

const g = new Graph();
g.run(`UNWIND $rows AS x MERGE (i:Influencer {name: x.influencer}) MERGE (s:Stock {symbol: x.ticker})
  FOREACH (_ IN CASE WHEN x.kind = 'POST' THEN [1] ELSE [] END | CREATE (i)-[:SAID {id: x.id, date: x.date, at_min: x.at_min}]->(s))
  FOREACH (_ IN CASE WHEN x.kind = 'SELL' THEN [1] ELSE [] END | CREATE (i)-[:SOLD {id: x.id, date: x.date, at_min: x.at_min}]->(s))`,
  { rows: events.filter(e => e.kind !== "BUY").map(e => ({ ...e, at_min: atMin(e.date, e.time) })) });

const real = g.run(Q.us_summary)[0];
const posts = events.filter(e => e.kind === "POST").map(e => ({ id: e.id, d0: day(e.date) * 1440 }));

// mulberry32: small seeded random number generator
let s = SEED; const rnd = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const t0 = Date.now(), counts = [];
for (let k = 0; k < RUNS; k++) {
  const rows = posts.map(p => ({ id: p.id, m: p.d0 + 570 + Math.floor(rnd() * 391) })); // 09:30 + 0..390 min
  g.run(`UNWIND $rows AS x MATCH ()-[p:SAID {id: x.id}]->() SET p.at_min = x.m`, { rows });
  counts.push(g.run(Q.us_summary)[0].posts_followed_by_own_sale);
}
const ms = Date.now() - t0, obs = real.posts_followed_by_own_sale;
const mean = counts.reduce((a, b) => a + b, 0) / RUNS, sorted = [...counts].sort((a, b) => a - b);
const atLeast = counts.filter(c => c >= obs).length;
const out = {
  test: "Move each post to a random minute of the same trading day; sales stay put; same Cypher (us_summary)",
  posts: real.posts, observed: obs, runs: RUNS, seed: SEED,
  shuffled_mean: +mean.toFixed(2), shuffled_median: sorted[RUNS >> 1], shuffled_p95: sorted[Math.floor(RUNS * 0.95)], shuffled_max: sorted[RUNS - 1],
  runs_reaching_observed: atLeast, p_value: atLeast === 0 ? `< ${1 / RUNS}` : atLeast / RUNS,
  histogram: Object.fromEntries([...new Set(sorted)].map(v => [v, counts.filter(c => c === v).length])),
  relate_ms: ms, note: "SEC complaint data: allegations, not proven. The SEC chose these posts, so this tests timing, not how common the pattern is.",
};
fs.mkdirSync(new URL("../dist/", import.meta.url), { recursive: true });
fs.writeFileSync(new URL("../dist/shuffle.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(`Real: ${obs} of ${real.posts} posts followed by the poster's own sale within 10 min.`);
console.log(`Shuffled (${RUNS} runs, post moved to a random minute the same day): mean ${out.shuffled_mean}, median ${out.shuffled_median}, 95th pct ${out.shuffled_p95}, max ${out.shuffled_max}.`);
console.log(`Runs reaching ${obs}: ${atLeast} (p ${out.p_value}). Relate time ${ms} ms.`);
