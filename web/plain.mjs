// One plain-English paragraph per tip, for people who have never traded. Built only from the verdict numbers.
const cur = (m) => m === "US" ? "$" : "₹";
const money = (m, x) => `${x < 0 ? "lost " : "made "}${cur(m)}${Math.abs(Math.round(x)).toLocaleString(m === "US" ? "en-US" : "en-IN")}`;

// t: { stock, direction, target, stoploss, horizon, market }  v: { result, days, return_at_horizon_pct }  exitPct: % on the money, optional
export function plain(t, v, exitPct) {
  const up = t.direction === "LONG", stock = t.stock, h = t.horizon ?? 20, m = t.market ?? "IN";
  const said = `The tip: ${stock} will go ${up ? "up" : "down"}${t.target != null ? ` to ${t.target}` : ""}${t.stoploss != null ? (up ? `, and won't fall below ${t.stoploss}` : `, and won't rise above ${t.stoploss}`) : ""}.`;
  const d = v.days, days = d ? `${d} trading day${d === 1 ? "" : "s"}` : null, ret = v.return_at_horizon_pct;
  const moved = ret == null ? "" : `${Math.abs(ret).toFixed(1)}% ${ret >= 0 ? "the way the tip said" : "the opposite way"}`;
  const what = {
    HIT_TARGET: `<b>It worked:</b> the price reached ${t.target} in ${days}.`,
    TARGET_PASSED_AT_ENTRY: `<b>Too late to matter:</b> by the time you could buy, the price was already past ${t.target}.`,
    HIT_STOPLOSS: `<b>It failed:</b> the price broke through ${t.stoploss} in ${days}, so anyone following would have been stopped out at a loss.`,
    STOP_PASSED_AT_ENTRY: `<b>It failed at once:</b> by the time you could buy, the price was already past the stop-loss of ${t.stoploss}.`,
    EXPIRED: `<b>Nothing happened as promised:</b> in ${h} trading days the price reached neither level. By then it had moved ${moved}.`,
    NO_LEVELS: `<b>No exact price was given.</b> ${h} trading days later the price had moved ${moved}.`,
    NOT_TRIGGERED: `<b>No trade:</b> the price never came to the buy level the tip named.`,
    NO_PRICE: `<b>We couldn't check this one:</b> no price data (the stock may be delisted).`,
    OPEN: `<b>Still running:</b> the checking window hasn't finished yet.`,
  }[v.result] ?? "";
  const cash = exitPct == null ? "" : ` Following it with ${cur(m)}10,000 would have ${money(m, 100 * exitPct)}.`;
  return `${said} ${what}${cash}`;
}

export function exitPctOf(t, v) {
  if (!v || v.entry_px == null) return null;
  const sg = t.direction === "LONG" ? 1 : -1, r = (x) => Math.round(sg * (x - v.entry_px) * 10000 / v.entry_px) / 100;
  if (v.result === "HIT_TARGET" && t.tgt != null) return r(t.tgt);
  if (v.result === "HIT_STOPLOSS" && t.sl != null) return r(t.sl);
  if (/PASSED_AT_ENTRY/.test(v.result)) return 0;
  return v.return_at_horizon_pct ?? null;
}
