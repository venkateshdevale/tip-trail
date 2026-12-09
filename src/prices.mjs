// Daily NSE prices, fetched at run time from Yahoo Finance's free chart endpoint (no key, no cost)
// and cached in .cache/prices (git-ignored). Prices are NOT stored in the repo.
// The feed is split/bonus-adjusted, so every tip level is divided by the corporate-action factor
// that happened after the tip was posted (feed split events + hand-checked data/adjustments.csv).
import fs from "node:fs";
import path from "node:path";
const DIR = path.resolve(".cache/prices");
const istDate = (ts) => new Date((ts + 19800) * 1000).toISOString().slice(0, 10);
const yahoo = (sym, market) => sym.startsWith("^") || market === "US" ? sym : `${sym}.NS`;

export async function getBars(symbol, { refresh = false, market = "IN", maxAgeHours = Infinity } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, (market === "US" ? "US_" : "") + symbol.replace(/[^A-Z0-9]/gi, "_") + ".json");
  if (!refresh && fs.existsSync(file)) {
    const cached = JSON.parse(fs.readFileSync(file, "utf8"));
    if ((Date.now() - Date.parse(cached.fetched_at)) / 3.6e6 < maxAgeHours) return cached;
  }
  const p1 = Math.floor(Date.UTC(2020, 0, 1) / 1000), p2 = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo(symbol, market))}?period1=${p1}&period2=${p2}&interval=1d&events=split`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (tip-trail; research)" } });
  if (!res.ok) throw new Error(`price fetch ${symbol}: HTTP ${res.status}`);
  const r = (await res.json()).chart?.result?.[0];
  if (!r?.timestamp) throw new Error(`price fetch ${symbol}: no data`);
  const q = r.indicators.quote[0];
  const bars = [];
  r.timestamp.forEach((ts, k) => {
    const [o, h, l, c] = [q.open[k], q.high[k], q.low[k], q.close[k]];
    if ([o, h, l, c].some(v => v == null)) return;
    const d = istDate(ts);
    if (bars.length && bars.at(-1).date === d) return;
    bars.push({ date: d, o: +o.toFixed(2), h: +h.toFixed(2), l: +l.toFixed(2), c: +c.toFixed(2) });
  });
  const splits = Object.values(r.events?.splits ?? {}).map(s => ({ date: istDate(s.date), factor: s.numerator / s.denominator, what: `split ${s.splitRatio}` }));
  const out = { symbol, source: "Yahoo Finance chart API (free, split-adjusted daily OHLC)", fetched_at: new Date().toISOString(), splits, bars };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

// Factor to divide a tip's raw level by, so it lines up with the adjusted price series.
export function adjFactor(splits, extra, symbol, postedDate) {
  let f = 1; const used = [];
  for (const s of [...splits, ...extra.filter(a => a.symbol === symbol).map(a => ({ date: a.ex_date, factor: +a.factor, what: a.what }))])
    if (s.date > postedDate) { f *= s.factor; used.push(`${s.what} on ${s.date}`); }
  return { factor: f, used };
}

// Live: today's last price and minute bars (Yahoo, free, ~1 min fresh). Not cached on disk.
export async function getLive(symbol, market = "IN") {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo(symbol, market))}?range=1d&interval=1m`, { headers: { "User-Agent": "Mozilla/5.0 (tip-trail; research)" } });
  if (!res.ok) throw new Error(`live ${symbol}: HTTP ${res.status}`);
  const r = (await res.json()).chart?.result?.[0]; if (!r) throw new Error(`live ${symbol}: no data`);
  const m = r.meta, q = r.indicators?.quote?.[0] ?? {}, now = Date.now() / 1000, reg = m.currentTradingPeriod?.regular ?? {};
  const minutes = (r.timestamp ?? []).map((t, k) => ({ t, c: q.close?.[k] })).filter(x => x.c != null).map(x => ({ t: x.t, c: +x.c.toFixed(2) }));
  return { symbol, market, price: m.regularMarketPrice, time: m.regularMarketTime, prevClose: m.chartPreviousClose ?? m.previousClose, dayHigh: m.regularMarketDayHigh, dayLow: m.regularMarketDayLow,
    open: now >= reg.start && now <= reg.end, opens: reg.start, closes: reg.end, tz: m.exchangeTimezoneName, minutes };
}
