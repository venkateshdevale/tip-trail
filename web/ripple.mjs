// World ripple: when one market has a big day, what did the others do over their next two sessions?
// Free daily index closes (same price source as the tips) are loaded into a separate Relate graph in this tab.
// Every big day becomes a (:Shock) node with a [:HIT {move}] edge to each other market. History, not a forecast.
export const MARKETS = [
  { sym: "^GSPC", name: "S&P 500", place: "New York", mkt: "US", at: [-74.0, 40.71] },
  { sym: "^NSEI", name: "Nifty 50", place: "Mumbai", mkt: "IN", at: [72.88, 19.07] },
  { sym: "^FTSE", name: "FTSE 100", place: "London", mkt: "US", at: [-0.13, 51.51] },
  { sym: "^GDAXI", name: "DAX", place: "Frankfurt", mkt: "US", at: [8.68, 50.11] },
  { sym: "^N225", name: "Nikkei 225", place: "Tokyo", mkt: "US", at: [139.69, 35.69] },
  { sym: "^HSI", name: "Hang Seng", place: "Hong Kong", mkt: "US", at: [114.17, 22.32] },
  { sym: "000001.SS", name: "Shanghai Comp.", place: "Shanghai", mkt: "US", at: [121.47, 31.23] },
  { sym: "^KS11", name: "KOSPI", place: "Seoul", mkt: "US", at: [126.98, 37.57] },
  { sym: "^AXJO", name: "ASX 200", place: "Sydney", mkt: "US", at: [151.21, -33.87] },
  { sym: "^BVSP", name: "Bovespa", place: "São Paulo", mkt: "US", at: [-46.63, -23.55] },
];
// Well-known context for some big days (labels only; the numbers come from prices).
export const CONTEXT = {
  "2020-03-09": "COVID-19 + oil price crash", "2020-03-12": "COVID-19 crash", "2020-03-16": "COVID-19 crash",
  "2020-06-11": "Second-wave fears", "2022-09-13": "US inflation report", "2024-08-05": "Yen carry-trade unwind",
  "2025-04-03": "US tariff announcement", "2025-04-04": "US tariff announcement", "2025-04-07": "Tariff sell-off",
};
const day = (s) => Math.round(Date.parse(s + "T00:00:00Z") / 864e5);

export async function loadBars(api = "") {
  const out = {};
  await Promise.all(MARKETS.map(async m => {
    const r = await fetch(`${api}/api/bars?symbol=${encodeURIComponent(m.sym)}&market=${m.mkt}`);
    if (r.ok) out[m.sym] = (await r.json()).bars;
  }));
  return out;
}

export function buildRipple({ RelateDb, Q }, bars) {
  const t0 = performance.now(), db = new RelateDb();
  const run = (q, p = null) => { const env = JSON.parse(db.execute(q, p ? JSON.stringify(p) : null)); if (env.error) throw new Error(env.error); return env.rows; };
  const have = MARKETS.filter(m => bars[m.sym]?.length > 30);
  run("UNWIND $rows AS x CREATE (:Market {sym: x.sym, name: x.name, place: x.place})", { rows: have.map(({ sym, name, place }) => ({ sym, name, place })) });
  run("CREATE INDEX day_k IF NOT EXISTS FOR (d:Day) ON (d.k)"); run("CREATE INDEX day_m IF NOT EXISTS FOR (d:Day) ON (d.m)"); run("CREATE INDEX day_d IF NOT EXISTS FOR (d:Day) ON (d.d)");
  run("CREATE INDEX mk_sym IF NOT EXISTS FOR (m:Market) ON (m.sym)");
  for (const m of have) {
    const b = bars[m.sym], rows = [];
    for (let i = 1; i < b.length; i++) if (b[i - 1].c > 0 && b[i].c > 0) rows.push({ m: m.sym, i: rows.length, d: day(b[i].date), date: b[i].date, r: b[i].c / b[i - 1].c - 1, k: `${m.sym}:${rows.length}` });
    run("UNWIND $rows AS x CREATE (:Day {m: x.m, i: x.i, d: x.d, date: x.date, r: x.r, k: x.k})", { rows });
  }
  run(Q.ripple_link);
  const days = run("MATCH (d:Day) RETURN count(d) AS n")[0].n;
  return { run, markets: have, days, from: have.map(m => bars[m.sym][0].date).sort()[0], ms: performance.now() - t0 };
}

export function ripple(R, Q, src, sign = -1, th = 0.02) {
  const t0 = performance.now();
  R.run(Q.ripple_clear);
  R.run(Q.ripple_build, { src, sign, th });
  const summary = R.run(Q.ripple_summary, { src, sign }), days = R.run(Q.ripple_days, { src, sign });
  return { src, sign, th, summary, days, shocks: days.length ? R.run("MATCH (:Market {sym: $src})-[:HAD]->(s:Shock) RETURN count(s) AS n", { src })[0].n : 0, ms: performance.now() - t0 };
}
