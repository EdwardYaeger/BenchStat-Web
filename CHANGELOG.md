# Changelog

## 1.0.0 — 2026-12-02

First release of BenchStat Web.

- Plain HTML, CSS and JavaScript; jStat and Plotly.js stored in `libs/`, so it runs offline from
  `index.html` and on GitHub Pages.
- Five tabs (Data, Descriptives, Compare, Growth, Benchmark) and three toolbar buttons
  (Project, Export, Settings) replace the ten-tab ribbon.
- Statistics trimmed to 13 formulas. Compare routes automatically: two algorithms get Welch's or
  the paired t-test with the speedup interval; three or more get Welch's ANOVA with Games-Howell.
  Shapiro-Wilk, Levene, the classic ANOVA, Tukey HSD and the rank tests were removed; a note
  recommends at least 30 runs per algorithm instead.
- Studentized range distribution computed in `stats.js` (jStat's version agrees with SciPy to only
  about 4 significant digits), checked against SciPy and an exact identity.
- Benchmark runner in a Web Worker: warm-up runs, same input per trial, shuffled seeded order,
  inputs copied before timing, a 5 ms minimum timing window, and a Benchmark Environment table.
  Linear and binary search now look for the same target in each trial.
- Data fixes carried over: no column gets two roles; pairs are keyed by input size and trial;
  excluding a run drops its partner from paired tests; deleting rows keeps other exclusions;
  semicolon and tab CSV files are read and decimal commas are flagged.
- Custom report title applies to both the HTML and the Print / PDF report.
- Histograms choose their number of bars with the Rice rule (about 2 × n^(1/3)), so small samples
  get a few wide bars.
- Project documentation (PDF and Word) in `docs/`.
- Tests: 43 checks (608 values) against SciPy, statsmodels, hand calculations and exact
  identities, runnable in Node.js or in the browser; speed and CSV checks; screenshot tool.
