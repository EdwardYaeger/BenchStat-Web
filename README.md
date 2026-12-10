# BenchStat Web

BenchStat compares the run times of algorithms with sound statistics, in the browser. Load benchmark
timings (or measure them with the built-in benchmark runner), and BenchStat summarizes them, tests
whether the differences are statistically significant, reports how many times faster one algorithm
is, and estimates how run time grows with input size.

It is plain HTML, CSS and JavaScript with the libraries stored in the repository, so it works
**offline**: download the folder and open `index.html`. No installation and no server.

Project for *Introduction to Statistical Methods* (Midterm and Final Project), BSIT 3 - DSBA,
Southville International School and Colleges, A.Y. 2026–2027.

## Using it

- **Online:** https://edwardyaeger.github.io/BenchStat-Web/
- **Offline:** click **Code → Download ZIP**, unzip, and double-click `index.html`
  (Microsoft Edge, Google Chrome or Firefox).

## Documentation

The project paper (Parts I to VII of the course outline) is in `docs/BenchStat_Web_Documentation.pdf`
(Word version: `docs/BenchStat_Web_Documentation.docx`).

## The workbench

| Tab / button | What it does |
|---|---|
| **Data** | Editable grid with the sorting sample loaded. Open or save CSV (comma, semicolon or tab), paste from Excel or Google Sheets, set column roles (algorithm, input size, trial, run time), and fix the problems listed in the Data check panel. |
| **Descriptives** | N, mean, median, mode, range, variance, SD and the confidence interval of the mean; outliers by the 1.5 × IQR rule (exclude or include them); histogram and box plot. |
| **Compare** | One input size at a time. Two algorithms: Welch's or paired t-test (pairs matched by input size and trial) with the speedup and its confidence interval. Three or more: Welch's one-way ANOVA with the Games-Howell post-hoc test. A note appears when an algorithm has fewer than 30 runs. |
| **Growth** | Log-log regression of run time on input size, fitted to every timed run: growth exponent k with its confidence interval, R² and df; warns when there are fewer than 5 input sizes. |
| **Benchmark** | Times 14 built-in algorithms in a Web Worker: nine sorts (bubble, insertion, selection, Shell, merge, quick, heap, radix and the browser's built-in sort) and five searches (linear, jump, binary, exponential and interpolation). The original four sorts and two searches are on by default. Each run shows the estimated time left, and the results compare each algorithm's measured growth exponent with its textbook complexity. Also: warm-up runs discarded, the same input for every algorithm in a trial, the run order shuffled with a saved seed, and a table of the benchmark environment. |
| **Project ▾** | Open or save a `.bstat` project file (data, roles, excluded rows, settings, options, benchmark environment); load a sample. |
| **Export** | Print / PDF report, standalone HTML report, or PNG charts, with a custom report title. |
| **⚙** | Significance level α, confidence level, decimal places, and About. |

## The statistics (13 formulas)

Mean, median, mode, range, variance and standard deviation, quartiles with the IQR outlier fences,
confidence interval of the mean, Welch's t-test, paired t-test, speedup (ratio of geometric means)
with its confidence interval on log run times, Welch's one-way ANOVA, the Games-Howell post-hoc test,
and log-log regression for the growth exponent. Welch's tests are used by default because benchmark
run times rarely have equal variances; with at least 30 runs per algorithm they are also robust to
skewed timings. The formulas are in `js/stats.js` and Section 12 of the documentation.

## Checking the statistics

Every formula is compared with an independent reference: SciPy and statsmodels, hand
calculations, or an exact identity. The latest run: 43 of 43 checks passed (608 values compared),
in Node.js and in Microsoft Edge.

- In a browser: open `tests/run_tests.html`.
- With Node.js: `node tests/test_stats.mjs` (accuracy) and `node tests/run_checks.mjs`
  (speed on 10,000-row files and CSV separators).
- The expected values in `tests/reference.js` were computed once with SciPy and statsmodels and are
  stored with their versions, so the checks need nothing else.
- `tools/capture.bat` (Node.js 22 or newer, no packages) drives Microsoft Edge or Chrome to take the documentation screenshots, run a
  real benchmark, and time the analyses in the browser.

## Files

```
index.html            the app
css/style.css         theme (muted purple / lavender)
js/stats.js           the 13 formulas and the probability distributions (no page code)
js/data.js            Dataset: CSV, column roles, validation, pairing, exclusions, samples
js/analyses.js        result tables, notes and interpretations
js/charts.js          Plotly.js figures
js/worker.js          benchmark algorithms and timing (runs in a Web Worker)
js/runner.js          starts and stops the worker; benchmark environment
js/report.js          HTML / PDF reports and .bstat project files
js/ui.js              the screen: tabs, grid, options, cards, dialogs
libs/                 jStat 1.9.6 and Plotly.js 2.35.2 (MIT licences included)
get_libs.bat          downloads the two libraries again (Windows)
samples/              sample_sorting.csv, sample_searching.csv, sample_input.csv
tests/                test cases, reference values, checks and their reports
tools/                screenshot / benchmark capture and sample CSV writer
docs/                 screenshots, the sample report and the real benchmark run
```

## Team

Jan-Robert Bayan · Rafael John Sibal · Gellayne Agsoy · Kian Carlo Ricarze
