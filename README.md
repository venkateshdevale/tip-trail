# Tip Trail

> My friend followed a finfluencer's stock tip and lost money. I wanted to know what happened to everyone who followed those tips.
> <!-- ENTRANT: replace with your own words; add the friend's loss as ₹X (~$Y) only with their OK, never their name -->

**Tip Trail checks finfluencer stock tips against what the price actually did, and shows the copy rings behind them, in one Relate graph that runs in your browser.**

**Not investment advice.** Tip Trail shows past outcomes of tips that SEBI (India's market regulator) quoted in its own orders. It never recommends a stock. Only people SEBI has ruled against are named; everyone else is anonymous.

- Live page (Relate WASM, no install): `<!-- ENTRANT: GitHub Pages link -->`
- Headline numbers: [RESULTS.md](RESULTS.md) · What we could not check: [MISSES.md](MISSES.md) · Claims and how to check each: [CLAIMS.md](CLAIMS.md) · Limits we set ourselves: [WILL_NOT_DO.md](WILL_NOT_DO.md)

## What it found (from `npm run check`)

0. **Early warning (backtest):** replaying the regulators' own evidence day by day, the graph raises a red flag on the Indian tipster on **19 Sep 2022, 17 months before SEBI's warning and 39 months before its interim order**. **41 more tips and 230 member orders SEBI counted** came after that flag. For three US influencers, the flag comes 14–22 months before the SEC complaint. Limits (regulator-picked sample, rule written after seeing the data, no false-alarm set yet) are in RESULTS.md.

1. **49 Indian tips**, word for word from three SEBI orders (plus 14 US tips and 101 timed posts and trades from an SEC complaint), each with document + page. 46 could be priced against daily NSE prices.
2. **Of 17 tips with a target, 9 reached it (53%)** in their window. **Of 11 with a stop-loss, 8 hit it (73%)**: most "it won't fall below X" calls were broken within weeks.
3. **A coin flip:** the price moved the tipped way by the end of the window in 24 of 46 (52%). Against simply holding the Nifty 50 over the same days, the tip did better in 18 of 43 (42%).
4. **Copy rings:** the same message went to up to **10 paid WhatsApp groups (1,721 members) within 2 minutes**. Members paid ₹6.75 lakh (Mentorship) or ~₹30,000 a year (VOW) to be in them.
5. **Followed, but not backed:** SEBI found members trading on 12 of these tips; on 5, the exchanges show the tipster placed **no order himself** (on one, SAIL, he had written "added SAIL in equity").
6. **USA too:** from an SEC complaint against eight X/Discord stock influencers (named as in the complaint; alleged, not proven), **31 of 43 "buy / adding / holding" posts were followed by the poster's own sale of that stock within 10 minutes**, found by one Cypher pattern (`sold_while_promoting`). **Not chance:** move each post to a random minute of the same day and the same query finds about 2 of 43 (1,000 runs, never more than 7; `npm run shuffle`, see TESTS.md).
7. **An AI alone can't do this:** asked to judge 27 of these tips from memory, an AI model (no tools) gave 0 verdicts. 6 of its 16 price guesses were on the wrong side of the tip's own target or stop-loss. The graph judged all 27 from real prices (TESTS.md).
8. **₹10,000 into every Indian tip** (sold at its verdict): **−₹9,754**. The same money in the Nifty 50 for the same days: **+₹11,394**.
9. **After the warning:** 24 of 49 tips were posted after SEBI's warning of 1 Mar 2024. SEBI's final order (23 Oct 2026) directs a refund of ₹546.17 crore (about $62 million at ₹88 per $).

## Relate & connected context

Everything lives in **one Relate graph** and the graph does the deciding:

```
(:Influencer)-[:POSTED {date,time}]->(:Tip {quote, entry, target, stoploss, horizon})-[:ON]->(:Stock)-[:HAS_BAR]->(:Bar {date,o,h,l,c})
(:Tip)-[:OUTCOME]->(:Verdict {result, entry_px, resolved_on, days, max_gain_pct, max_loss_pct, return_at_horizon_pct})
(:Channel {members, fee_inr})-[:CARRIED {time, minutes_after}]->(:Tip)
(:Channel)-[:CO_POSTED {tips}]->(:Channel)
(:Channel)-[:MEMBERS_TRADED {buy, sell, segment}]->(:Tip)
(:Influencer)-[:OWN_ORDER {result:'none'}]->(:Tip)
(:Influencer)-[:RULED_BY]->(:SebiOrder {date, url})      (:Tip)-[:CITES {page}]->(:Source)
```

How Relate is used ([cypher/tiptrail.cypher](cypher/tiptrail.cypher), every query named):

1. **Verdicts are written by Cypher, not by an AI.** `entry_first_bar` → `entry_price` → `limit_trigger` → `verdicts` walk each tip's price bars inside its window (list comprehensions + `reduce`) and `CREATE` a `(:Verdict)`. HIT_TARGET / HIT_STOPLOSS / EXPIRED are edges computed from measured prices.
2. **Checked twice.** [src/verdict.mjs](src/verdict.mjs) applies the same rules in plain JavaScript; `npm run check` fails unless all 49 verdicts match (result, entry, dates, gains, losses). Today: 49/49.
3. **Copy rings are a graph pattern.** `carry_offsets` sets `minutes_after` on every `CARRIED` edge; `copy_rings` finds tips carried by 2+ channels within 15 minutes and sums the members reached; `co_posted` writes channel-to-channel edges.
4. **Timeline and accountability are paths.** `before_sebi` puts every tip against the SEBI actions on the same person; `followed_unbacked` joins members' trades and the tipster's own (missing) orders to the same tip.
5. **Same engine in Node and the browser.** `@relate/relate-wasm` 1.5.0 runs the full pipeline in Node (2,895 nodes, 3,103 relationships, 63 statements, about 1 s) and the search/path/ring views in the browser tab, with the same loader ([src/load.mjs](src/load.mjs)) and the same Cypher file.
6. **US manipulation is a pattern, not a model.** `(:Influencer)-[:SAID]->(:Stock)<-[:SOLD]-(:Influencer)` with a 10-minute gap test; `echo_rings` finds influencers posting the same stock within 5 minutes.
7. **Every node keeps its source** (document + page, or message id), so any answer can be traced back to the order.


### What only an embedded graph in your browser can do (Relate-specific)

1. **Private watchlist that lives in a Relate database inside your browser.** Saved tips and channels go into `RelateDb.open("opfs://tiptrail-watch")` (Origin Private File System, in a dedicated worker: `web/watch-worker.mjs`). It survives reloads, is never uploaded, and re-judges open tips with fresh prices on every visit.
2. **Copy rings across *your* channels.** One graph pattern over your private database finds the same call on the same stock in two channels you follow within an hour (`(a:MyChannel)-[:POSTED]->(:MyTip)-[:ON]->(s)<-[:ON]-(:MyTip)<-[:POSTED]-(b:MyChannel)`). Your chats never leave the device.
3. **"Before you act": history as a graph walk.** For any tip, even one posted today, the page links the stock's ~1,500 daily bars into a path (`(:Bar)-[:NEXT]->(:Bar)`) and walks every N-day stretch (`[:NEXT*1..N]`) to show how often a move like the tip's target came before its stop-loss. About 1 s, in the tab. History, not a prediction.
4. **Ask your AI assistant; the graph decides.** `npm run mcp` starts an MCP server (`src/mcp.mjs`) with `check_tip`, `tipster_record`, `copy_rings`, `early_warning` and read-only `ask_graph`. The assistant only asks; every verdict comes from Cypher in an embedded Relate graph. Claude Desktop config:

```json
{ "mcpServers": { "tip-trail": { "command": "node", "args": ["C:/path/to/tip-trail/src/mcp.mjs"] } } }
```

5. **Vector + full-text in your browser.** Your private watchlist has a Relate vector index over each message's fingerprint (reworded copies across channels, e.g. 96.9% alike, 20 min apart) and a full-text index (search 'sure shot' across everything you saved).
6. **Ontology inside the database.** `db.ontology.set` stores Tip Trail's ontology (Ontology Graph Spec 1.1.0); the MCP tool `get_ontology` hands it to AI assistants before they write Cypher. Copy: `ontology/tip-trail.ontology.yaml`.
7. **One file, into Neo4j.** `npm run rl` writes the case graph to `dist/tiptrail.rl` (Relate CLI 1.6.0); `npm run neo4j` serves it over Bolt (`bolt://localhost:7687`, open https://browser.neo4j.io) and the Neo4j Query API v2 (`http://localhost:7474`); `relate push --to aura.env --database dist/tiptrail.rl` copies it to Aura.
8. **One engine everywhere.** The same `cypher/tiptrail.cypher` runs in Node (pipeline, MCP) and in the browser (page, Command Center, watchlist) on `@relate/relate-wasm`.

## Functionality

1. `npm run check`: tips → prices → graph → Cypher verdicts → JS cross-check → copy rings, timeline → writes RESULTS.md, MISSES.md and `web/data.json`.
2. `npm run view`: opens the page locally (http://localhost:8791/web/). Search a stock, group, tip id or words ("won't fall") → the tip's quote, its verdict, the numbers behind it, the path `Influencer → Tip → Stock → Verdict`, the groups that carried it, and a link to the exact PDF page.
3. `npm run telegram -- result.json`: imports **one** chat history exported with Telegram Desktop's own "Export chat history" (JSON). Channels become "Channel A, B…"; a message becomes a tip only if its own text names a listed stock, a buy/sell word, and every number kept ("no quote, no tip"). Same call from another channel within 15 minutes → a copy-ring edge.
4. In the page: **the replay** (₹/$10,000 into every tip, animated against the index), **the US minute-by-minute replay** (posts vs the poster's own sales, with graph-found arcs), **a live graph explorer** (click a node, one Cypher query expands it), **ask the graph** (preset questions or your own Cypher, run in the tab) and **the Relate console** (every query the page ran, with timings).
5. **Command Center** (`web/command.html`, the old Terminal is merged into it): one full-screen globe where you track a tip like a flight (3D or 2D). Paid groups orbit the tipster, trails run to the exchange, detection boxes and a HUD frame the target, with normal/night/thermal/CRT views. One command bar drives everything (`RBL`, `INFLUENCER D`, `RINGS`, `RISK`, `THERMAL`, `HELP`). Left panel: case files, tipsters (with red-flag dates), a stocks heatmap, copy rings, alerts. Right panel: the tip, **NOW** (today's price, and the range of what happened in every past 20-day stretch of that stock, drawn forward from today's price: history, not a forecast), six rule-based agents with timed Cypher, a red-team debate and a **human decision** step. Bottom dock: the wire (2020→2026 replay, or one US influencer's minute log of posts vs own sales), the risk monitor, and the Relate engine panel with every Cypher query the page ran. Share links reopen the exact view.
5c. **World ripple** (Command Center, `RIPPLE`): when one market has a big day (e.g. S&P 500 down 2%+), what did 9 other world indexes do in their next two sessions? Free daily closes for 10 indexes go into a second Relate graph in the tab (~17,000 `(:Day)` nodes linked by `[:NEXT]`); every big day becomes a `(:Shock)` node with `[:HIT {move}]` edges to each market (`ripple_build` in `cypher/tiptrail.cypher`). Example: after the 70 S&P 500 drops of 2%+ since 2020, the Nikkei also fell in its next two sessions 53 of 69 times. Click a day (e.g. 4 Apr 2025, US tariff announcement) to see every market's move on the map. History, not a forecast.
6. **Check your own tip or a whole channel** in the page: paste a message (or a Telegram Desktop export); the browser builds a small Relate graph and runs the same verdict Cypher. The channel view shows the same red-flag rule, a downloadable evidence CSV, and links to report to SEBI (SCORES) or the SEC. Prices come from the local server (`npm run view`) or, on a hosted copy, a free Cloudflare Worker relay (`relay/`, see `relay/DEPLOY.md`).
7. Your own tips (e.g. typed from screenshots): copy [data/my_tips.template.csv](data/my_tips.template.csv) to `data/my_tips.csv`; `npm run check` picks it up.

## Usefulness

A retail investor, a journalist or a regulator can ask one question ("what happened to the people who followed this?") and get a checkable answer with the source page, instead of the screenshots of winners that tip-sellers post. The verdict rules are fixed before the run, and the misses are published.

## Docs & reproducibility

```
git clone <repo> && cd tip-trail
npm ci
npm run check      # about 10 s the first time (fetches prices), about 2 s after
npm run view       # http://localhost:8791/web/
```

- Node 20+. One dependency: `@relate/relate-wasm` 1.5.0. No API keys, no paid services.
- Prices: free daily NSE data from Yahoo Finance's chart endpoint, fetched at run time and cached in `.cache/` (git-ignored); not stored in the repo or shipped to the page. Split/bonus factors come from the feed, plus one hand-checked fix in [data/adjustments.csv](data/adjustments.csv). Re-fetch with `npm run check -- --refresh`.
- Data files ([data/](data/)): `tips.csv` (quote, document, page for every row), `channels.csv`, `postings.csv`, `followers.csv`, `self_trades.csv`, `facts.csv`, `excluded.csv` (calls we did not turn into tips, with reasons).
- Verdict rules (also at the end of RESULTS.md): entry at the next open, or that day's close if posted during market hours; "entry at X" waits until X trades; 20 trading days unless the tip names its own window; first target and widest stop-loss (the most lenient reading); same-day double touch reported separately.

## Creativity

Tip sellers show winning screenshots. Tip Trail turns the regulator's own evidence into a graph that scores every quoted tip against the market, the way a court would: quote, page, price, verdict, and who carried it.

## Built with

- Relate (`@relate/relate-wasm` 1.5.0, Apache-2.0): embedded graph database + Cypher, in Node and in the browser.
- Node.js 20+. Yahoo Finance chart endpoint (free daily prices). SEBI orders (public PDFs).
- AI tools used: see the Devpost submission's "AI tools" field.

Licence: Apache-2.0 ([LICENSE](LICENSE)).
