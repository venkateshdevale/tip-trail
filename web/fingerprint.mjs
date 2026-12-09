// A tip's "fingerprint": a 128-number vector built from its words and numbers (no AI model, no network).
// Reworded copies of the same tip ("SAIL buy 118 tgt 130" vs "Steel Authority @118, target 130 🚀") land close together,
// so Relate's vector index can find them across channels.
const DIM = 128;
const SYN = { tgt: "target", tp: "target", t1: "target", sl: "stop", stoploss: "stop", "stop-loss": "stop", long: "buy", add: "buy", accumulate: "buy", added: "buy", short: "sell", exit: "sell", cmp: "at", "@": "at", rs: "", inr: "" };
const STOPW = new Set("the a an and or to of in on for with is it this that be will now today dear friends guys all".split(" "));
const fnv = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export function fingerprint(text, { symbol = "", direction = "", target = null, stoploss = null } = {}) {
  const v = new Float32Array(DIM);
  const add = (feat, w) => { const h = fnv(feat); v[h % DIM] += (h & 0x80000000 ? -1 : 1) * w; };
  const norm = String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}.@\s-]/gu, " ").replace(/\s+/g, " ").trim();
  const words = norm.split(" ").map(w => SYN[w] ?? w).filter(w => w && !STOPW.has(w));
  for (const w of words) add("w:" + (/^\d/.test(w) ? String(Math.round(+w)) : w), 1);
  const joined = words.join(" ");
  for (let i = 0; i + 3 <= joined.length; i++) add("c:" + joined.slice(i, i + 3), 0.35);
  if (symbol) add("sym:" + symbol.toUpperCase(), 4);
  if (direction) add("dir:" + direction, 2);
  if (target != null) add("tgt:" + Math.round(+target), 3);
  if (stoploss != null) add("sl:" + Math.round(+stoploss), 3);
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
  return Array.from(v, x => Math.round(x / n * 1e5) / 1e5);
}
