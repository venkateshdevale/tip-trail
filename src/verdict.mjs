// Independent JavaScript implementation of the same verdict rules as cypher/tiptrail.cypher.
// npm run check computes every verdict twice (Cypher in Relate, and this) and fails if they disagree.
import { minutesOf } from "./load.mjs";
const r2 = (x) => Math.round(x * 100) / 100;
export function judge(t, bars) {
  const pm = minutesOf(t.posted_time);
  const f = bars.find(b => b.date >= t.posted_date);
  if (!f) return { id: t.id, result: "NO_PRICE" };
  let e, scan;
  if (f.date > t.posted_date || (pm != null && pm < t.open_min)) { e = f; scan = f.i; }
  else if (t.entry_type === "today") { e = f; scan = f.i; }
  else if (pm != null && pm >= t.close_min) { e = bars.find(b => b.i === f.i + 1); if (!e) return { id: t.id, result: "NO_PRICE" }; scan = e.i; }
  else { e = f; scan = f.i + 1; }
  let entryPx = (f === e && scan === f.i + 1) ? e.c : e.o, entryDate = e.date;
  const H = t.horizon;
  if (t.entry_type === "limit") {
    const trig = bars.find(b => b.i >= scan && b.i < scan + H && b.l <= t.entry && b.h >= t.entry);
    if (!trig) return { id: t.id, result: "NOT_TRIGGERED" };
    entryPx = t.entry; entryDate = trig.date; scan = trig.i + 1;
  }
  const w = bars.filter(b => b.i >= scan && b.i < scan + H);
  if (!w.length) return { id: t.id, result: "NO_PRICE" };
  const L = t.direction === "LONG", T = t.target, S = t.stoploss;
  const tf = T == null ? null : w.find(b => L ? b.h >= T : b.l <= T)?.i ?? null;
  const sf = S == null ? null : w.find(b => L ? b.l <= S : b.h >= S)?.i ?? null;
  let result;
  if (T != null && (L ? entryPx >= T : entryPx <= T)) result = "TARGET_PASSED_AT_ENTRY";
  else if (S != null && (L ? entryPx <= S : entryPx >= S)) result = "STOP_PASSED_AT_ENTRY";
  else if (tf != null && (sf == null || tf < sf)) result = "HIT_TARGET";
  else if (sf != null && (tf == null || sf < tf)) result = "HIT_STOPLOSS";
  else if (tf != null && sf != null) result = "BOTH_SAME_DAY";
  else if (w.length < H) result = "OPEN";
  else if (T == null && S == null) result = "NO_LEVELS";
  else result = "EXPIRED";
  const last = w.at(-1);
  const endI = ["HIT_TARGET", "BOTH_SAME_DAY"].includes(result) ? tf : result === "HIT_STOPLOSS" ? sf : last.i;
  const seg = w.filter(b => b.i <= endI);
  const hi = Math.max(...seg.map(b => b.h)), lo = Math.min(...seg.map(b => b.l)), sg = L ? 1 : -1;
  const hit = ["HIT_TARGET", "HIT_STOPLOSS", "BOTH_SAME_DAY"].includes(result);
  return {
    id: t.id, result, entry_px: entryPx, entry_date: entryDate,
    resolved_on: hit ? w.find(b => b.i === endI).date : null, days: hit ? endI - scan + 1 : null,
    max_gain_pct: r2(L ? (hi - entryPx) * 100 / entryPx : (entryPx - lo) * 100 / entryPx),
    max_loss_pct: r2(L ? (lo - entryPx) * 100 / entryPx : (entryPx - hi) * 100 / entryPx),
    return_at_horizon_pct: r2(sg * (last.c - entryPx) * 100 / entryPx), window_end: last.date,
  };
}
