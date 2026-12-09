// npm run view: serves the repo folder so web/ can load ../src/load.mjs and ../cypher/tiptrail.cypher,
// plus two small endpoints the "Check your own tip" panel needs (the browser cannot call the price feed directly):
//   /api/search?q=tata motors      -> matching NSE and US stocks
//   /api/bars?symbol=SAIL&market=IN -> daily prices (same cache and source as npm run check)
//   /api/live?symbol=SAIL&market=IN -> today's last price and minute bars (about 1 minute fresh)
// Your tip text never leaves the browser; only the stock name or symbol is sent, to look up prices.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getBars, getLive } from "./prices.mjs";
import { searchStocks } from "./search.mjs";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url))), port = +(process.env.PORT ?? 8791);
process.chdir(root);
const types = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".cypher": "text/plain", ".md": "text/plain", ".csv": "text/plain", ".wasm": "application/wasm" };
const json = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };

async function api(url, res) {
  try {
    if (url.pathname === "/api/search") {
      const want = url.searchParams.get("market");
      return json(res, 200, await searchStocks(url.searchParams.get("q"), want === "IN" || want === "US" ? want : null));
    }
    if (url.pathname === "/api/bars") {
      const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().replace(/[^A-Z0-9^&.-]/g, "").slice(0, 20);
      const market = url.searchParams.get("market") === "US" ? "US" : "IN";
      if (!symbol) return json(res, 400, { error: "symbol needed" });
      const s = await getBars(symbol, { market, maxAgeHours: 24 });
      const idx = await getBars(market === "US" ? "^GSPC" : "^NSEI", { market, maxAgeHours: 24 });
      return json(res, 200, { symbol, market, splits: s.splits, bars: s.bars, index: { symbol: idx.symbol, bars: idx.bars } });
    }
    if (url.pathname === "/api/live") {
      const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().replace(/[^A-Z0-9^&.-]/g, "").slice(0, 20);
      if (!symbol) return json(res, 400, { error: "symbol needed" });
      return json(res, 200, await getLive(symbol, url.searchParams.get("market") === "US" ? "US" : "IN"));
    }
    json(res, 404, { error: "unknown endpoint" });
  } catch (e) { json(res, 502, { error: e.message }); }
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) return api(url, res);
  let p = decodeURIComponent(url.pathname);
  if (p === "/") { res.writeHead(302, { Location: "/web/" }); return res.end(); }
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || p.includes("/.cache/")) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log(`Tip Trail: http://localhost:${port}/web/`));
