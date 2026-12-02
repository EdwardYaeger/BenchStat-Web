// Runs the shared test cases in Node.js: node tests/test_stats.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
globalThis.jStat = require("../libs/jstat.min.js");
const BS = { stats: require("../js/stats.js"), data: require("../js/data.js") };
const REF = require("./reference.js");
const { runAll } = require("./test_cases.js");

const t0 = Date.now();
const results = runAll(BS, REF);
let comparisons = 0;
for (const r of results) {
  comparisons += r.count;
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.id}  ${r.name}  [${r.source}; ${r.count} value${r.count > 1 ? "s" : ""}]${r.pass ? "" : "\n      " + r.detail}`);
}
const failed = results.filter(r => !r.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed (${comparisons} values compared) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`Reference: SciPy ${REF.meta.scipy}, statsmodels ${REF.meta.statsmodels}, NumPy ${REF.meta.numpy} (${REF.meta.generated})`);
process.exit(failed ? 1 : 0);
