// Requirement checks: speed on 10,000-row files and CSV separators.
// Run: node tests/run_checks.mjs   (writes tests/checks_report.txt)
// The same speed check also runs in the browser during tools/capture.mjs (see browser_speed.txt).
import { createRequire } from "module";
import fs from "fs";
import os from "os";
const require = createRequire(import.meta.url);
globalThis.jStat = require("../libs/jstat.min.js");
const S = require("../js/stats.js"), D = require("../js/data.js");
globalThis.BS = { stats: S, data: D };
const A = require("../js/analyses.js");
const lines = [], say = s => { console.log(s); lines.push(s); };
const time = (label, fn, limit = 1.0) => {
  fn();                                   // first call warms up the JavaScript engine
  const t0 = performance.now(); fn(); const s = (performance.now() - t0) / 1000;
  say(`  ${label.padEnd(58)} ${s.toFixed(3)} s  ${s < limit ? "PASS" : "FAIL"} (limit ${limit} s)`);
  return s < limit;
};
say(`BenchStat Web requirement checks — ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
say(`Node.js ${process.version} on ${os.type()} ${os.release()}, ${os.cpus()[0].model}`);
let ok = true;
const rand = D.mulberry32(7), gauss = () => D.gaussian(rand);
say("\n1. Two algorithms x 5,000 runs at one input size (10,000 rows)");
let rows = [];
for (let t = 1; t <= 5000; t++) { rows.push(["A", "10000", String(t), (40 * Math.exp(0.05 * gauss())).toFixed(4)]); rows.push(["B", "10000", String(t), (36 * Math.exp(0.05 * gauss())).toFixed(4)]); }
let ds = new D.Dataset(["algorithm", "input_size", "trial", "time_ms"], rows); ds.guessRoles();
const st = A.DEFAULTS;
ok &= time("Validation of 10,000 rows", () => { ds._bad = null; ds.validate(); });
ok &= time("Descriptives (tables)", () => A.descriptives(ds, {}, st));
ok &= time("Compare: Welch's t-test with speedup CI", () => A.compare(ds, { paired: false }, st));
ok &= time("Compare: paired t-test with speedup CI", () => A.compare(ds, { paired: true }, st));
say("\n2. Four algorithms x 5 input sizes x 500 runs (10,000 rows)");
rows = [];
const algs = [["Bubble", 2.03, 20], ["Insertion", 1.98, 10.9], ["Merge", 1.14, 2.09], ["Quick", 1.13, 1.72]];
for (const n of [500, 1000, 2000, 4000, 8000]) for (let t = 1; t <= 500; t++) for (const [name, k, c] of algs)
  rows.push([name, String(n), String(t), (c * Math.pow(n / 500, k) * Math.exp(0.06 * gauss())).toFixed(4)]);
ds = new D.Dataset(["algorithm", "input_size", "trial", "time_ms"], rows); ds.guessRoles();
ok &= time("Descriptives at n = 8,000", () => A.descriptives(ds, { size: 8000 }, st));
ok &= time("Compare: Welch's ANOVA + Games-Howell at n = 8,000", () => A.compare(ds, { size: 8000 }, st));
ok &= time("Growth: log-log regression on all 10,000 runs", () => A.growth(ds, {}, st));
say("\n3. CSV separators (sample_sorting.csv saved three ways)");
const text = fs.readFileSync(new URL("../samples/sample_sorting.csv", import.meta.url), "utf8");
for (const [name, d] of [["comma", ","], ["semicolon", ";"], ["tab", "\t"]]) {
  const x = D.Dataset.fromCSV(text.replace(/,/g, d));
  const pass = x.rows.length === 480 && x.columns.length === 4 && x.roles.measure === 3 && x.validate().length === 0;
  ok &= pass;
  say(`  ${(name + "-separated").padEnd(58)} ${x.rows.length} rows, roles ${JSON.stringify(x.roles)}  ${pass ? "PASS" : "FAIL"}`);
}
const dc = D.Dataset.fromCSV("algorithm;n;time_ms\nA;100;12,5\nA;100;13,1\nA;100;12,9\n");
const issues = dc.validate().filter(i => /Decimal comma/.test(i.msg)).length;
ok &= issues === 3;
say(`  ${"decimal commas (12,5) are flagged, not misread".padEnd(58)} ${issues} flagged  ${issues === 3 ? "PASS" : "FAIL"}`);
say(`\nOverall: ${ok ? "ALL PASS" : "SOME CHECKS FAILED"}`);
fs.writeFileSync(new URL("./checks_report.txt", import.meta.url), lines.join("\n") + "\n");
process.exit(ok ? 0 : 1);
