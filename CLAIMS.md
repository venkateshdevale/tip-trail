# CLAIMS

Every claim Tip Trail makes, and how anyone can check it. Not investment advice.

| # | Claim | How to check |
|---|---|---|
| 1 | 49 tips are quoted word for word from SEBI orders, each with document and page | Open `data/tips.csv`; open the PDF in `data/sources.csv` at the `page` column. 43 are in the order's text; 6 (`evidence = screenshot`) are WhatsApp screenshots printed in the order. |
| 2 | Of 17 priced tips with a target, 9 reached it in their window | `npm run check`; RESULTS.md "Every tip" table; Cypher `verdicts` |
| 3 | Of 11 priced tips with a stop-loss, 8 hit it | as above |
| 4 | 24 of 46 priced tips (52%) moved the tipped way by window end | `return_at_horizon_pct > 0` in RESULTS.md |
| 5 | 18 of 43 share tips beat holding the Nifty 50 over the same days | `run.mjs` baseline block (JS, uses the Cypher entry date and window end) |
| 6 | One message reached 10 paid groups / 1,721 members within 2 minutes | Cypher `copy_rings`; group lists and member counts are in the interim order p73-75 (Table 19) |
| 7 | On 5 tips the exchanges show the tipster placed no order himself | Interim order p85-87 (Table 21); `data/self_trades.csv` |
| 8 | Verdicts are computed by Cypher in Relate and agree 49/49 with a separate JS implementation | `npm run check` exits with an error on any disagreement |
| 9 | Members traded in 33 of 34 sampled recommendations; 65% of 186 Mentorship participants lost money (net ₹1.93 crore) in 6 months after the course | Quoted from the interim order p76 and p97, not computed by us |
| 10 | Final order directs a refund of ₹546.17 crore | Final order p168 |
| 11 | Shuffle test: with posts moved to a random minute of the same day, 2.16 of 43 on average (max 7 in 1,000 runs) are followed by a sale within 10 minutes, vs 31 real | `npm run shuffle` (seeded) → `dist/shuffle.json` |
| 12 | AI alone (Claude Haiku, no tools) gave 0 of 27 verdicts; 6 of its 16 price guesses were on the wrong side of the tip's target or stop-loss | `tests/ai_alone_*` files; method in TESTS.md |

## What we do NOT claim

1. That these tips are all the tips ever given. SEBI printed them as examples of advice.
2. That anyone lost or made a particular amount by following a given tip (we do not know their entries, sizes or exits).
3. Anything about people not named in SEBI orders.
