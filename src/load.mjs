// Loads Tip Trail data into a Relate graph. Shared by Node (src/run.mjs) and the browser (web/app.mjs):
// only g.run(cypher, params) is used.
export function parseQueries(text) {
  const out = {}; let name = null, buf = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\/\/ name: (\S+)/);
    if (m) { if (name) out[name] = buf.join("\n").trim(); name = m[1]; buf = []; }
    else if (name) buf.push(line);
  }
  if (name) out[name] = buf.join("\n").trim();
  return out;
}
const dayNo = (d) => Math.round(Date.parse(d + "T00:00:00Z") / 86400000);
export const minutesOf = (t) => t ? (+t.slice(0, 2)) * 60 + (+t.slice(3, 5)) : null;
export const atMin = (date, time) => dayNo(date) * 1440 + (minutesOf(time) ?? 0);

export function loadGraph(g, d, Q) {
  for (const [label, prop] of [["Tip", "id"], ["Stock", "symbol"], ["Channel", "name"], ["Influencer", "id"], ["SebiOrder", "id"], ["Source", "id"], ["Bar", "i"]])
    g.run(`CREATE INDEX ${label.toLowerCase()}_${prop} IF NOT EXISTS FOR (n:${label}) ON (n.${prop})`);
  g.run("UNWIND $rows AS x CREATE (:Source {id: x.id, title: x.title, date: x.date, url: x.url, kind: x.kind})", { rows: d.sources });
  g.run("UNWIND $rows AS x CREATE (:SebiOrder {id: x.id, date: x.date, url: x.url, kind: x.kind, source: x.id})", { rows: d.sources.filter(s => s.id.startsWith("SEBI")) });
  g.run("UNWIND $rows AS x CREATE (:Influencer {id: x.id, name: x.name, brand: x.brand, note: x.note})", { rows: d.influencers });
  g.run(`UNWIND $rows AS x MATCH (i:Influencer {id: x.id}) UNWIND x.orders AS oid MATCH (o:SebiOrder {id: oid}) CREATE (i)-[:RULED_BY]->(o)`,
    { rows: d.influencers.map(i => ({ id: i.id, orders: (i.ruled_by ?? "").split(";").filter(Boolean) })) });
  g.run("UNWIND $rows AS x CREATE (:Channel {name: x.name, kind: x.kind, members: x.members, fee_inr: x.fee_inr, source: x.source + ' p' + x.page})",
    { rows: d.channels.map(c => ({ ...c, members: c.members == null ? null : +c.members, fee_inr: c.fee_inr == null ? null : +c.fee_inr })) });
  const stocks = [...new Map(d.tips.map(t => [t.symbol, { symbol: t.symbol, name: t.stock }])).values()];
  g.run("UNWIND $rows AS x CREATE (:Stock {symbol: x.symbol, name: x.name})", { rows: stocks });
  g.run(`UNWIND $rows AS x
    MATCH (i:Influencer {name: x.influencer}), (s:Stock {symbol: x.symbol}), (src:Source {id: x.source})
    CREATE (t:Tip {id: x.id, market: x.market, open_min: x.open_min, close_min: x.close_min, posted_date: x.posted_date, posted_time: x.posted_time, posted_min: x.posted_min, venue: x.venue, stock: x.stock, symbol: x.symbol,
      direction: x.direction, entry_type: x.entry_type, entry: x.entry, target: x.target, stoploss: x.stoploss,
      entry_raw: x.entry_raw, target_raw: x.target_raw, stoploss_raw: x.stoploss_raw, adj_factor: x.adj_factor, adj_note: x.adj_note,
      horizon: x.horizon, quote: x.quote, page: x.page, note: x.note, evidence: x.evidence, source: x.source + ' p' + x.page})
    CREATE (i)-[:POSTED {date: x.posted_date, time: x.posted_time}]->(t)
    CREATE (t)-[:ON]->(s)
    CREATE (t)-[:CITES {page: x.page}]->(src)`, { rows: d.tips });
  const carried = [
    ...d.tips.map(t => ({ tip: t.id, channel: t.venue, date: t.posted_date, time: t.posted_time, basis: "first posting", source: t.source + " p" + t.page })),
    ...d.postings.map(p => ({ tip: p.tip_id, channel: p.channel, date: p.posted_date, time: p.posted_time, basis: p.time_basis, source: p.source + " p" + p.page })),
  ].map(r => ({ ...r, at_min: atMin(r.date, r.time) }));
  g.run(`UNWIND $rows AS x MATCH (c:Channel {name: x.channel}), (t:Tip {id: x.tip})
    CREATE (c)-[:CARRIED {date: x.date, time: x.time, at_min: x.at_min, basis: x.basis, source: x.source}]->(t)`, { rows: carried });
  g.run(Q.carry_offsets);
  g.run(`UNWIND $rows AS x MATCH (t:Tip {id: x.tip_id}) MATCH (c:Channel {name: t.venue})
    CREATE (c)-[:MEMBERS_TRADED {buy: x.buy, sell: x.sell, segment: x.segment, traded_on: x.traded_on, source: x.source + ' p' + x.page}]->(t)`,
    { rows: d.followers.map(f => ({ ...f, buy: +f.members_buy, sell: +f.members_sell })) });
  g.run(`UNWIND $rows AS x MATCH (i:Influencer)-[:POSTED]->(t:Tip {id: x.tip_id})
    CREATE (i)-[:OWN_ORDER {result: x.own_order, checked: x.checked_dates, source: x.source + ' p' + x.page}]->(t)`, { rows: d.selfTrades });
  g.run(`UNWIND $rows AS x MATCH (i:Influencer {id: x.influencer})
    CREATE (i)-[:HAS_FACT]->(:Fact {id: x.id, kind: x.kind, text: x.text, value: x.value, source: x.source + ' p' + x.page})`, { rows: d.facts });
  g.run(Q.co_posted);
  // US (SEC complaint): every post, buy and sale with its clock time, as edges from influencer to stock.
  if (d.events?.length) {
    g.run(`UNWIND $rows AS x MATCH (i:Influencer {name: x.influencer})
      MERGE (s:Stock {symbol: x.ticker})
      FOREACH (_ IN CASE WHEN x.kind = 'POST' THEN [1] ELSE [] END | CREATE (i)-[:SAID {id: x.id, date: x.date, time: x.time, at_min: x.at_min, text: x.says, source: 'SEC-ATLAS p' + x.page}]->(s))
      FOREACH (_ IN CASE WHEN x.kind = 'SELL' THEN [1] ELSE [] END | CREATE (i)-[:SOLD {id: x.id, date: x.date, time: x.time, at_min: x.at_min, shares: x.shares, price: x.price, window: x.window, source: 'SEC-ATLAS p' + x.page}]->(s))
      FOREACH (_ IN CASE WHEN x.kind = 'BUY' THEN [1] ELSE [] END | CREATE (i)-[:BOUGHT {id: x.id, date: x.date, time: x.time, at_min: x.at_min, shares: x.shares, price: x.price, source: 'SEC-ATLAS p' + x.page}]->(s))`,
      { rows: d.events.map(e => ({ ...e, at_min: atMin(e.date, e.time), shares: e.shares == null ? null : +e.shares, price: e.price == null ? null : +e.price })) });
  }
}

// Node only: price bars as graph nodes, then verdicts computed by Cypher.
export function loadBarsAndJudge(g, barsBySymbol, Q) {
  for (const [symbol, bars] of Object.entries(barsBySymbol)) {
    for (let k = 0; k < bars.length; k += 2000)
      g.run(`UNWIND $rows AS x MATCH (s:Stock {symbol: $sym})
        CREATE (s)-[:HAS_BAR]->(:Bar {sym: $sym, i: x.i, date: x.date, o: x.o, h: x.h, l: x.l, c: x.c})`, { sym: symbol, rows: bars.slice(k, k + 2000) });
  }
  for (const q of ["entry_first_bar", "entry_price", "limit_trigger", "verdicts", "not_triggered", "no_price"]) g.run(Q[q]);
}

// Browser: verdicts were computed by Cypher in `npm run check`; recreate the same Verdict nodes from that output.
export function loadVerdicts(g, verdicts) {
  g.run(`UNWIND $rows AS x MATCH (t:Tip {id: x.id})
    CREATE (t)-[:OUTCOME]->(:Verdict {tip: x.id, result: x.result, entry_px: x.entry_px, entry_date: x.entry_date, resolved_on: x.resolved_on, days: x.days,
      max_gain_pct: x.max_gain_pct, max_loss_pct: x.max_loss_pct, return_at_horizon_pct: x.return_at_horizon_pct, window_end: x.window_end, horizon: t.horizon, rule: 'tiptrail-v1', computed_by: 'cypher (npm run check)'})`,
    { rows: verdicts });
}
