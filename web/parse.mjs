// Tip text -> structured call. Pure function, shared by the browser and the MCP server.
// Rule "no quote, no tip": every number kept is written in the message itself.
const STOP = new Set("BUY SELL SHORT LONG TARGET TGT TP SL STOP LOSS STOPLOSS CMP ENTRY NSE BSE NIFTY ABOVE BELOW NEAR ADD ADDED HOLD BREAKOUT INTRADAY SWING POSITIONAL CALL PUT CE PE FUT AND THE FOR WITH NOW TODAY RS INR USD AT OR TO IN ON OF A I".split(" "));
const num = (re, s) => { const m = s.match(re); return m ? +m[1].replace(/,/g, "") : null; };

// Same rules as src/telegram.mjs: a number is kept only if it is written in the message.
export function parseTip(text) {
  const t = text.replace(/\s+/g, " ").trim();
  // "won't / unlikely to / will not fall below X" = a buy call with a floor (stop-loss) at X
  const floor = num(/\b(?:won'?t|wont|will not|unlikely to|not|never|doesn'?t)\s+(?:even\s+)?(?:fall|go|drop|break)\s+(?:below|under)\s*(?:rs\.?|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i, t);
  const long = floor != null || /\b(buy|long|accumulate|add(ed)?|bullish|breakout|going up|cross)\b/i.test(t);
  const short = floor == null && /\b(sell|short|bearish|breakdown|will fall|going down)\b/i.test(t);
  const direction = long && !short ? "LONG" : short && !long ? "SHORT" : long ? "LONG" : null;
  const target = num(/\b(?:target|tgt|tp|t1)s?\s*(?:is|of|at|:|-|@)?\s*(?:rs\.?|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i, t);
  const stoploss = num(/\b(?:sl|stop\s*-?\s*loss|stoploss)\s*[:\-@]?\s*(?:rs\.?|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i, t) ?? floor;
  const entry = num(/(?:@|\b(?:entry|cmp|near|at)\b)\s*[:\-@]?\s*(?:rs\.?|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i, t)
    ?? (floor == null ? num(/\b(?:buy|sell)\s*(?:above|below)?\s*[:\-@]?\s*(?:rs\.?|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i, t) : null);
  const dollar = t.match(/\$([A-Za-z]{1,6})\b/);
  const caps = (t.match(/\b[A-Z][A-Z0-9&-]{1,14}\b/g) ?? []).filter(w => !STOP.has(w) && !/^\d/.test(w));
  const words = t.replace(/[^A-Za-z& ]/g, " ").split(" ").filter(w => w.length > 2 && !STOP.has(w.toUpperCase()));
  return { text: t, direction, target, stoploss, entry, stockGuess: dollar?.[1]?.toUpperCase() ?? caps[0] ?? words.slice(0, 2).join(" ") };
}

