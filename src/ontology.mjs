// The Tip Trail ontology (Neo4j Ontology Graph Spec 1.1.0), generated from the live graph plus plain descriptions.
// Stored INSIDE the Relate database with CALL db.ontology.set(...) (preview feature "ontology"), so an AI assistant
// can read the real labels, relationship types and property names before it writes Cypher.
const DESC = {
  Influencer: "A person or channel who gave stock tips. People SEBI ruled against, and SEC defendants (allegations in a complaint, not proven; see note).",
  Tip: "One stock tip, quoted word for word from a SEBI order or SEC complaint, with document + page. Levels (entry/target/stoploss) are split-adjusted; *_raw are as said.",
  Stock: "An NSE (market IN) or US (market US) stock or index, by symbol.",
  Verdict: "What actually happened after a tip, computed by Cypher from daily prices: HIT_TARGET, HIT_STOPLOSS, EXPIRED, NO_LEVELS, NOT_TRIGGERED, TARGET_PASSED_AT_ENTRY, STOP_PASSED_AT_ENTRY, NO_PRICE, OPEN.",
  Channel: "A paid WhatsApp group, paid session batch, X (Twitter) or Discord where tips were carried. members = group size from the order.",
  SebiOrder: "A regulator action on an influencer (SEBI warning / interim order / final order) with date and PDF url.",
  Source: "A public document a tip is quoted from (SEBI order, SEC complaint), with url.",
  Fact: "A number quoted from an order (claim or record), e.g. participants' losses. Not computed by Tip Trail.",
};
const RDESC = {
  POSTED: ["Influencer", "Tip", "The influencer gave this tip (date, time)."],
  ON: ["Tip", "Stock", "The tip is about this stock."],
  OUTCOME: ["Tip", "Verdict", "The verdict Cypher computed for the tip."],
  CARRIED: ["Channel", "Tip", "The channel carried this tip; minutes_after = delay after the first channel."],
  CO_POSTED: ["Channel", "Channel", "Two channels carried the same tip within 15 minutes; tips = how many."],
  MEMBERS_TRADED: ["Channel", "Tip", "Members SEBI found placing orders after the tip (buy, sell, segment)."],
  OWN_ORDER: ["Influencer", "Tip", "Exchange data on the tipster's own order in that stock that day (result 'none')."],
  RULED_BY: ["Influencer", "SebiOrder", "The regulator acted against this influencer."],
  CITES: ["Tip", "Source", "The document and page the tip is quoted from."],
  HAS_FACT: ["Influencer", "Fact", "A quoted claim or record about the influencer."],
  SAID: ["Influencer", "Stock", "US minute log: a post about the stock (date, time, at_min, text)."],
  SOLD: ["Influencer", "Stock", "US minute log: the influencer sold shares (date, time, at_min, shares, price)."],
  BOUGHT: ["Influencer", "Stock", "US minute log: the influencer bought shares."],
};
const t = (v) => Array.isArray(v) ? "LIST<ANY>" : typeof v === "number" ? (Number.isInteger(v) ? "INTEGER" : "FLOAT") : typeof v === "boolean" ? "BOOLEAN" : "STRING";
export function buildOntology(g) {
  const nodes = {}, relationships = {};
  for (const [label, description] of Object.entries(DESC)) {
    const rows = g.run(`MATCH (n:${label}) RETURN properties(n) AS p LIMIT 300`);
    const props = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.p)) if (v != null && !props[k] && !/^(f_i|mode|scan_from|triggered)$/.test(k)) props[k] = { type: t(v) };
    nodes[label] = { label, description, properties: props };
  }
  for (const [type, [from, to, description]] of Object.entries(RDESC)) {
    const rows = g.run(`MATCH ()-[r:${type}]->() RETURN properties(r) AS p LIMIT 300`);
    const props = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.p)) if (v != null && !props[k]) props[k] = { type: t(v) };
    relationships[type] = { type, from: { node: from }, to: { node: to }, description, properties: props };
  }
  return { schema: "https://neo4j.com/docs/ontology-graph-spec/1.1.0/schema.json", version: "1", id: "tip-trail", name: "Tip Trail",
    description: "Finfluencer stock tips from SEBI orders and an SEC complaint, checked against daily prices. Verdicts are computed by Cypher. Not investment advice.", nodes, relationships };
}
