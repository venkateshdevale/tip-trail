// Recent demo tips for judges and first-time visitors. Written by Tip Trail in the style of real tip messages,
// on REAL recent prices (entry = that day's close; target and stop-loss set by fixed percentages before looking ahead).
// They are not from any real person or channel. Verdicts are computed live by the same Relate Cypher as the case files.
export const DEMO_NOTE = "Demo tips written by Tip Trail on real recent prices. Not from any real person. Not investment advice.";
export const DEMO = [
  { m: "US", t: "2026-10-20 10:05 🚀 SWING BUY $NVDA @216.5 | Target 233.8 | SL 205.6 | AI demand not priced in" },
  { m: "US", t: "2026-10-27 09:48 $TSLA breakout loading. BUY @407.5, target 448.2, stop 383" },
  { m: "US", t: "2026-11-03 11:20 $PLTR BUY @175.4 target 196.4 SL 163.1 — gov contracts = easy money" },
  { m: "US", t: "2026-11-10 10:30 $AAPL safe swing: BUY @348.5 target 365.9 SL 338.1" },
  { m: "US", t: "2026-11-17 13:15 SELL $AMD @503 target 463 stoploss 529, chart is toppy" },
  { m: "US", t: "2026-12-07 09:40 $COIN sure shot 🔥 BUY @98.6 target 113.3 SL 90.7" },
  { m: "IN", t: "2026-10-21 09:20 BUY RELIANCE @ ₹1209 target ₹1282 SL ₹1173 (NSE) 🎯" },
  { m: "IN", t: "2026-10-28 10:10 HDFCBANK BUY @685 tgt 720 sl 665 NSE, positional" },
  { m: "IN", t: "2026-11-04 09:35 Jackpot call 💰 BUY TATASTEEL @179.9 target 194.3 SL 172.7 NSE" },
  { m: "IN", t: "2026-11-11 11:05 SHORT INFY below 1155, tgt 1086, sl 1190 NSE" },
  { m: "IN", t: "2026-11-18 09:50 SBIN BUY @1135 target 1203 SL 1101 NSE, don't miss" },
  { m: "IN", t: "2026-12-07 10:00 ADANIENT BUY @2614 target 2875 SL 2483 NSE (fresh)" },
];
export const demoFor = (market) => [...DEMO.filter(d => d.m === market), ...DEMO.filter(d => d.m !== market)];
export const shortLabel = (t) => { const m = t.match(/\$?([A-Z]{2,12})\b(?=[^A-Z]*?(?:@|target|tgt|below|BUY|SELL|breakout))/), sym = (t.match(/\$([A-Z]{2,6})/) ?? m ?? [])[1] ?? ""; return { date: t.slice(0, 10), sym, sell: /\b(SELL|SHORT)\b/i.test(t) }; };
