// Tip Trail price relay (Cloudflare Worker, free plan).
// Lets the hosted page (GitHub Pages) check NEW tips: the browser cannot call the price feed directly (CORS).
// It only does two read-only lookups and never sees the user's tip text:
//   GET /api/search?q=kotak&market=IN   -> matching NSE / US stocks
//   GET /api/bars?symbol=SAIL&market=IN  -> daily prices + the market index (same shape as `npm run view`)
//   GET /api/live?symbol=SAIL&market=IN  -> today's last price and minute bars (cached 60 s)
// Responses are cached at the edge for 12 hours. Only the origins in ALLOWED_ORIGINS may call it.

const US_EX = new Set(["NMS", "NYQ", "NGM", "NCM", "ASE", "PCX", "BTS", "NAS", "NYS"]);
const UA = { "User-Agent": "Mozilla/5.0 (tip-trail relay)" };
const istDate = (ts) => new Date((ts + 19800) * 1000).toISOString().slice(0, 10);

async function search(q, want) {
  const tries = [q, q.replace(/[^A-Za-z0-9]/g, "").toUpperCase(), ...q.split(/\s+/).filter(w => w.length > 2)];
  for (const t of [...new Set(tries)]) {
    const r = await fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(t)}&quotesCount=10&newsCount=0`, { headers: UA });
    const quotes = r.ok ? ((await r.json()).quotes ?? []) : [];
    const out = quotes.filter(x => ["EQUITY", "INDEX", "ETF"].includes(x.quoteType) && (x.exchange === "NSI" || US_EX.has(x.exchange)))
      .map(x => ({ symbol: x.exchange === "NSI" ? x.symbol.replace(/\.NS$/, "") : x.symbol, market: x.exchange === "NSI" ? "IN" : "US", name: x.shortname ?? x.longname ?? x.symbol, exchange: x.exchange === "NSI" ? "NSE" : x.exchange }));
    const hit = (want ? out.filter(o => o.market === want) : out).slice(0, 6);
    if (hit.length) return hit;
  }
  return [];
}

async function series(symbol, market) {
  const y = symbol.startsWith("^") || market === "US" ? symbol : `${symbol}.NS`;
  const p1 = Math.floor(Date.UTC(2020, 0, 1) / 1000), p2 = Math.floor(Date.now() / 1000);
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?period1=${p1}&period2=${p2}&interval=1d&events=split`, { headers: UA });
  const res = r.ok ? (await r.json()).chart?.result?.[0] : null;
  if (!res?.timestamp) throw new Error(`no prices for ${symbol}`);
  const q = res.indicators.quote[0], bars = [];
  res.timestamp.forEach((ts, k) => {
    const [o, h, l, c] = [q.open[k], q.high[k], q.low[k], q.close[k]];
    if ([o, h, l, c].some(v => v == null)) return;
    const d = istDate(ts); if (bars.length && bars.at(-1).date === d) return;
    bars.push({ date: d, o: +o.toFixed(2), h: +h.toFixed(2), l: +l.toFixed(2), c: +c.toFixed(2) });
  });
  const splits = Object.values(res.events?.splits ?? {}).map(s => ({ date: istDate(s.date), factor: s.numerator / s.denominator, what: `split ${s.splitRatio}` }));
  return { symbol, splits, bars };
}

function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin ?? "");
  return ok ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : null;
}
const reply = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=43200", ...headers } });

export default {
  async fetch(request, env = {}, ctx = {}) {
    const url = new URL(request.url), origin = request.headers.get("Origin");
    const ch = cors(origin, env);
    if (origin && !ch) return reply({ error: "origin not allowed" }, 403, {});
    if (request.method === "OPTIONS") return new Response(null, { headers: { ...ch, "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" } });
    if (request.method !== "GET") return reply({ error: "GET only" }, 405, ch ?? {});
    const cache = globalThis.caches?.default;
    const key = new Request(url.toString(), { method: "GET" });
    if (cache) { const hit = await cache.match(key); if (hit) { const r = new Response(hit.body, hit); Object.entries(ch ?? {}).forEach(([k, v]) => r.headers.set(k, v)); return r; } }
    let res;
    try {
      if (url.pathname === "/api/search") {
        const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60), want = url.searchParams.get("market");
        res = reply(q.length < 2 ? [] : await search(q, want === "US" || want === "IN" ? want : null), 200, ch ?? {});
      } else if (url.pathname === "/api/bars") {
        const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().replace(/[^A-Z0-9^&.-]/g, "").slice(0, 20);
        const market = url.searchParams.get("market") === "US" ? "US" : "IN";
        if (!symbol) return reply({ error: "symbol needed" }, 400, ch ?? {});
        const [s, idx] = await Promise.all([series(symbol, market), series(market === "US" ? "^GSPC" : "^NSEI", market)]);
        res = reply({ symbol, market, splits: s.splits, bars: s.bars, index: { symbol: idx.symbol, bars: idx.bars } }, 200, ch ?? {});
      } else if (url.pathname === "/api/live") {
        const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().replace(/[^A-Z0-9^&.-]/g, "").slice(0, 20), market = url.searchParams.get("market") === "US" ? "US" : "IN";
        const y = symbol.startsWith("^") || market === "US" ? symbol : `${symbol}.NS`;
        const r0 = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?range=1d&interval=1m`, { headers: UA });
        const r = r0.ok ? (await r0.json()).chart?.result?.[0] : null; if (!r) throw new Error(`no live data for ${symbol}`);
        const m = r.meta, q = r.indicators?.quote?.[0] ?? {}, now = Date.now() / 1000, reg = m.currentTradingPeriod?.regular ?? {};
        const body = { symbol, market, price: m.regularMarketPrice, time: m.regularMarketTime, prevClose: m.chartPreviousClose ?? m.previousClose, dayHigh: m.regularMarketDayHigh, dayLow: m.regularMarketDayLow, open: now >= reg.start && now <= reg.end, opens: reg.start, closes: reg.end,
          minutes: (r.timestamp ?? []).map((t, k) => ({ t, c: q.close?.[k] })).filter(x => x.c != null).map(x => ({ t: x.t, c: +x.c.toFixed(2) })) };
        return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60", ...(ch ?? {}) } });
      } else return reply({ error: "unknown endpoint" }, 404, ch ?? {});
    } catch (e) { return reply({ error: e.message }, 502, ch ?? {}); }
    if (cache && res.ok) ctx.waitUntil?.(cache.put(key, res.clone()));
    return res;
  },
};
