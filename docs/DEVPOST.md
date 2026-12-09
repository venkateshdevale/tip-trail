# Devpost text (short version, for the entrant to edit and paste)

## Form fields
- **Video:** https://youtu.be/H4GRfWyRaAg
- **Repo ("Try it out"):** https://github.com/venkateshdevale/tip-trail
- **Live site:** https://venkateshdevale.github.io/tip-trail/web/ (after GitHub Pages is on)
- **Which Relate mode:** Single file
- **Path to the persistent store:** `dist/tiptrail.rl`
- **Why this mode:** The case graph is evidence, so it ships as one file anyone can open with `relate serve` or query from the CLI. The same Cypher also runs in-process in the browser (WASM), and a user's own tips stay private in a Relate database inside their browser (OPFS).
- **"Relate is running in my code":** tick it.

## Name
Tip Trail

## Tagline
Paste a stock tip. See if it worked, who copied it, and who sold. One Relate graph, running in your browser.

## The 10-second pitch (USP)
- **Influencers say “buy”. Then they sell.** The SEC alleges eight of them made about $100 million this way.
- **Tip Trail turns every tip into a trail in a graph**: the post, the groups it spread to, and every day of the stock's price.
- **Relate walks the trail inside your browser tab.** No server, no AI guessing. Cypher writes the verdict.
- **31 of 43** “I'm buying” posts were followed by the poster's own sale within 10 minutes (SEC complaint, alleged, not proven). One graph pattern found them all. **Not luck:** shuffle the post times 1,000 times and the same query finds about 2.
- **An AI alone gave 0 verdicts out of 27.** From memory it can only guess prices, and 6 of its 16 guesses were on the wrong side of the tip's own stop-loss or target. Relate walks every price day.
- **17 months early:** in India, the graph flagged a tipster 17 months before SEBI's warning.

## Inspiration
Ten seventeen a.m. An influencer posts: “I have some added. I think it breaks 12 today.” Two minutes later, according to an SEC complaint, he's selling.
Finance has a lie detector for almost everything except the tip in your group chat. So we built one.
<!-- ENTRANT: optionally add your own one-line story here, in your words. -->

## What it does
Paste any tip (today's or an old one) and get three answers:
1. **Did it work?** Target hit, stop-loss hit, or expired, by fixed rules on real prices.
2. **Who copied it?** Copy rings: the same tip in many paid groups within minutes (India), or two influencers posting the same stock within 5 minutes (USA).
3. **Who sold?** Posts followed by the poster's own sale within 10 minutes (SEC case).

Plus: **what usually happens next** for today's tips (every past 20-day stretch of that stock, walked by Relate; history, not a forecast), a **World ripple** map (one big day on Wall Street, nine other markets' next move), and a **Command Center** that tracks a tip like a flight on a globe.

It ships with real cases: 14 tips from an SEC complaint (USA) and 49 tips quoted word for word in SEBI orders (India), each linked to its page, plus 12 recent demo tips you can try with one click.

## How Relate makes it possible (not just possible: better)
| Relate feature | What it does in Tip Trail |
|---|---|
| **WASM in the browser** | The whole case graph, the verdicts and the checks run in your tab. 0 servers. |
| **Graph walks** (`[:NEXT*1..20]`) | Walk every day of a stock's price to write the verdict, and every past 20-day stretch for “what happens next”. |
| **Patterns in one query** | Copy rings, “posted then sold”, echo rings, and the early warning are each one Cypher pattern. |
| **OPFS durable store** | Your tips are saved in a private Relate database inside your browser. Nothing is uploaded. |
| **Vector index** | Catches reworded copies of the same tip across channels. |
| **Full-text index** | Search every message you saved. |
| **Ontology** (`db.ontology.set`) | The graph explains itself to an AI assistant through our MCP server. The AI asks; the graph decides. |
| **CLI + `.rl` file** | The whole case graph is one file that opens in Neo4j Browser via `relate serve`. |

Same `cypher/tiptrail.cypher` file in Node, in the browser and in the MCP server. A separate plain-JS checker agrees on all 63 verdicts.

## Challenges
Split-adjusted prices, delisted stocks (listed openly in MISSES.md), and regulator documents that contradict themselves on three dates.

## Accomplishments
Every number links to its source page. The red flag lands months before the regulator. It works on a phone, in a browser tab, with no server.

## What we learned
“It won't fall below…” promises broke 8 times out of 11. And a graph is the natural shape of a rumour.

## What's next
A share-to-check bot for WhatsApp and Telegram, a free hosted price relay, and tests on clean channels to measure false alarms.

## Built with
relate, cypher, webassembly, opfs, javascript, node.js, d3, mcp, yahoo-finance (free daily prices), sec-complaint, sebi-orders

## Third-party tools and data
Relate (Apache-2.0), d3 and topojson (BSD/ISC), world-atlas (ISC), Yahoo Finance chart and search endpoints (free, fetched at run time, not redistributed), an SEC complaint and SEBI orders (public PDFs).

## AI tools used
ElevenLabs (voice for the demo video). In the AI-alone test, an AI model (Claude Haiku, no tools) was the baseline being tested. No AI writes any verdict: every verdict is computed by Cypher on real prices.

Not investment advice.
