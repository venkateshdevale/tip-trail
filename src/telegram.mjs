// npm run telegram -- <path to Telegram Desktop export result.json> [--aliases data/telegram_aliases.csv]
// Reads ONE chat-history export made with Telegram Desktop's own "Export chat history" (JSON). No scraping.
// Writes candidate tips for npm run check. Channels are anonymised (Channel A, B, ...); no names, no phone numbers.
// Rule "no quote, no tip": a message becomes a tip only if its own text names a known stock AND a call word,
// and every number we keep (entry/target/stop-loss) appears in that same text, which is kept as the quote.
import fs from "node:fs";
import { readCsv } from "./csv.mjs";

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error("Usage: npm run telegram -- path/to/result.json"); process.exit(1); }
const aliasFile = process.argv.includes("--aliases") ? process.argv[process.argv.indexOf("--aliases") + 1] : "data/telegram_aliases.csv";
// alias,symbol,stock  e.g.  "tata motors",TATAMOTORS,Tata Motors   (hand-checked; keep it small)
const aliases = readCsv(aliasFile).map(a => ({ re: new RegExp(`(^|[^a-z])${a.alias.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i"), symbol: a.symbol, stock: a.stock }));
if (!aliases.length) { console.error(`No aliases in ${aliasFile}. Add lines like: alias,symbol,stock`); process.exit(1); }

const exp = JSON.parse(fs.readFileSync(file, "utf8"));
const textOf = (m) => typeof m.text === "string" ? m.text : (m.text ?? []).map(p => typeof p === "string" ? p : p.text).join("");
const anon = new Map(); const nameFor = (real) => { if (!anon.has(real)) anon.set(real, `Channel ${String.fromCharCode(65 + anon.size)}`); return anon.get(real); };
const home = nameFor(exp.name ?? "exported chat");
const num = (re, s) => { const m = s.match(re); return m ? m[1].replace(/,/g, "") : null; };

const tips = [], postings = [], skipped = { no_stock: 0, no_call: 0, unclear: 0 };
let k = 0;
for (const m of exp.messages ?? []) {
  if (m.type !== "message") continue;
  const text = textOf(m).replace(/\s+/g, " ").trim();
  if (!text) continue;
  const hit = aliases.find(a => a.re.test(text));
  if (!hit) { skipped.no_stock++; continue; }
  const long = /\b(buy|long|accumulate|add|bullish|breakout)\b/i.test(text), short = /\b(sell|short|bearish|breakdown)\b/i.test(text);
  if (!long && !short) { skipped.no_call++; continue; }
  if (long && short) { skipped.unclear++; continue; }
  const target = num(/\b(?:target|tgt|tp|t1)\s*[:\-@]?\s*(?:rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i, text);
  const stoploss = num(/\b(?:sl|stop\s*-?\s*loss|stoploss)\s*[:\-@]?\s*(?:rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i, text);
  const entry = num(/(?:@|\b(?:entry|cmp|above|below|near)\b)\s*[:\-@]?\s*(?:rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i, text) ?? num(/\b(?:buy|sell)\s*[:\-@]?\s*(?:rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i, text);
  const [date, time] = m.date.split("T");
  const id = `TG${String(++k).padStart(3, "0")}`;
  const venue = m.forwarded_from ? nameFor(m.forwarded_from) : home;
  tips.push({ id, influencer: venue, posted_date: date, posted_time: time.slice(0, 5), venue, stock: hit.stock, symbol: hit.symbol,
    direction: long ? "LONG" : "SHORT", entry, entry_type: "market", target, stoploss, horizon_days: 20, quote: text.slice(0, 400),
    source: "TELEGRAM-EXPORT", page: `msg ${m.id}`, note: m.forwarded_from ? `forwarded into ${home}` : "", evidence: "text" });
  if (m.forwarded_from) postings.push({ tip_id: id, channel: home, posted_date: date, posted_time: time.slice(0, 5), time_basis: "forward into exported chat", source: "TELEGRAM-EXPORT", page: `msg ${m.id}` });
}
// The same call (stock + direction + target) by another channel within 15 minutes is the same tip: merge into a posting.
const key = (t) => `${t.symbol}|${t.direction}|${t.target ?? ""}`;
const toMin = (t) => Date.parse(`${t.posted_date}T${t.posted_time}:00Z`) / 60000;
const kept = [];
for (const t of tips.sort((a, b) => toMin(a) - toMin(b))) {
  const first = kept.find(x => key(x) === key(t) && x.venue !== t.venue && toMin(t) - toMin(x) <= 15);
  if (first) postings.push({ tip_id: first.id, channel: t.venue, posted_date: t.posted_date, posted_time: t.posted_time, time_basis: "same call within 15 min", source: "TELEGRAM-EXPORT", page: t.page });
  else kept.push(t);
}
const csv = (rows, cols) => [cols.join(","), ...rows.map(r => cols.map(c => { const v = r[c] ?? ""; return /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v; }).join(","))].join("\n") + "\n";
const tipCols = ["id", "influencer", "posted_date", "posted_time", "venue", "stock", "symbol", "direction", "entry", "entry_type", "target", "stoploss", "horizon_days", "quote", "source", "page", "note", "evidence"];
fs.writeFileSync("data/telegram_tips.csv", csv(kept, tipCols));
fs.writeFileSync("data/my_postings.csv", csv(postings.filter(p => kept.some(t => t.id === p.tip_id)), ["tip_id", "channel", "posted_date", "posted_time", "time_basis", "source", "page"]));
fs.writeFileSync("data/my_channels.csv", csv([...anon.values()].map(name => ({ name, kind: "telegram", members: "", fee_inr: "", source: "TELEGRAM-EXPORT", page: "" })), ["name", "kind", "members", "fee_inr", "source", "page"]));
fs.writeFileSync("data/my_influencers.csv", csv([...anon.values()].map(name => ({ id: name, name, brand: "anonymous Telegram channel", ruled_by: "", note: "Not named: no SEBI ruling" })), ["id", "name", "brand", "ruled_by", "note"]));
fs.writeFileSync("data/my_sources.csv", csv([{ id: "TELEGRAM-EXPORT", title: "One public Telegram channel, exported with Telegram Desktop (anonymised)", date: new Date().toISOString().slice(0, 10), url: "", kind: "telegram_export" }], ["id", "title", "date", "url", "kind"]));
console.log(`${kept.length} tips from ${exp.messages?.length ?? 0} messages (${postings.length} reposts). Skipped: ${JSON.stringify(skipped)}. Channels: ${[...anon.values()].join(", ")}.`);
console.log("Review data/telegram_tips.csv by hand, then run: npm run check");
