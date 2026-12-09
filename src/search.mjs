// Stock search (Yahoo Finance's free search), shared by `npm run view` and the MCP server.
// Yahoo is picky ("Kotak Bank" finds nothing, "KOTAKBANK" works), so a few spellings are tried.
const US_EX = new Set(["NMS", "NYQ", "NGM", "NCM", "ASE", "PCX", "BTS", "NAS", "NYS"]);
export async function searchStocks(q, want = null) {
  q = String(q ?? "").trim().slice(0, 60); if (q.length < 2) return [];
  const tries = [q, q.replace(/[^A-Za-z0-9]/g, "").toUpperCase(), ...q.split(/\s+/).filter(w => w.length > 2)];
  for (const t of [...new Set(tries)]) {
    const r = await fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(t)}&quotesCount=10&newsCount=0`, { headers: { "User-Agent": "Mozilla/5.0 (tip-trail)" } });
    const quotes = r.ok ? ((await r.json()).quotes ?? []) : [];
    const out = quotes.filter(x => ["EQUITY", "INDEX", "ETF"].includes(x.quoteType) && (x.exchange === "NSI" || US_EX.has(x.exchange) || ["^NSEI", "^GSPC"].includes(x.symbol)))
      .map(x => ({ symbol: x.exchange === "NSI" ? x.symbol.replace(/\.NS$/, "") : x.symbol, market: x.exchange === "NSI" || x.symbol === "^NSEI" ? "IN" : "US", name: x.shortname ?? x.longname ?? x.symbol, exchange: x.exchange === "NSI" ? "NSE" : x.exchange }));
    const hit = (want ? out.filter(o => o.market === want) : out).slice(0, 6);
    if (hit.length) return hit;
  }
  return [];
}
