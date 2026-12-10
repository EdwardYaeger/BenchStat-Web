// Checks that every built-in benchmark algorithm gives the right answer.
// Run from the repository folder:  node tests/test_algorithms.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { workerMain } = require("../js/worker.js");
const ALGS = workerMain();
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const make = (n) => Array.from({ length: n }, () => Math.floor(rand() * 1e9));
const asc = (x, y) => x - y;
let checks = 0, failed = 0;
for (const [name, alg] of Object.entries(ALGS)) {
  let ok = true;
  for (const n of [0, 1, 2, 3, 10, 257, 1000, 5003]) {
    const base = make(n);
    if (alg.sorts) {
      for (const input of [base.slice(), base.slice().sort(asc), base.slice().sort((x, y) => y - x)]) {
        const want = input.slice().sort(asc), got = alg.run(input);
        checks++; if (got.length !== want.length || got.some((v, i) => v !== want[i])) ok = false;
      }
    } else {
      const sorted = base.sort(asc);
      for (let k = 0; k < 20 && n; k++) { const t = sorted[Math.floor(rand() * n)]; checks++; if (sorted[alg.run(sorted, t)] !== t) ok = false; }
      checks++; if (alg.run(sorted, -5) !== -1) ok = false;
    }
  }
  if (!ok) failed++;
  console.log((ok ? "PASS  " : "FAIL  ") + name);
}
console.log(`\n${Object.keys(ALGS).length} algorithms, ${checks} checks: ${failed ? failed + " FAILED" : "all passed"}`);
process.exit(failed ? 1 : 0);
