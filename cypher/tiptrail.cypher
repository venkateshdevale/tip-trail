// Tip Trail: every query the app runs. Same text in Node (npm run check) and in the browser (Relate WASM).
// Verdicts are computed HERE, in Cypher, from (:Bar) price nodes. No AI decides an outcome.
// Times are local exchange minutes after midnight, kept on each tip: NSE opens 09:15 (555) and closes 15:30 (930);
// US markets open 09:30 (570) and close 16:00 (960).

// name: entry_first_bar
// The first trading day on or after the day the tip was posted.
MATCH (t:Tip)-[:ON]->(s:Stock)-[:HAS_BAR]->(b:Bar)
WHERE b.date >= t.posted_date
WITH t, min(b.i) AS fi
MATCH (t)-[:ON]->(:Stock)-[:HAS_BAR]->(f:Bar {i: fi})
SET t.f_i = fi,
    t.mode = CASE
      WHEN f.date > t.posted_date OR (t.posted_min IS NOT NULL AND t.posted_min < t.open_min) THEN 'open_first_bar'
      WHEN t.entry_type = 'today' THEN 'today'
      WHEN t.posted_min IS NOT NULL AND t.posted_min >= t.close_min THEN 'open_next_bar'
      ELSE 'close_same_day' END
RETURN count(t) AS tips

// name: entry_price
// Posted before the open (or on a holiday): entry = that bar's open.
// Posted during the session (or time unknown on a trading day): entry = that day's close, checking starts next day.
// Posted after the close: entry = next day's open.
// "... today" tips (e.g. "it breaks 12 today"): judged on the posting day's own bar, entry = that day's open.
MATCH (t:Tip)-[:ON]->(:Stock)-[:HAS_BAR]->(e:Bar)
WHERE (t.mode IN ['open_first_bar', 'today'] AND e.i = t.f_i) OR (t.mode = 'open_next_bar' AND e.i = t.f_i + 1) OR (t.mode = 'close_same_day' AND e.i = t.f_i)
SET t.entry_px = CASE WHEN t.mode = 'close_same_day' THEN e.c ELSE e.o END,
    t.entry_date = e.date,
    t.scan_from = CASE WHEN t.mode = 'close_same_day' THEN e.i + 1 ELSE e.i END
RETURN count(t) AS tips

// name: limit_trigger
// "Entry at X" tips only start when the price actually trades at X inside the window.
MATCH (t:Tip {entry_type: 'limit'})-[:ON]->(:Stock)-[:HAS_BAR]->(b:Bar)
WHERE b.i >= t.scan_from AND b.i < t.scan_from + t.horizon AND b.l <= t.entry AND b.h >= t.entry
WITH t, min(b.i) AS ti
MATCH (t)-[:ON]->(:Stock)-[:HAS_BAR]->(b:Bar {i: ti})
SET t.entry_px = t.entry, t.entry_date = b.date, t.scan_from = ti + 1, t.triggered = true
RETURN count(t) AS tips

// name: verdicts
// One (:Verdict) per tip, written from the price bars in its window.
MATCH (t:Tip)
WHERE t.scan_from IS NOT NULL AND (t.entry_type IN ['market', 'today'] OR t.triggered = true)
OPTIONAL MATCH (t)-[:ON]->(:Stock)-[:HAS_BAR]->(b:Bar)
WHERE b.i >= t.scan_from AND b.i < t.scan_from + t.horizon
WITH t, collect(b) AS w
WITH t, w,
  [b IN w WHERE t.target IS NOT NULL AND ((t.direction = 'LONG' AND b.h >= t.target) OR (t.direction = 'SHORT' AND b.l <= t.target)) | b.i] AS th,
  [b IN w WHERE t.stoploss IS NOT NULL AND ((t.direction = 'LONG' AND b.l <= t.stoploss) OR (t.direction = 'SHORT' AND b.h >= t.stoploss)) | b.i] AS sh,
  reduce(m = -1, b IN w | CASE WHEN b.i > m THEN b.i ELSE m END) AS last_i
WITH t, w, last_i,
  reduce(m = null, x IN th | CASE WHEN m IS NULL OR x < m THEN x ELSE m END) AS tf,
  reduce(m = null, x IN sh | CASE WHEN m IS NULL OR x < m THEN x ELSE m END) AS sf
WITH t, w, last_i, tf, sf,
  CASE
    WHEN size(w) = 0 THEN 'NO_PRICE'
    WHEN t.target IS NOT NULL AND ((t.direction = 'LONG' AND t.entry_px >= t.target) OR (t.direction = 'SHORT' AND t.entry_px <= t.target)) THEN 'TARGET_PASSED_AT_ENTRY'
    WHEN t.stoploss IS NOT NULL AND ((t.direction = 'LONG' AND t.entry_px <= t.stoploss) OR (t.direction = 'SHORT' AND t.entry_px >= t.stoploss)) THEN 'STOP_PASSED_AT_ENTRY'
    WHEN tf IS NOT NULL AND (sf IS NULL OR tf < sf) THEN 'HIT_TARGET'
    WHEN sf IS NOT NULL AND (tf IS NULL OR sf < tf) THEN 'HIT_STOPLOSS'
    WHEN tf IS NOT NULL AND sf IS NOT NULL THEN 'BOTH_SAME_DAY'
    WHEN size(w) < t.horizon THEN 'OPEN'
    WHEN t.target IS NULL AND t.stoploss IS NULL THEN 'NO_LEVELS'
    ELSE 'EXPIRED' END AS result
WITH t, w, last_i, result,
  CASE WHEN result IN ['HIT_TARGET', 'BOTH_SAME_DAY'] THEN tf WHEN result = 'HIT_STOPLOSS' THEN sf ELSE last_i END AS end_i
WITH t, w, last_i, result, end_i,
  [b IN w WHERE b.i <= end_i] AS seg,
  [b IN w WHERE b.i = last_i] AS lastbar,
  [b IN w WHERE b.i = end_i] AS endbar
WITH t, result, end_i, lastbar, endbar,
  reduce(m = null, b IN seg | CASE WHEN m IS NULL OR b.h > m THEN b.h ELSE m END) AS hi,
  reduce(m = null, b IN seg | CASE WHEN m IS NULL OR b.l < m THEN b.l ELSE m END) AS lo
WITH t, result, end_i, hi, lo,
  CASE WHEN size(lastbar) = 0 THEN null ELSE lastbar[0].c END AS close_h,
  CASE WHEN size(endbar) = 0 THEN null ELSE endbar[0].date END AS end_date,
  CASE WHEN size(lastbar) = 0 THEN null ELSE lastbar[0].date END AS window_end,
  CASE WHEN t.direction = 'LONG' THEN 1 ELSE -1 END AS sgn
CREATE (t)-[:OUTCOME]->(v:Verdict {
  tip: t.id, result: result, entry_px: t.entry_px, entry_date: t.entry_date,
  resolved_on: CASE WHEN result IN ['HIT_TARGET', 'HIT_STOPLOSS', 'BOTH_SAME_DAY'] THEN end_date ELSE null END,
  days: CASE WHEN result IN ['HIT_TARGET', 'HIT_STOPLOSS', 'BOTH_SAME_DAY'] THEN end_i - t.scan_from + 1 ELSE null END,
  max_gain_pct: CASE WHEN hi IS NULL THEN null WHEN sgn = 1 THEN round((hi - t.entry_px) * 10000.0 / t.entry_px) / 100 ELSE round((t.entry_px - lo) * 10000.0 / t.entry_px) / 100 END,
  max_loss_pct: CASE WHEN lo IS NULL THEN null WHEN sgn = 1 THEN round((lo - t.entry_px) * 10000.0 / t.entry_px) / 100 ELSE round((t.entry_px - hi) * 10000.0 / t.entry_px) / 100 END,
  return_at_horizon_pct: CASE WHEN close_h IS NULL THEN null ELSE round(sgn * (close_h - t.entry_px) * 10000.0 / t.entry_px) / 100 END,
  window_end: window_end, horizon: t.horizon, rule: 'tiptrail-v1', computed_by: 'cypher'
})
RETURN count(v) AS verdicts

// name: not_triggered
MATCH (t:Tip {entry_type: 'limit'})
WHERE t.scan_from IS NOT NULL AND t.triggered IS NULL
CREATE (t)-[:OUTCOME]->(:Verdict {tip: t.id, result: 'NOT_TRIGGERED', horizon: t.horizon, rule: 'tiptrail-v1', computed_by: 'cypher'})
RETURN count(t) AS tips

// name: no_price
MATCH (t:Tip) WHERE NOT (t)-[:OUTCOME]->(:Verdict)
CREATE (t)-[:OUTCOME]->(:Verdict {tip: t.id, result: 'NO_PRICE', rule: 'tiptrail-v1', computed_by: 'cypher'})
RETURN count(t) AS tips

// name: verdict_rows
MATCH (t:Tip)-[:OUTCOME]->(v:Verdict)
RETURN t.id AS id, v.result AS result, v.entry_px AS entry_px, v.entry_date AS entry_date, v.resolved_on AS resolved_on, v.days AS days,
       v.max_gain_pct AS max_gain_pct, v.max_loss_pct AS max_loss_pct, v.return_at_horizon_pct AS return_at_horizon_pct, v.window_end AS window_end
ORDER BY id

// name: outcome_counts
MATCH (t:Tip)-[:OUTCOME]->(v:Verdict)
RETURN v.result AS result, count(*) AS tips, collect(t.id) AS ids
ORDER BY tips DESC

// name: copy_rings
// The same tip carried by several channels within 15 minutes = a copy ring. Reach = members of all those channels.
MATCH (i:Influencer)-[:POSTED]->(t:Tip)<-[r:CARRIED]-(c:Channel)
WITH i, t, collect(c.name) AS channels, sum(coalesce(c.members, 0)) AS reach, max(r.minutes_after) AS spread_min, count(c) AS n
WHERE n >= 2 AND spread_min <= 15
OPTIONAL MATCH (t)-[:OUTCOME]->(v:Verdict)
RETURN t.id AS tip, t.stock AS stock, t.direction AS direction, t.target_raw AS target_raw, t.posted_date AS posted, i.name AS influencer,
       n AS channels_n, reach, spread_min, v.result AS result, channels
ORDER BY channels_n DESC, reach DESC

// name: co_posted
// Channel-to-channel edges: two channels that carried the same tip within 15 minutes.
MATCH (a:Channel)-[ra:CARRIED]->(t:Tip)<-[rb:CARRIED]-(b:Channel)
WHERE a.name < b.name AND abs(ra.at_min - rb.at_min) <= 15
WITH a, b, count(t) AS shared
MERGE (a)-[e:CO_POSTED]->(b) SET e.tips = shared
RETURN count(e) AS edges

// name: ring_channels
MATCH (a:Channel)-[e:CO_POSTED]-(b:Channel)
WITH a, count(b) AS partners, sum(e.tips) AS shared
RETURN a.name AS channel, a.members AS members, partners, shared ORDER BY partners DESC, shared DESC

// name: before_sebi
// Every tip on one timeline against the SEBI actions taken on the same person.
MATCH (i:Influencer)-[:POSTED]->(t:Tip)
MATCH (i)-[:RULED_BY]->(o:SebiOrder)
WITH i, t, o ORDER BY o.date
WITH i, t, collect(o) AS orders
OPTIONAL MATCH (t)-[:OUTCOME]->(v:Verdict)
RETURN i.name AS influencer, t.id AS tip, t.posted_date AS posted, t.stock AS stock, v.result AS result,
       [o IN orders WHERE o.date <= t.posted_date | o.kind] AS sebi_actions_before,
       [o IN orders WHERE o.date > t.posted_date | o.kind][0] AS next_sebi_action
ORDER BY posted

// name: followed_unbacked
// Tips SEBI checked twice: how many members traded on it, and whether the tipster placed an order himself.
MATCH (t:Tip)
OPTIONAL MATCH (c:Channel)-[m:MEMBERS_TRADED]->(t)
OPTIONAL MATCH (i:Influencer)-[o:OWN_ORDER]->(t)
WITH t, sum(coalesce(m.buy, 0) + coalesce(m.sell, 0)) AS member_orders, collect(DISTINCT o.result) AS own
WHERE member_orders > 0 OR size(own) > 0
OPTIONAL MATCH (t)-[:OUTCOME]->(v:Verdict)
RETURN t.id AS tip, t.posted_date AS posted, t.stock AS stock, member_orders, own AS own_order, v.result AS result, t.quote AS quote
ORDER BY posted

// name: search
// The browser search box: a stock, a channel, a tip id or words from a quote -> the record and its paths.
MATCH (t:Tip)-[:ON]->(s:Stock)
WHERE toLower(t.stock) CONTAINS toLower($q) OR toLower(s.symbol) CONTAINS toLower($q) OR toLower(t.id) = toLower($q) OR toLower(t.quote) CONTAINS toLower($q)
   OR EXISTS { MATCH (c:Channel)-[:CARRIED]->(t) WHERE toLower(c.name) CONTAINS toLower($q) }
   OR EXISTS { MATCH (p:Influencer)-[:POSTED]->(t) WHERE toLower(p.name) CONTAINS toLower($q) }
OPTIONAL MATCH (i:Influencer)-[:POSTED]->(t)
OPTIONAL MATCH (t)-[:OUTCOME]->(v:Verdict)
OPTIONAL MATCH (c:Channel)-[r:CARRIED]->(t)
OPTIONAL MATCH (t)-[:CITES]->(src:Source)
WITH t, s, i, v, src, collect(DISTINCT {name: c.name, members: c.members, minutes_after: r.minutes_after, time: r.time}) AS carried
RETURN t.id AS id, t.posted_date AS posted, t.posted_time AS time, t.stock AS stock, s.symbol AS symbol, t.direction AS direction, t.target AS tgt_adj, t.stoploss AS sl_adj, t.venue AS venue, t.adj_factor AS adj_factor, t.market AS market,
       t.entry_raw AS entry, t.target_raw AS target, t.stoploss_raw AS stoploss, t.horizon AS horizon, t.quote AS quote, t.page AS page, t.note AS note,
       i.name AS influencer, src.title AS source, src.url AS url, v.result AS result, v.entry_date AS entry_date, v.entry_px AS entry_px,
       v.resolved_on AS resolved_on, v.days AS days, v.max_gain_pct AS max_gain_pct, v.max_loss_pct AS max_loss_pct, v.return_at_horizon_pct AS ret_pct,
       carried
ORDER BY posted LIMIT 60

// name: tip_path
// The path behind one tip, for the path view.
MATCH (t:Tip {id: $id})
OPTIONAL MATCH p1 = (i:Influencer)-[:POSTED]->(t)
OPTIONAL MATCH p2 = (t)-[:ON]->(s:Stock)
OPTIONAL MATCH p3 = (t)-[:OUTCOME]->(v:Verdict)
OPTIONAL MATCH p4 = (i)-[:RULED_BY]->(o:SebiOrder)
OPTIONAL MATCH p5 = (c:Channel)-[:CARRIED]->(t)
OPTIONAL MATCH p6 = (t)-[:CITES]->(src:Source)
RETURN i.name AS influencer, s.name AS stock, v.result AS result, collect(DISTINCT o.kind + ' ' + o.date) AS sebi, collect(DISTINCT c.name) AS channels, src.title AS source

// name: carry_offsets
// minutes_after = how long after the first channel each channel carried the same tip.
MATCH (:Channel)-[r:CARRIED]->(t:Tip)
WITH t, min(r.at_min) AS first
MATCH (:Channel)-[r2:CARRIED]->(t)
SET r2.minutes_after = r2.at_min - first
RETURN count(r2) AS carried

// name: sold_while_promoting
// US (SEC complaint): an influencer posts a stock, then sells the same stock within 10 minutes.
MATCH (i:Influencer)-[p:SAID]->(s:Stock)<-[x:SOLD]-(i)
WHERE x.at_min >= p.at_min AND x.at_min - p.at_min <= 10
WITH i, s, p, collect(x) AS sells
RETURN i.name AS influencer, s.symbol AS stock, p.date AS date, p.time AS posted, p.text AS said,
       size(sells) AS sales, reduce(n = 0, x IN sells | n + coalesce(x.shares, 0)) AS shares_sold,
       reduce(m = 99, x IN sells | CASE WHEN x.at_min - p.at_min < m THEN x.at_min - p.at_min ELSE m END) AS first_sale_after_min,
       p.source AS source
ORDER BY date, posted

// name: echo_rings
// US: two different influencers posting the same stock within 5 minutes of each other.
MATCH (a:Influencer)-[p:SAID]->(s:Stock)<-[q:SAID]-(b:Influencer)
WHERE a.name < b.name AND abs(p.at_min - q.at_min) <= 5
WITH s, p.date AS date, collect(DISTINCT a.name) + collect(DISTINCT b.name) AS names, count(*) AS pairs
RETURN s.symbol AS stock, date, pairs, [n IN names WHERE n IS NOT NULL] AS influencers
ORDER BY pairs DESC

// name: us_summary
MATCH (i:Influencer)-[p:SAID]->(s:Stock)
OPTIONAL MATCH (i)-[x:SOLD]->(s) WHERE x.at_min >= p.at_min AND x.at_min - p.at_min <= 10
WITH p, count(x) AS sells
RETURN count(p) AS posts, sum(CASE WHEN sells > 0 THEN 1 ELSE 0 END) AS posts_followed_by_own_sale

// name: warning_signals
// Early-warning backtest: every red-flag signal with the date it became KNOWABLE (a verdict only counts once resolved).
// India: verdicts of tips with a target or stop-loss, and copy rings of 5+ paid groups. US: posts followed by the poster's own sale within 10 minutes.
MATCH (i:Influencer)-[:POSTED]->(t:Tip)-[:OUTCOME]->(v:Verdict)
WHERE (t.target IS NOT NULL OR t.stoploss IS NOT NULL) AND v.entry_px IS NOT NULL AND v.result <> 'OPEN'
RETURN i.name AS influencer, coalesce(v.resolved_on, v.window_end, v.entry_date) AS known_on,
       CASE WHEN v.result IN ['HIT_TARGET', 'TARGET_PASSED_AT_ENTRY'] THEN 'hit' ELSE 'miss' END AS signal, t.id AS evidence
UNION ALL
MATCH (i:Influencer)-[:POSTED]->(t:Tip)<-[r:CARRIED]-(c:Channel)
WITH i, t, count(c) AS groups, max(r.minutes_after) AS spread
WHERE groups >= 5 AND spread <= 15
RETURN i.name AS influencer, t.posted_date AS known_on, 'ring' AS signal, t.id AS evidence
UNION ALL
MATCH (i:Influencer)-[p:SAID]->(s:Stock)<-[x:SOLD]-(i)
WHERE x.at_min >= p.at_min AND x.at_min - p.at_min <= 10
WITH i, p, s
RETURN DISTINCT i.name AS influencer, p.date AS known_on, 'sold_after_post' AS signal, s.symbol + ' ' + p.time AS evidence

// name: odds_link
// "Before you act": chain a stock's daily bars into a path, (:Bar)-[:NEXT]->(:Bar), so the next N trading days are a graph walk.
MATCH (a:Bar), (b:Bar) WHERE b.i = a.i + 1 CREATE (a)-[:NEXT]->(b)
RETURN count(*) AS links

// name: odds
// From every past day, walk the next $h trading days: did the price move $up first (target) or $dn first (stop-loss)?
// History, not a prediction. $up / $dn are fractions in the tip's direction; $dir is 1 for buy, -1 for sell.
MATCH (b:Bar) WHERE b.i <= $last
MATCH (b)-[:NEXT*1..60]->(x:Bar)
WHERE x.i <= b.i + $h
WITH b, collect(x) AS w
WHERE size(w) = $h
WITH b,
  [y IN w WHERE $up IS NOT NULL AND (($dir = 1 AND y.h >= b.c * (1 + $up)) OR ($dir = -1 AND y.l <= b.c * (1 - $up))) | y.i] AS th,
  [y IN w WHERE $dn IS NOT NULL AND (($dir = 1 AND y.l <= b.c * (1 - $dn)) OR ($dir = -1 AND y.h >= b.c * (1 + $dn))) | y.i] AS sh,
  [y IN w WHERE y.i = b.i + $h | y.c][0] AS endc
WITH b, endc,
  reduce(m = null, v IN th | CASE WHEN m IS NULL OR v < m THEN v ELSE m END) AS tf,
  reduce(m = null, v IN sh | CASE WHEN m IS NULL OR v < m THEN v ELSE m END) AS sf
RETURN CASE WHEN tf IS NOT NULL AND (sf IS NULL OR tf < sf) THEN 'target_first'
            WHEN sf IS NOT NULL AND (tf IS NULL OR sf < tf) THEN 'stop_first'
            WHEN tf IS NOT NULL THEN 'same_day' ELSE 'neither' END AS outcome,
       count(*) AS days, sum(CASE WHEN $dir * (endc - b.c) > 0 THEN 1 ELSE 0 END) AS right_dir

// name: fan
// "What could happen next": from every past day, walk the next 1..$h trading days and take the spread of returns by day.
// The page draws these percentiles forward from today's price. History, not a forecast.
MATCH (b:Bar) WHERE b.i <= $last
MATCH p = (b)-[:NEXT*1..60]->(x:Bar)
WHERE length(p) <= $h
WITH length(p) AS day, x.c / b.c - 1 AS r
RETURN day, percentileCont(r, 0.05) AS p05, percentileCont(r, 0.25) AS p25, percentileCont(r, 0.5) AS p50,
       percentileCont(r, 0.75) AS p75, percentileCont(r, 0.95) AS p95, count(*) AS n
ORDER BY day

// ===================== World ripple: how a big move in one market spreads to others =====================
// Loaded in the browser: (:Market {sym, name}), (:Day {m, i, d, date, r, k}) = one trading day of one index, r = daily return.

// name: ripple_link
MATCH (a:Day)
MATCH (b:Day {k: a.m + ':' + toString(a.i + 1)})
CREATE (a)-[:NEXT]->(b)

// name: ripple_clear
MATCH (sh:Shock) DETACH DELETE sh

// name: ripple_build
// Every day the source index moved at least $th in direction $sign becomes a Shock node, linked to each other market's
// move over its next two trading sessions after that day.
MATCH (sm:Market {sym: $src})
MATCH (s:Day {m: $src}) WHERE s.r * $sign >= $th
MATCH (t:Day) WHERE t.d > s.d AND t.d <= s.d + 4 AND t.m <> $src
WITH sm, s, t ORDER BY t.d
WITH sm, s, t.m AS m, collect(t)[0] AS t1
OPTIONAL MATCH (t1)-[:NEXT]->(t2:Day)
MATCH (mk:Market {sym: m})
MERGE (sh:Shock {src: $src, date: s.date}) ON CREATE SET sh.r = s.r
MERGE (sm)-[:HAD]->(sh)
CREATE (sh)-[:HIT {move: (1 + t1.r) * (1 + coalesce(t2.r, 0.0)) - 1, first: t1.date}]->(mk)
RETURN count(*) AS n

// name: ripple_summary
MATCH (:Market {sym: $src})-[:HAD]->(sh:Shock)-[h:HIT]->(m:Market)
RETURN m.sym AS sym, m.name AS name, count(h) AS n, sum(CASE WHEN h.move * $sign > 0 THEN 1 ELSE 0 END) AS same,
       percentileCont(h.move, 0.5) AS med
ORDER BY toFloat(same) / n DESC

// name: ripple_days
MATCH (:Market {sym: $src})-[:HAD]->(sh:Shock)-[h:HIT]->(m:Market)
WITH sh, collect({sym: m.sym, move: h.move}) AS hits
RETURN sh.date AS date, sh.r AS r, hits
ORDER BY sh.r * $sign DESC
LIMIT 15
