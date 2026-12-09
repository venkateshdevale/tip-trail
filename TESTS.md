# Stress tests (9 Dec 2026)

Two questions a sceptical judge should ask, answered with numbers. US people are named as in the SEC complaint: allegations, not proven.

## A. Shuffle test: is "posted, then sold within 10 minutes" just chance?

**Command:** `npm run shuffle` (writes `dist/shuffle.json`; a copy is in `tests/shuffle.json`).

**Method**
- Keep every sale exactly where the SEC complaint puts it.
- Move each of the 43 posts to a random minute of the same trading day (09:30–16:00 New York), keeping the same person and the same stock.
- Run the same Cypher query (`us_summary` in `cypher/tiptrail.cypher`) in Relate.
- Repeat 1,000 times. The random numbers are seeded, so every run gives the same result.

**Result**

| | Posts followed by the poster's own sale within 10 min |
|---|---|
| Real timing | **31 of 43** |
| Shuffled, average of 1,000 runs | 2.16 of 43 |
| Shuffled, median / 95th percentile / maximum | 2 / 5 / 7 |
| Shuffled runs that reached 31 | 0 (p < 0.001) |

Relate ran 1,000 updates and 1,000 queries in about 8.5 seconds (WASM, Node).

**What it proves:** the sales cluster right after the posts. Heavy selling on the same day doesn't explain it.

**What it doesn't prove:** how common the pattern is. The SEC picked these posts as evidence.

## B. AI alone: can a chatbot just tell you whether a tip worked?

**Set:** the 27 tips that have both a price-based verdict and levels to test: 23 from SEBI orders and 4 from the SEC complaint. The questions are in `tests/ai_alone_questions.txt` and the graph's verdicts in `tests/ai_alone_key.json`. Of those verdicts, 12 hit the target first, 8 hit the stop-loss first and 7 hit neither.

**Model:** Claude Haiku. It had no tools, no web and no files, and was asked to answer from memory with TARGET_FIRST / STOPLOSS_FIRST / NEITHER / DONT_KNOW, plus its guess of the price on the post date and a confidence score.

**Result**

| | AI alone | Tip Trail graph |
|---|---|---|
| Verdicts given | **0 of 27** (all "don't know") | **27 of 27**, each with entry date, exit date and source page |
| Price guesses | 16 (confidence 15–25 of 100) | Real daily prices |
| Guess error | median 3.0%, max 18.5% | — |
| Guesses on the wrong side of the tip's own target or stop-loss | **6 of 16** | 0 |

The guesses are in `tests/ai_alone_prices.json`. One example is AS01: target 421.05, stop-loss 410. The AI guessed 400, which is already past the stop-loss; the real first price was 419.55. A 3% guess is no use when the target and the stop-loss are 2.6% apart.

**Fair reading:** the model was honest. It refused instead of inventing verdicts, and that is the right behaviour. But it can't do the job: judging a tip needs every day's price, in order, against two levels. That is a walk along a path, which is what the graph does.

**Limit:** we tested one model, once. Other models, or a model with web search, may do better.
