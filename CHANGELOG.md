# Changelog

## 1.1.0 — 2026-12-11

Added after the final defense.

- **Benchmark: 14 algorithms instead of 6.** New sorts: selection, Shell (Ciura's gaps), heap,
  radix (LSD, base 256) and the browser's built-in sort (TimSort in Chrome, Edge and Firefox).
  New searches: jump, exponential and interpolation. Every search still looks for the same target
  in a trial. The original four sorts and two searches stay on by default, so default runs match
  the documented 480-run benchmark. Select all, Defaults and Clear links sit under the algorithm
  buttons, and each button shows its textbook complexity.
- **Measured growth vs theory.** The Benchmark and Growth tabs add a table that puts each built-in
  algorithm's measured growth exponent k (with its CI) next to the k a perfect textbook curve
  would give over the same input sizes, takes the input order into account (sorted input makes
  bubble and insertion sort linear), and names the closest complexity class.
- **Run progress.** Before a run, the pane shows how many timed runs it will make. During a run,
  it shows the estimated time left, a dot appears on the Benchmark tab, and the logo's bars move
  like a meter (switched off when the system asks for reduced motion).
- **Settings check.** A note appears when α and the confidence level do not match
  (for example α = 0.05 with 99%), since a test and its interval can then disagree.
- **Design.** Tabular (equal-width) numbers everywhere, so columns of run times line up; sentence-case section labels; visible keyboard focus; a drawn gear
  icon; ten distinct chart colours, so nine sorts never share one.
- The 43 statistics checks are unchanged and still pass.

## 1.0.0 — 2026-12-02

First release of BenchStat Web.

- Plain HTML, CSS and JavaScript; jStat and Plotly.js stored in `libs/`, so it runs offline from
  `index.html` and on GitHub Pages.
- Five tabs (Data, Descriptives, Compare, Growth, Benchmark) and three toolbar buttons
  (Project, Export, Settings).
- 13 formulas. Compare routes automatically: two algorithms get Welch's or the paired t-test with
  the speedup interval; three or more get Welch's ANOVA with Games-Howell. A note recommends at
  least 30 runs per algorithm.
- Studentized range distribution computed in `stats.js` (jStat's version agrees with SciPy to only
  about 4 significant digits), checked against SciPy and an exact identity.
- Benchmark runner in a Web Worker: warm-up runs, same input per trial, shuffled seeded order,
  inputs copied before timing, a 5 ms minimum timing window, and a Benchmark Environment table.
  Linear and binary search look for the same target in each trial.
- Data handling: no column gets two roles; pairs are keyed by input size and trial;
  excluding a run drops its partner from paired tests; deleting rows keeps other exclusions;
  semicolon and tab CSV files are read and decimal commas are flagged.
- Custom report title applies to both the HTML and the Print / PDF report.
- Histograms choose their number of bars with the Rice rule (about 2 × n^(1/3)), so small samples
  get a few wide bars.
- Project documentation (PDF and Word) in `docs/`.
- Tests: 43 checks (608 values) against SciPy, statsmodels, hand calculations and exact
  identities, runnable in Node.js or in the browser; speed and CSV checks; screenshot tool.
