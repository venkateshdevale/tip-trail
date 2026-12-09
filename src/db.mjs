// Thin wrapper over Relate's official WASM build (@relate/relate-wasm).
// The same engine and the same Cypher run in Node (npm run check) and in the browser (web/).
import { initSync, RelateDb } from "@relate/relate-wasm";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let ready = false;
export class Graph {
  // preview: Relate preview features, e.g. "ontology" (db.ontology.* procedures)
  constructor(preview = null) {
    if (!ready) { initSync({ module: fs.readFileSync(require.resolve("@relate/relate-wasm/relate_bg.wasm")) }); ready = true; }
    this.db = preview ? new RelateDb(false, preview) : new RelateDb(); this.statements = 0;
  }
  run(query, params = null) {
    const env = JSON.parse(this.db.execute(query, params ? JSON.stringify(params) : null));
    if (env.error) throw new Error(`Relate: ${env.error}\n--- query ---\n${query}`);
    this.statements++;
    return env.rows;
  }
}
