// npm run neo4j: serve dist/tiptrail.rl (from `npm run rl`) to Neo4j's own tools, read-only, on this machine only.
//   Bolt  bolt://localhost:7687  -> open https://browser.neo4j.io and connect (Neo4j Browser / Console are allowed origins)
//   HTTP  http://localhost:7474   -> Neo4j Query API v2 (POST /db/neo4j/query/v2)
// To copy the graph into Neo4j Aura instead:  relate push --to aura.env --database dist/tiptrail.rl
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
const relate = process.env.RELATE_BIN || [path.join(process.env.LOCALAPPDATA ?? "", "Programs", "relate", "relate.exe"), "relate"].find(p => p === "relate" || fs.existsSync(p));
if (!fs.existsSync("dist/tiptrail.rl")) { console.error("Run `npm run rl` first."); process.exit(1); }
console.log("Serving dist/tiptrail.rl read-only. Neo4j Browser: https://browser.neo4j.io -> connect to bolt://localhost:7687 (no auth). Ctrl+C to stop.");
spawn(relate, ["serve", "--database", "dist/tiptrail.rl", "--bolt", "7687", "--http", "7474", "--read-only", "--auth", "none", "--preview", "ontology"], { stdio: "inherit" }).on("exit", (c) => process.exit(c ?? 0));
