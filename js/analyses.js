/*
 * BenchStat Web — analyses.js
 * Turns the formulas in stats.js into result blocks for the results panel and the reports:
 *   {type: "table", title, headers, rows, note}
 *   {type: "message", kind: "info" | "warn" | "advice" | "interp", title, text}
 *   {type: "chart", chart: <kind>, title, data}
 * No DOM code. Every analysis works on one input size at a time (Descriptives may combine sizes).
 */
(function (root) {
  "use strict";
  var S = root.BS && root.BS.stats ? root.BS.stats : (typeof require === "function" ? require("./stats.js") : null);

  var DEFAULTS = { alpha: 0.05, confidence: 0.95, decimals: 3 };
  var MIN_RUNS = 30;

  // ------------------------------------------------------------------ formatting
  function fmt(x, d) {
    if (x === null || x === undefined || !isFinite(x)) return "—";
    return Number(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtInt(x) { return Number(x).toLocaleString("en-US"); }
  // APA style: no leading zero, three decimals, "< .001" for very small values (with no-break spaces)
  function pText(p) {
    if (!isFinite(p)) return "—";
    if (p < 0.001) return "< .001";
    return p.toFixed(3).replace(/^0/, "");
  }
  function pPhrase(p) { return p < 0.001 ? "p < .001" : "p = " + pText(p); }
  function sizeLabel(size) { return size === null || size === undefined ? "all runs" : "n = " + fmtInt(size); }
  function atSize(size) { return size === null || size === undefined ? "across all runs" : "at " + sizeLabel(size); }
  function pct(c) { return Math.round(c * 100) + "%"; }
  function times(r, d) { return fmt(r, d === undefined ? 2 : d) + "×"; }

  function table(title, headers, rows, note) { return { type: "table", title: title, headers: headers, rows: rows, note: note || "" }; }
  function message(kind, title, text) { return { type: "message", kind: kind, title: title, text: text }; }
  function chart(kind, title, data) { return { type: "chart", chart: kind, title: title, data: data }; }

  function pickSize(ds, opts) {
    var sizes = ds.sizes();
    if (opts.size === "all") return "all";
    if (opts.size !== undefined && opts.size !== null && sizes.indexOf(+opts.size) >= 0) return +opts.size;
    return sizes[sizes.length - 1];
  }
  function chosen(ds, size, opts) {
    var all = ds.groups(size === "all" ? null : size);
    if (!opts.algorithms) return all;
    return opts.algorithms.filter(function (a) { return all.indexOf(a) >= 0; });
  }
  function fewRunsAdvice(names, values, size) {
    var few = names.filter(function (n) { return values[n].length < MIN_RUNS; });
    if (!few.length) return null;
    return message("advice", "Fewer than " + MIN_RUNS + " runs",
      few.map(function (n) { return n + " has " + values[n].length + " run" + (values[n].length === 1 ? "" : "s"); }).join(", ") +
      " " + atSize(size) + ". BenchStat's tests are most reliable with at least " + MIN_RUNS +
      " runs per algorithm, because then skewed run times matter little. With fewer runs, treat the p-values as a rough guide.");
  }

  // ------------------------------------------------------------------ Descriptives
  function descriptives(ds, opts, st) {
    st = Object.assign({}, DEFAULTS, st); opts = opts || {};
    var size = pickSize(ds, opts), useSize = size === "all" ? null : size, d = st.decimals;
    var names = chosen(ds, size, opts), blocks = [];
    if (!names.length) return [message("warn", "No data", "There are no valid runs to describe. Check the Data tab.")];
    var values = ds.values(useSize), cl = pct(st.confidence);
    var label = size === "all" ? "all input sizes combined" : sizeLabel(size);
    var stats = names.map(function (n) {
      var x = values[n], m = S.mode(x, d), ci = S.ciMean(x, st.confidence);
      return { name: n, n: x.length, mean: S.mean(x), median: S.median(x), mode: m, range: S.range(x),
               variance: S.variance(x), sd: S.sd(x), ci: ci };
    });
    function modeText(m) {
      if (!m.modes.length) return "No mode";
      if (m.modes.length > 3) return m.modes.length + " modes (" + m.count + "× each)";
      return m.modes.map(function (v) { return fmt(v, d); }).join(", ");
    }
    var rows = [
      ["N"].concat(stats.map(function (s) { return fmtInt(s.n); })),
      ["Mean"].concat(stats.map(function (s) { return fmt(s.mean, d); })),
      ["Median"].concat(stats.map(function (s) { return fmt(s.median, d); })),
      ["Mode"].concat(stats.map(function (s) { return modeText(s.mode); })),
      ["Range"].concat(stats.map(function (s) { return fmt(s.range, d); })),
      ["Variance"].concat(stats.map(function (s) { return fmt(s.variance, d); })),
      ["Standard deviation"].concat(stats.map(function (s) { return fmt(s.sd, d); })),
      [cl + " CI of the mean"].concat(stats.map(function (s) { return "[" + fmt(s.ci.low, d) + ", " + fmt(s.ci.high, d) + "]"; }))
    ];
    blocks.push(table("Descriptive Statistics — run time (ms), " + label, ["Statistic"].concat(names), rows,
      "Mode is counted after rounding to " + d + " decimal place" + (d === 1 ? "" : "s") + ". Variance and standard deviation use n − 1."));

    // outliers (1.5 x IQR), with the data row numbers so they can be excluded
    var recs = ds.records(useSize), outRows = [], flagged = [];
    names.forEach(function (n) {
      var r = recs.filter(function (x) { return x.group === n; }), t = r.map(function (x) { return x.time; });
      var q = S.quartiles(t);
      S.outliers(t).forEach(function (i) {
        flagged.push(r[i].row);
        outRows.push([n, fmtInt(r[i].row + 1), r[i].trial === null ? "—" : fmtInt(r[i].trial), fmt(r[i].time, d),
                      r[i].time > q.highFence ? "above " + fmt(q.highFence, d) : "below " + fmt(q.lowFence, d)]);
      });
    });
    var excludedCount = ds.excluded.size;
    blocks.push({ type: "table", title: "Outliers (1.5 × IQR rule)", headers: ["Algorithm", "Data row", "Trial", "Run time", "Fence crossed"],
      rows: outRows.length ? outRows : [["No outliers", "", "", "", ""]], flagged: flagged, outlierTable: true,
      note: "A run is flagged when it is below Q1 − 1.5 × IQR or above Q3 + 1.5 × IQR." +
            (excludedCount ? " " + excludedCount + " row" + (excludedCount === 1 ? " is" : "s are") + " excluded from every analysis." : "") });

    // plain-English summary
    var byMean = stats.slice().sort(function (a, b) { return a.mean - b.mean; });
    var text = names.length === 1 ? names[0] + " averaged " + fmt(byMean[0].mean, d) + " ms (SD " + fmt(byMean[0].sd, d) + ") " + atSize(useSize) + "."
      : byMean[0].name + " was fastest on average (" + fmt(byMean[0].mean, d) + " ms) and " + byMean[byMean.length - 1].name +
        " was slowest (" + fmt(byMean[byMean.length - 1].mean, d) + " ms) " + (size === "all" ? "with all input sizes combined" : atSize(useSize)) + ".";
    text += outRows.length ? " " + outRows.length + " run" + (outRows.length === 1 ? " was" : "s were") + " flagged as outlier" + (outRows.length === 1 ? "" : "s") + "; check them before excluding."
                           : " No run was flagged as an outlier.";
    if (size === "all") text += " Combining sizes is for description only; the tests in Compare use one input size at a time.";
    blocks.push(message("interp", "Summary", text));

    if (opts.histogram !== false) blocks.push(chart("histogram", "Histogram of run times", { names: names, values: values, label: label }));
    if (opts.boxplot !== false) blocks.push(chart("box", "Box plot of run times", { names: names, values: values, label: label }));
    return blocks;
  }

  // ------------------------------------------------------------------ Compare (2 or 3+ algorithms)
  function groupTable(names, values, st, size) {
    var d = st.decimals, cl = pct(st.confidence);
    return table("Group Descriptives — " + sizeLabel(size), ["Algorithm", "N", "Mean (ms)", "SD", cl + " CI of the mean"],
      names.map(function (n) {
        var x = values[n], ci = S.ciMean(x, st.confidence);
        return [n, fmtInt(x.length), fmt(S.mean(x), d), fmt(S.sd(x), d), "[" + fmt(ci.low, d) + ", " + fmt(ci.high, d) + "]"];
      }));
  }

  function compare(ds, opts, st) {
    st = Object.assign({}, DEFAULTS, st); opts = opts || {};
    var size = pickSize(ds, opts);
    if (size === "all") size = ds.sizes()[ds.sizes().length - 1];
    var names = chosen(ds, size, opts), d = st.decimals, cl = pct(st.confidence), blocks = [];
    if (names.length < 2) return [message("info", "Choose algorithms", "Tick at least two algorithms to compare " + atSize(size) + ".")];
    var values = ds.values(size);
    var adv = fewRunsAdvice(names, values, size);
    if (adv) blocks.push(adv);
    return names.length === 2 ? compareTwo(ds, names, values, size, opts, st, blocks) : compareMany(names, values, size, opts, st, blocks);
  }

  function compareTwo(ds, names, values, size, opts, st, blocks) {
    var d = st.decimals, cl = pct(st.confidence), A = names[0], B = names[1];
    var paired = !!opts.paired, a = values[A], b = values[B], res, sp, title, testName;
    if (paired) {
      var pr = ds.paired(A, B, size);
      if (pr.a.length < 3) {
        blocks.push(message("warn", "Not enough pairs", "Only " + pr.a.length + " run" + (pr.a.length === 1 ? "" : "s") +
          " could be paired by input size and trial, so Welch's t-test (independent runs) is used instead."));
        paired = false;
      } else {
        a = pr.a; b = pr.b;
        if (pr.unmatched) blocks.push(message("info", "Unmatched runs left out", pr.unmatched + " run" + (pr.unmatched === 1 ? " has" : "s have") +
          " no partner with the same input size and trial (or the partner is excluded), so " + (pr.unmatched === 1 ? "it is" : "they are") + " left out of the paired test."));
      }
    }
    if (paired) { res = S.pairedT(a, b, st.confidence); testName = "Paired-Samples t-Test"; }
    else { res = S.welchT(a, b, st.confidence); testName = "Welch's Independent-Samples t-Test"; }
    sp = S.speedup(a, b, paired, st.confidence);
    var vals = {}; vals[A] = a; vals[B] = b;
    blocks.push(groupTable(names, paired ? vals : values, st, size));
    blocks.push(table(testName + " — " + sizeLabel(size),
      ["Comparison", "t", "df", "p", "Mean difference", cl + " CI of the difference", "Speedup A ÷ B [" + cl + " CI]"],
      [[A + " − " + B, fmt(res.t, 2), fmt(res.df, paired ? 0 : 2), pText(res.p), fmt(res.diff, d),
        "[" + fmt(res.low, d) + ", " + fmt(res.high, d) + "]", times(sp.ratio) + " [" + fmt(sp.low, 2) + ", " + fmt(sp.high, 2) + "]"]],
      (paired ? "Runs are paired by input size and trial (" + res.n + " pairs). " : "Welch's test does not assume equal variances. ") +
      "Speedup = geometric mean of A ÷ geometric mean of B, with its interval worked out on log run times; above 1 means B is faster."));
    // interpretation
    var stat = "t(" + fmt(res.df, paired ? 0 : 2) + ") = " + fmt(res.t, 2) + ", " + pPhrase(res.p), text;
    var faster = sp.ratio >= 1 ? B : A, slower = sp.ratio >= 1 ? A : B;
    var r = sp.ratio >= 1 ? sp : { ratio: 1 / sp.ratio, low: 1 / sp.high, high: 1 / sp.low };
    if (res.p < st.alpha) {
      text = faster + " was significantly faster than " + slower + " " + atSize(size) + " (" + stat + "), about " + times(r.ratio) +
             " faster (" + cl + " CI " + times(r.low) + " to " + times(r.high) + ").";
    } else {
      text = A + " and " + B + " did not differ significantly " + atSize(size) + " (" + stat + "). The estimated speedup of " + faster +
             " is " + times(r.ratio) + " (" + cl + " CI " + times(r.low) + " to " + times(r.high) + "), an interval that includes 1× (no difference).";
    }
    blocks.push(message("interp", "Interpretation", text));
    blocks.push(chart("box", "Box plot of run times", { names: names, values: vals, label: sizeLabel(size) }));
    return blocks;
  }

  function compareMany(names, values, size, opts, st, blocks) {
    var d = st.decimals, cl = pct(st.confidence), groups = names.map(function (n) { return values[n]; });
    var wa = S.welchAnova(groups), gh = S.gamesHowell(names, groups, st.confidence);
    blocks.push(groupTable(names, values, st, size));
    blocks.push(table("Welch's One-Way ANOVA — " + sizeLabel(size), ["Source", "F", "df1", "df2", "p"],
      [["Algorithm", fmt(wa.F, 2), fmtInt(wa.df1), fmt(wa.df2, 2), pText(wa.p)]],
      "Welch's ANOVA does not assume equal variances. df2 can be fractional."));
    blocks.push(table("Games-Howell Post-Hoc Test", ["Comparison", "Mean difference", "SE", "q", "df", "p", cl + " CI of the difference"],
      gh.map(function (g) {
        return [g.a + " − " + g.b, fmt(g.diff, d), fmt(g.se, d), fmt(g.q, 2), fmt(g.df, 2), pText(g.p), "[" + fmt(g.low, d) + ", " + fmt(g.high, d) + "]"];
      }), "Games-Howell compares every pair without assuming equal variances; p-values are already adjusted for the number of pairs."));
    var byMean = names.slice().sort(function (x, y) { return S.mean(values[x]) - S.mean(values[y]); });
    var stat = "Welch's F(" + fmtInt(wa.df1) + ", " + fmt(wa.df2, 2) + ") = " + fmt(wa.F, 2) + ", " + pPhrase(wa.p), text;
    var sig = gh.filter(function (g) { return g.p < st.alpha; }), ns = gh.filter(function (g) { return g.p >= st.alpha; });
    if (wa.p < st.alpha) {
      text = "Mean run times differed significantly across the " + names.length + " algorithms " + atSize(size) + " (" + stat + "). " +
             "Games-Howell found significant differences in " + sig.length + " of " + gh.length + " pairs. " +
             byMean[0] + " was fastest (" + fmt(S.mean(values[byMean[0]]), d) + " ms) and " + byMean[byMean.length - 1] +
             " was slowest (" + fmt(S.mean(values[byMean[byMean.length - 1]]), d) + " ms).";
      if (ns.length) text += " " + ns.map(function (g) { return g.a + " and " + g.b + " did not differ significantly (" + pPhrase(g.p) + ")"; }).join("; ") + ".";
    } else {
      text = "Mean run times did not differ significantly across the " + names.length + " algorithms " + atSize(size) + " (" + stat + ").";
    }
    blocks.push(message("interp", "Interpretation", text));
    if (opts.chart === "box") blocks.push(chart("box", "Box plot of run times", { names: names, values: values, label: sizeLabel(size) }));
    else blocks.push(chart("bar", "Mean run time with " + cl + " CI", { names: names, values: values, label: sizeLabel(size), confidence: st.confidence }));
    return blocks;
  }

  // ------------------------------------------------------------------ Growth (log-log regression)
  function growth(ds, opts, st) {
    st = Object.assign({}, DEFAULTS, st); opts = opts || {};
    var d = st.decimals, cl = pct(st.confidence), blocks = [];
    if (ds.roles.size === null) return [message("warn", "No input size column", "Growth needs an input size column. Set one in the Data tab.")];
    var sizes = ds.sizes();
    if (sizes.length < 3) return [message("warn", "Too few input sizes", "Growth needs runs at 3 or more input sizes; this data has " + sizes.length + ".")];
    if (sizes.length < 5) blocks.push(message("warn", "Few input sizes", "Only " + sizes.length + " input sizes are available, so the growth exponent k is a rough estimate. Five or more sizes give a more reliable k."));
    var names = chosen(ds, null, opts), recs = ds.records(null), series = [], rows = [], sentences = [];
    names.forEach(function (n) {
      var r = recs.filter(function (x) { return x.group === n; });
      var fit = S.logLog(r.map(function (x) { return x.size; }), r.map(function (x) { return x.time; }), st.confidence);
      series.push({ name: n, sizes: r.map(function (x) { return x.size; }), times: r.map(function (x) { return x.time; }), fit: fit });
      rows.push([n, fmtInt(fit.N), fmtInt(fit.sizes), fmt(fit.k, d), "[" + fmt(fit.low, d) + ", " + fmt(fit.high, d) + "]", fmt(fit.r2, 3), fmtInt(fit.df)]);
      sentences.push(n + "'s run time grew about as n^" + fmt(fit.k, 2) + " (" + cl + " CI " + fmt(fit.low, 2) + " to " + fmt(fit.high, 2) +
                     "), so doubling the input multiplied its time by about " + fmt(Math.pow(2, fit.k), 1) + ".");
    });
    blocks.push(table("Log-Log Regression — every timed run", ["Algorithm", "Runs", "Input sizes", "Growth exponent k", cl + " CI of k", "R²", "df"], rows,
      "ln T = ln a + k ln n, fitted to every timed run (df = runs − 2). k ≈ 1 means time grows in proportion to n; k ≈ 2 means quadrupling when n doubles. " +
      "k is measured on one machine over this range of sizes; it estimates, but does not prove, an algorithm's complexity."));
    var th = theoryTable(ds, names, envType(ds.meta && ds.meta.benchmarkEnvironment), st);
    if (th) blocks.push(th);
    blocks.push(message("interp", "Interpretation", sentences.join(" ")));
    if (opts.chart !== false) blocks.push(chart("loglog", "Log-log plot with fitted power curves", { series: series }));
    return blocks;
  }

  // ------------------------------------------------------------------ Benchmark results
  function runnerSummary(ds, env, st) {
    st = Object.assign({}, DEFAULTS, st);
    var d = st.decimals, cl = pct(st.confidence), blocks = [], sizes = ds.sizes(), names = ds.groups(null), rows = [], series = [];
    names.forEach(function (n) {
      var pts = [];
      sizes.forEach(function (s) {
        var x = ds.values(s)[n];
        if (!x || !x.length) return;
        var ci = S.ciMean(x, st.confidence);
        rows.push([n, fmtInt(s), fmtInt(x.length), fmt(S.mean(x), d), fmt(S.sd(x), d), "[" + fmt(ci.low, d) + ", " + fmt(ci.high, d) + "]"]);
        pts.push({ size: s, mean: S.mean(x), low: ci.low, high: ci.high });
      });
      series.push({ name: n, points: pts });
    });
    blocks.push(chart("runner", "Mean run time by input size (" + cl + " CI)", { series: series }));
    blocks.push(table("Benchmark Summary", ["Algorithm", "Input size", "Runs", "Mean (ms)", "SD", cl + " CI of the mean"], rows,
      "Run times are measured in this browser with performance.now(); see the environment below."));
    var th = theoryTable(ds, names, envType(env), st);
    if (th) blocks.push(th);
    if (env) blocks.push(environmentTable(env));
    return blocks;
  }
  function envType(env) { return env ? (env.inputTypeKey || String(env.inputType || "").toLowerCase()) : "random"; }
  // Measured growth next to textbook complexity, for the built-in algorithms (needs 3+ sizes).
  function theoryTable(ds, names, inputType, st) {
    var R = root.BS && root.BS.runner, sizes = ds.sizes();
    if (!R || !R.theoryFor || ds.roles.size === null || sizes.length < 3) return null;
    var d = st.decimals, cl = pct(st.confidence), recs = ds.records(null), rows = [];
    names.forEach(function (n) {
      var t = R.theoryFor(n, inputType || "random");
      if (!t) return;
      var r = recs.filter(function (x) { return x.group === n; });
      if (r.length < 3) return;
      var fit = S.logLog(r.map(function (x) { return x.size; }), r.map(function (x) { return x.time; }), st.confidence);
      var ek = R.expectedK(t.f, sizes), inside = ek >= fit.low && ek <= fit.high;
      rows.push([n, t.label, fmt(ek, 2), fmt(fit.k, d) + " [" + fmt(fit.low, d) + ", " + fmt(fit.high, d) + "]",
                 R.closestClass(fit.k, sizes, ["1", "loglog", "log", "sqrt", "n", "nlogn", "n4/3", "n2"]), inside ? "Yes" : "No"]);
    });
    if (!rows.length) return null;
    return table("Measured Growth vs Theory", ["Algorithm", "Textbook complexity", "Expected k", "Measured k [" + cl + " CI]", "Closest class", "Expected k inside CI"], rows,
      "Expected k is the log-log slope a perfect textbook curve would give over these input sizes" + (inputType && inputType !== "random" ? " (" + inputType + " input)" : " (random input)") +
      ". Measured k comes from every timed run. Caches, memory allocation and the browser's compiler often push measured k away from theory, " +
      "especially for very fast searches, so read “No” as a difference worth explaining, not as an error.");
  }
  var ENV_LABELS = [["date", "Date and time"], ["task", "Task"], ["algorithms", "Algorithms"], ["sizes", "Input sizes"],
    ["repetitions", "Timed runs per algorithm and size"], ["warmups", "Warm-up runs (discarded)"], ["inputType", "Input type"],
    ["sameInput", "Same input for every algorithm in a trial"], ["order", "Run order"], ["seed", "Random seed"],
    ["minWindowMs", "Minimum timing window"], ["browser", "Browser"], ["userAgent", "User agent"], ["platform", "Operating system"],
    ["cores", "Logical CPU cores"], ["timer", "Timer"]];
  function environmentTable(env) {
    var rows = [];
    ENV_LABELS.forEach(function (p) {
      if (env[p[0]] === undefined || env[p[0]] === null || env[p[0]] === "") return;
      var v = env[p[0]];
      if (Array.isArray(v)) v = v.map(function (x) { return typeof x === "number" ? fmtInt(x) : x; }).join(", ");
      if (typeof v === "boolean") v = v ? "Yes" : "No";
      if (p[0] === "minWindowMs") v = v + " ms (fast runs are repeated in a loop, then divided)";
      rows.push([p[1], String(v)]);
    });
    return table("Benchmark Environment", ["Setting", "Value"], rows,
      "Browsers cannot pause garbage collection, and they round performance.now() to protect privacy, so very short runs are repeated until each measurement lasts at least the minimum window.");
  }

  var api = { descriptives: descriptives, compare: compare, growth: growth, runnerSummary: runnerSummary,
              environmentTable: environmentTable, theoryTable: theoryTable, fmt: fmt, fmtInt: fmtInt, pText: pText, DEFAULTS: DEFAULTS, MIN_RUNS: MIN_RUNS };
  root.BS = root.BS || {};
  root.BS.analyses = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
