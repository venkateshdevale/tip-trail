// npm run mcp: Tip Trail as an MCP server (stdio, JSON-RPC 2.0). An AI assistant can ASK; the Relate graph DECIDES.
// Tools: check_tip, tipster_record, copy_rings, early_warning, ask_graph (read-only Cypher).
// Add to Claude Desktop's config:  { "mcpServers": { "tip-trail": { "command": "node", "args": ["<path>/tip-trail/src/mcp.mjs"] } } }
import fs from "node:fs";
import readline from "node:readline";
import { Graph } from "./db.mjs";
import { parseQueries, loadGraph, loadVerdicts } from "./load.mjs";
import { searchStocks } from "./search.mjs";
import { judgeTip } from "./judge.mjs";
import { parseTip } from "../web/parse.mjs";
import { buildOntology } from "./ontology.mjs";

const root = new URL("..", import.meta.url);
const Q = parseQueries(fs.readFileSync(new URL("cypher/tiptrail.cypher", root), "utf8"));
const D = JSON.parse(fs.readFileSync(new URL("web/data.json", root), "utf8"));
const g = new Graph("ontology"); loadGraph(g, D, Q); loadVerdicts(g, D.verdicts);
g.run("CALL db.ontology.set($o)", { o: JSON.stringify(buildOntology(g)) });
const NOT_ADVICE = "Past outcomes only. Not investment advice.";

const TOOLS = [
  { name: "check_tip", description: "Check a stock tip message against real daily prices. Returns the verdict (target hit / stop-loss hit / expired), what 10,000 would have become, and how often a tip with these levels worked in this stock's own history. The verdict is computed by Cypher in an embedded Relate graph, never by the AI.",
    inputSchema: { type: "object", properties: { text: { type: "string", description: "The tip exactly as received, e.g. 'BUY SAIL @118 target 130 SL 112'" }, posted_at: { type: "string", description: "When it was posted, ISO local time, e.g. 2024-01-04T12:25" }, market: { type: "string", enum: ["IN", "US"], description: "IN = NSE India (default), US" }, stock: { type: "string", description: "Optional stock name or symbol if the text doesn't name it clearly" }, horizon_days: { type: "number", description: "Trading days to check (default 20)" } }, required: ["text", "posted_at"] } },
  { name: "tipster_record", description: "Scorecard of a tipster in the SEBI/SEC case graph: tips, targets hit, stop-losses hit, and posts followed by their own sale within 10 minutes.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "e.g. 'Avadhut Sathe' or 'Gary Deel'" } }, required: ["name"] } },
  { name: "copy_rings", description: "Tips sent to several paid groups within 15 minutes (a graph pattern over CARRIED edges), with members reached and the verdict.", inputSchema: { type: "object", properties: {} } },
  { name: "early_warning", description: "Backtest: the date the graph would have raised a red flag on each tipster vs when the regulator acted, with honest limits.", inputSchema: { type: "object", properties: {} } },
  { name: "get_ontology", description: "Read the graph's ontology (labels, relationship types, property names and types, with descriptions), stored inside the Relate database. Call this BEFORE writing Cypher for ask_graph.", inputSchema: { type: "object", properties: {} } },
  { name: "ask_graph", description: "Run a READ-ONLY Cypher query on the case graph. Call get_ontology first for exact names. Labels: Influencer, Tip, Stock, Verdict, Channel, SebiOrder, Source, Fact. Relationships: POSTED, ON, OUTCOME, CARRIED, CO_POSTED, MEMBERS_TRADED, OWN_ORDER, RULED_BY, CITES, SAID, SOLD, BOUGHT.",
    inputSchema: { type: "object", properties: { cypher: { type: "string" }, params: { type: "object" } }, required: ["cypher"] } },
];

async function call(name, args = {}) {
  if (name === "check_tip") {
    const p = parseTip(String(args.text ?? "")), market = args.market === "US" || /\$[A-Za-z]{1,6}/.test(args.text) ? "US" : "IN";
    const found = (await searchStocks(args.stock || p.stockGuess, market))[0];
    if (!found) return { error: `Could not find the stock "${args.stock || p.stockGuess}" on ${market === "US" ? "US markets" : "NSE"}. Pass "stock".` };
    if (!p.direction) return { error: "The text has no buy/sell call. Pass a message like 'BUY X target Y SL Z'." };
    const when = String(args.posted_at ?? "");
    const tip = { symbol: found.symbol, market: found.market, name: found.name, posted_date: when.slice(0, 10), posted_time: when.length >= 16 ? when.slice(11, 16) : null, direction: p.direction, entry: p.entry, target: p.target, stoploss: p.stoploss, horizon: Math.max(1, Math.min(250, +args.horizon_days || 20)) };
    return { parsed: { stock: found.name, symbol: found.symbol, call: p.direction === "LONG" ? "buy" : "sell", entry: p.entry, target: p.target, stoploss: p.stoploss }, ...(await judgeTip(tip)) };
  }
  if (name === "tipster_record") {
    const rows = g.run(`MATCH (i:Influencer) WHERE toLower(i.name) CONTAINS toLower($n)
      OPTIONAL MATCH (i)-[:POSTED]->(t:Tip)-[:OUTCOME]->(v:Verdict)
      WITH i, count(t) AS tips, sum(CASE WHEN v.result IN ['HIT_TARGET','TARGET_PASSED_AT_ENTRY'] THEN 1 ELSE 0 END) AS targets_hit,
        sum(CASE WHEN v.result IN ['HIT_STOPLOSS','STOP_PASSED_AT_ENTRY'] THEN 1 ELSE 0 END) AS stoplosses_hit, sum(CASE WHEN v.result = 'EXPIRED' THEN 1 ELSE 0 END) AS expired
      OPTIONAL MATCH (i)-[p:SAID]->(s:Stock)<-[x:SOLD]-(i) WHERE x.at_min >= p.at_min AND x.at_min - p.at_min <= 10
      WITH i, tips, targets_hit, stoplosses_hit, expired, count(DISTINCT p) AS posts_then_own_sale_10min
      OPTIONAL MATCH (i)-[:RULED_BY]->(o:SebiOrder)
      RETURN i.name AS name, i.note AS note, tips, targets_hit, stoplosses_hit, expired, posts_then_own_sale_10min, collect(o.kind + ' ' + o.date) AS regulator_actions`, { n: String(args.name ?? "") });
    return rows.length ? { tipsters: rows, note: NOT_ADVICE } : { error: "No tipster by that name in the case graph." };
  }
  if (name === "copy_rings") return { rings: g.run(Q.copy_rings), note: NOT_ADVICE };
  if (name === "early_warning") return { flags: D.early, rule: D.earlyRule, limits: "Regulator-picked sample; rule written after seeing the data; no false-alarm set yet.", note: NOT_ADVICE };
  if (name === "get_ontology") return { ontology_yaml: g.run("CALL db.ontology.get()")[0].ontology, stored_with: "CALL db.ontology.set (Relate preview feature 'ontology', Ontology Graph Spec 1.1.0)" };
  if (name === "ask_graph") {
    const q = String(args.cypher ?? "");
    if (/\b(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|LOAD|CALL)\b/i.test(q)) return { error: "ask_graph is read-only: no CREATE, MERGE, DELETE, SET, REMOVE, DROP, LOAD or CALL." };
    const rows = g.run(q, args.params ?? null);
    return { rows: rows.slice(0, 200), truncated: rows.length > 200 };
  }
  return { error: `Unknown tool ${name}` };
}

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
  const reply = (result) => m.id !== undefined && send({ jsonrpc: "2.0", id: m.id, result });
  try {
    if (m.method === "initialize") return reply({ protocolVersion: m.params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "tip-trail", version: "1.0.0" } });
    if (m.method === "notifications/initialized" || m.method?.startsWith("notifications/")) return;
    if (m.method === "ping") return reply({});
    if (m.method === "tools/list") return reply({ tools: TOOLS });
    if (m.method === "tools/call") {
      const out = await call(m.params?.name, m.params?.arguments ?? {});
      return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 2) }], isError: !!out.error });
    }
    if (m.id !== undefined) send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } });
  } catch (e) { if (m.id !== undefined) send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: `Error: ${e.message}` }], isError: true } }); }
});
