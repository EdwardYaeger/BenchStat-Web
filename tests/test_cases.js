/*
 * BenchStat Web — shared test cases. Run in Node.js (node tests/test_stats.mjs) or in a browser
 * (open tests/run_tests.html). Each check compares js/stats.js or js/data.js with an independent
 * reference: SciPy or statsmodels (tests/reference.js), a hand calculation, or an exact identity.
 */
(function (root) {
  "use strict";

  function runAll(BS, REF) {
    var S = BS.stats, D = BS.data, results = [];
    function close(got, want, rel, abs) {
      if (!isFinite(got) || !isFinite(want)) return got === want;
      return Math.abs(got - want) <= Math.max((rel || 1e-6) * Math.abs(want), abs || 0);
    }
    // one check = one named group of comparisons; it passes only if every comparison passes
    function check(id, name, source, pairs) {
      var fails = [];
      pairs.forEach(function (p) { if (!close(p[1], p[2], p[3], p[4])) fails.push(p[0] + ": got " + p[1] + ", expected " + p[2]); });
      results.push({ id: id, name: name, source: source, count: pairs.length, pass: fails.length === 0, detail: fails.slice(0, 3).join("; ") });
    }
    function truth(id, name, source, ok, detail) {
      results.push({ id: id, name: name, source: source, count: 1, pass: !!ok, detail: ok ? "" : detail || "" });
    }
    var n = 0;
    function id() { n++; return "C" + (n < 10 ? "0" : "") + n; }

    // ---- the project outline's sample test cases (hand calculations)
    check(id(), "Mean of 2, 4, 6", "Hand: (2 + 4 + 6) / 3 = 4", [["mean", S.mean([2, 4, 6]), 4]]);
    check(id(), "Median of 3, 5, 7", "Hand: middle value = 5", [["median", S.median([3, 5, 7]), 5]]);
    check(id(), "Range of 10, 15, 20", "Hand: 20 - 10 = 10", [["range", S.range([10, 15, 20]), 10]]);
    (function () {
      var ds = new D.Dataset(["algorithm", "time_ms"], [["A", "1.2"], ["A", ""], ["A", "abc"], ["A", "-3"], ["A", "2.0"]]);
      ds.guessRoles();
      var issues = ds.validate().filter(function (i) { return i.row !== null; });
      truth(id(), "Invalid and empty data are flagged", "Hand: rows 2, 3 and 4 are invalid",
            issues.length === 3 && issues[0].row === 1 && issues[1].row === 2 && issues[2].row === 3,
            JSON.stringify(issues));
    })();
    check(id(), "Median of an even count (2, 4, 6, 8)", "Hand: (4 + 6) / 2 = 5", [["median", S.median([2, 4, 6, 8]), 5]]);
    (function () {
      var m1 = S.mode([2, 4, 4, 6], 2), m2 = S.mode([1, 2, 3], 2), m3 = S.mode([1.0004, 1.0001, 2], 3);
      truth(id(), "Mode, no mode, and rounding before counting", "Hand: 4; no mode; 1.000 (rounded to 3 dp)",
            m1.modes.length === 1 && m1.modes[0] === 4 && m2.modes.length === 0 && m3.modes[0] === 1 && m3.count === 2,
            JSON.stringify([m1, m2, m3]));
    })();

    // ---- descriptive statistics against NumPy / SciPy
    ["version_a", "version_b", "merge4000"].forEach(function (key) {
      var x;
      if (key === "merge4000") x = D.sample("sorting").values(4000)["Merge sort"];
      else x = D.sample("versions").values(10000)[key];
      var r = REF.describe[key], c95 = S.ciMean(x, 0.95), c99 = S.ciMean(x, 0.99), q = S.quartiles(x);
      check(id(), "Descriptives of " + key, "NumPy / SciPy", [
        ["n", x.length, r.n], ["mean", S.mean(x), r.mean], ["median", S.median(x), r.median],
        ["range", S.range(x), r.range, 1e-9], ["variance", S.variance(x), r.var], ["SD", S.sd(x), r.sd],
        ["Q1", q.q1, r.q1], ["Q3", q.q3, r.q3],
        ["95% CI low", c95.low, r.ci95[0]], ["95% CI high", c95.high, r.ci95[1]],
        ["99% CI low", c99.low, r.ci99[0]], ["99% CI high", c99.high, r.ci99[1]]]);
    });

    // ---- t-tests and speedup against SciPy
    var vs = D.sample("versions"), pv = vs.paired("version_a", "version_b", 10000);
    var so = D.sample("sorting"), pm = so.paired("Merge sort", "Quick sort", 4000);
    function tPairs(got, want) {
      return [["t", got.t, want.t], ["df", got.df, want.df], ["p", got.p, want.p, 1e-6, 1e-15],
              ["CI low", got.low, want.low], ["CI high", got.high, want.high]];
    }
    check(id(), "Welch t-test, sample_input.csv (95%)", "SciPy ttest_ind(equal_var=False)", tPairs(S.welchT(pv.a, pv.b, 0.95), REF.welch.versions));
    check(id(), "Welch t-test, sample_input.csv (99%)", "SciPy ttest_ind(equal_var=False)", tPairs(S.welchT(pv.a, pv.b, 0.99), REF.welch.versions99));
    check(id(), "Welch t-test, merge vs quick sort at n = 4,000", "SciPy ttest_ind(equal_var=False)", tPairs(S.welchT(pm.a, pm.b, 0.95), REF.welch.mergeQuick4000));
    check(id(), "Paired t-test, sample_input.csv (95%)", "SciPy ttest_rel", tPairs(S.pairedT(pv.a, pv.b, 0.95), REF.paired.versions));
    check(id(), "Paired t-test, sample_input.csv (90%)", "SciPy ttest_rel", tPairs(S.pairedT(pv.a, pv.b, 0.90), REF.paired.versions90));
    check(id(), "Paired t-test, merge vs quick sort at n = 4,000", "SciPy ttest_rel", tPairs(S.pairedT(pm.a, pm.b, 0.95), REF.paired.mergeQuick4000));
    function spPairs(got, want) { return [["ratio", got.ratio, want.ratio], ["low", got.low, want.low], ["high", got.high, want.high]]; }
    check(id(), "Speedup with CI, paired, sample_input.csv", "SciPy ttest_rel on log times", spPairs(S.speedup(pv.a, pv.b, true, 0.95), REF.speedup.versionsPaired));
    check(id(), "Speedup with CI, independent, sample_input.csv", "SciPy ttest_ind on log times", spPairs(S.speedup(pv.a, pv.b, false, 0.95), REF.speedup.versionsWelch));
    check(id(), "Speedup with CI, paired, merge vs quick sort", "SciPy ttest_rel on log times", spPairs(S.speedup(pm.a, pm.b, true, 0.95), REF.speedup.mergeQuickPaired));

    // ---- Welch's ANOVA against statsmodels, plus the two-group identity
    var small = [[2, 4, 6, 5, 3], [3, 5, 7, 6, 4], [8, 9, 10, 9, 11]];
    var unequal = [[10.1, 10.4, 9.8, 10.0, 10.3, 9.9, 10.2, 10.1], [12.0, 15.5, 9.1, 14.2, 11.8, 16.3, 10.4],
                   [11.0, 11.2, 10.9, 11.1, 11.3, 10.8, 11.0, 11.2, 11.1]];
    var sv = so.values(4000), names4 = so.groups(4000), g4 = names4.map(function (k) { return sv[k]; });
    [["small", small, "three small groups"], ["unequal", unequal, "three groups with unequal variances"],
     ["sorting4000", g4, "four sorting algorithms at n = 4,000"]].forEach(function (c) {
      var r = REF.welchAnova[c[0]], got = S.welchAnova(c[1]);
      if (r && r.F !== undefined) {
        check(id(), "Welch's ANOVA, " + c[2], "statsmodels anova_oneway(use_var='unequal')",
              [["F", got.F, r.F], ["df1", got.df1, r.df1], ["df2", got.df2, r.df2], ["p", got.p, r.p, 1e-6, 1e-15]]);
      } else truth(id(), "Welch's ANOVA, " + c[2], "statsmodels (not available when the reference was made)", false, "regenerate tests/reference.js with statsmodels installed");
    });
    (function () {
      var w = S.welchT(pv.a, pv.b, 0.95), f = S.welchAnova([pv.a, pv.b]);
      check(id(), "Welch's ANOVA with two groups equals Welch's t squared", "Exact identity: F = t^2, df2 = Welch df",
            [["F", f.F, w.t * w.t, 1e-10], ["df2", f.df2, w.df, 1e-10], ["p", f.p, w.p, 1e-6]]);
    })();

    // ---- Games-Howell against SciPy
    [["small", ["a", "b", "c"], small], ["unequal", ["a", "b", "c"], unequal], ["sorting4000", names4, g4]].forEach(function (c) {
      var got = S.gamesHowell(c[1], c[2], 0.95), want = REF.gamesHowell[c[0]], pairs = [];
      got.forEach(function (g, i) {
        var w = want[i];
        pairs.push([g.a + "-" + g.b + " diff", g.diff, w.diff], [g.a + "-" + g.b + " p", g.p, w.p, 1e-6, 1e-12],
                   [g.a + "-" + g.b + " CI low", g.low, w.low], [g.a + "-" + g.b + " CI high", g.high, w.high]);
      });
      check(id(), "Games-Howell, " + c[0], "SciPy tukey_hsd(equal_var=False)", pairs);
    });

    // ---- log-log regression against SciPy linregress
    Object.keys(REF.loglog).forEach(function (alg) {
      var ds = alg === "Linear search" ? D.sample("searching") : so;
      var recs = ds.records(null).filter(function (r) { return r.group === alg; });
      var got = S.logLog(recs.map(function (r) { return r.size; }), recs.map(function (r) { return r.time; }), 0.95), w = REF.loglog[alg];
      check(id(), "Log-log regression, " + alg, "SciPy linregress on ln n, ln T",
            [["k", got.k, w.k], ["ln a", got.lnA, w.lnA], ["R2", got.r2, w.r2], ["CI low", got.low, w.low],
             ["CI high", got.high, w.high], ["df", got.df, w.df]]);
    });

    // ---- probability distributions
    check(id(), "Student's t two-sided p-values (fractional df)", "SciPy t.sf",
          REF.dist.t.map(function (c) { return ["t=" + c.x + ", df=" + c.df, S.tTwoSided(c.x, c.df), c.p2, 1e-6, 1e-300]; }));
    check(id(), "F upper-tail probabilities (fractional df)", "SciPy f.sf",
          REF.dist.f.map(function (c) { return ["F=" + c.x + ", " + c.d1 + ", " + c.d2, S.fSf(c.x, c.d1, c.d2), c.sf, 1e-6, 1e-300]; }));
    check(id(), "Studentized range P(Q > q), fractional df", "SciPy studentized_range.sf (within 6 significant digits or 1e-12)",
          REF.sr.sf.map(function (c) { return ["q=" + c.q + ", k=" + c.k + ", df=" + c.df, S.srSf(c.q, c.k, c.df), c.sf, 1e-6, 1e-12]; }));
    check(id(), "Studentized range critical values, fractional df", "SciPy studentized_range.ppf",
          REF.sr.ppf.map(function (c) { return ["p=" + c.p + ", k=" + c.k + ", df=" + c.df, S.srInv(c.p, c.k, c.df), c.q, 1e-8]; }));
    (function () {
      var pairs = [];
      [[8, 118], [8, 1000.5], [12, 57.3], [5.6, 16.92], [3.3, 7.78], [1.2, 2.3]].forEach(function (c) {
        pairs.push(["q=" + c[0] + ", df=" + c[1], S.srSf(c[0], 2, c[1]), S.tTwoSided(c[0] / Math.SQRT2, c[1]), 1e-7]);
      });
      check(id(), "Studentized range with 2 means equals the t-distribution", "Exact identity: P(Q > q) = 2 P(T > q / √2)", pairs);
    })();

    // ---- data handling
    (function () {
      var body = [["A", "100", "1", "1.5"], ["A", "100", "2", "2.5"], ["B", "100", "1", "3.5"]];
      var ok = [",", ";", "\t"].every(function (d) {
        var text = ["algorithm", "input_size", "trial", "time_ms"].join(d) + "\n" + body.map(function (r) { return r.join(d); }).join("\n");
        var ds = D.Dataset.fromCSV(text);
        return ds.columns.length === 4 && ds.rows.length === 3 && ds.roles.measure === 3 && ds.rows[2][3] === "3.5";
      });
      truth(id(), "CSV files with comma, semicolon and tab separators", "Hand: same 4 columns and roles each time", ok);
    })();
    (function () {
      var ds = D.Dataset.fromCSV("algorithm;n;runtime\nA;10;1,5\n");
      var issues = ds.validate();
      truth(id(), "Decimal comma is flagged, not misread", "Hand: “1,5” flagged", issues.some(function (i) { return /Decimal comma/.test(i.msg); }), JSON.stringify(issues));
    })();
    (function () {
      var ds = D.Dataset.fromCSV("run,algorithm,size,runtime\n1,A,10,2.0\n");
      truth(id(), "A column named “runtime” becomes the run time, never the trial", "Hand",
            ds.roles.measure === 3 && ds.roles.trial === 0 && ds.roles.group === 1 && ds.roles.size === 2, JSON.stringify(ds.roles));
    })();
    (function () {
      var rows = [["A", "200", "1", "11"], ["B", "100", "2", "2.5"], ["A", "100", "1", "1"], ["B", "200", "1", "10.5"],
                  ["A", "100", "2", "2"], ["B", "100", "1", "1.5"]];
      var ds = new D.Dataset(["algorithm", "input_size", "trial", "time_ms"], rows); ds.guessRoles();
      var p = ds.paired("A", "B", 100);
      truth(id(), "Pairs are matched by input size and trial", "Hand: (1, 1.5) and (2, 2.5) at n = 100",
            p.a.join() === "1,2" && p.b.join() === "1.5,2.5", JSON.stringify(p));
      ds.excluded = new Set([2]);
      var p2 = ds.paired("A", "B", 100);
      truth(id(), "Excluding a run drops its partner from paired tests", "Hand: only trial 2 left", p2.a.join() === "2" && p2.b.join() === "2.5", JSON.stringify(p2));
      ds.excluded = new Set([2, 4]);
      ds.deleteRows([0]);
      truth(id(), "Deleting rows keeps the remaining exclusions", "Hand: excluded rows 2, 4 become 1, 3",
            Array.from(ds.excluded).sort().join() === "1,3", JSON.stringify(Array.from(ds.excluded)));
    })();
    (function () {
      var ds = new D.Dataset(["algorithm", "time_ms"], [["A", "1"], ["A", "2"], ["B", "3"], ["B", "4"], ["B", "5"]]);
      ds.guessRoles();
      truth(id(), "A group with fewer than 3 runs is flagged", "Hand: A has 2 runs",
            ds.validate().some(function (i) { return /A has only 2 valid runs/.test(i.msg); }));
    })();
    (function () {
      var x = [10, 11, 12, 13, 50], o = S.outliers(x), q = S.quartiles(x);
      check(id(), "IQR fences and outliers (10, 11, 12, 13, 50)", "Hand: Q1 = 11, Q3 = 13, fences 8 and 16; 50 is an outlier",
            [["Q1", q.q1, 11], ["Q3", q.q3, 13], ["low fence", q.lowFence, 8], ["high fence", q.highFence, 16],
             ["outliers", o.length, 1], ["outlier index", o[0], 4]]);
    })();
    return results;
  }

  var api = { runAll: runAll };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BSTests = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
