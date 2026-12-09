// Your private watchlist: a durable Relate database stored in this browser's Origin Private File System (OPFS).
// Relate's opfs:// store only runs in a dedicated worker, so the page talks to it through messages.
// Nothing here is uploaded anywhere; clearing site data deletes it.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";

let db = null, ready = null, durable = true;
async function open() {
  await init();
  try { db = await RelateDb.open("opfs://tiptrail-watch"); }
  catch (e) { durable = false; db = new RelateDb(); console.warn("OPFS unavailable, watchlist will not persist:", e.message); }
  for (const q of [
    "CREATE INDEX mychannel_name IF NOT EXISTS FOR (n:MyChannel) ON (n.name)",
    "CREATE INDEX mytip_key IF NOT EXISTS FOR (n:MyTip) ON (n.key)",
    "CREATE INDEX mystock_symbol IF NOT EXISTS FOR (n:MyStock) ON (n.symbol)",
    // Relate vector index over each tip's fingerprint: finds reworded copies across your channels
    "CREATE VECTOR INDEX mytip_fp IF NOT EXISTS FOR (n:MyTip) ON (n.fp) OPTIONS {indexConfig: {`vector.dimensions`: 128, `vector.similarity_function`: 'cosine'}}",
    // Relate full-text index over the message text: search every channel you saved
    "CREATE FULLTEXT INDEX mytip_text IF NOT EXISTS FOR (n:MyTip) ON EACH [n.text]",
  ]) db.execute(q, null);
}
self.onmessage = async ({ data: m }) => {
  try {
    ready ??= open(); await ready;
    const t = performance.now();
    const env = JSON.parse(db.execute(m.q, m.params ? JSON.stringify(m.params) : null));
    if (env.error) throw new Error(env.error);
    self.postMessage({ id: m.id, rows: env.rows, ms: performance.now() - t, durable });
  } catch (e) { self.postMessage({ id: m.id, error: e.message, durable }); }
};
