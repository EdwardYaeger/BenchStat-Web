/*
 * BenchStat Web — runner.js
 * Starts and stops the benchmark Web Worker and records the benchmark environment.
 */
(function (root) {
  "use strict";

  // all: every built-in algorithm, in chip order; defaults: the ones switched on at start
  // (the original four sorts and two searches, so default runs match the documented ones).
  var PRESETS = {
    sorting: { algorithms: ["Bubble sort", "Insertion sort", "Selection sort", "Shell sort", "Merge sort", "Quick sort", "Heap sort", "Radix sort", "Built-in sort"],
               defaults: ["Bubble sort", "Insertion sort", "Merge sort", "Quick sort"], sizes: [500, 1000, 2000, 4000] },
    searching: { algorithms: ["Linear search", "Jump search", "Binary search", "Exponential search", "Interpolation search"],
                 defaults: ["Linear search", "Binary search"], sizes: [10000, 20000, 40000, 80000, 160000] }
  };
  // Expected growth of each algorithm. f gives the work for input size n; inputType overrides the
  // random case where the input order changes the complexity. "slow" marks the O(n²) sorts.
  var LOG = Math.log;
  var CLASSES = {
    "1": { label: "O(1)", f: function () { return 1; } },
    "loglog": { label: "O(log log n)", f: function (n) { return LOG(LOG(n)); } },
    "log": { label: "O(log n)", f: function (n) { return LOG(n); } },
    "sqrt": { label: "O(√n)", f: function (n) { return Math.sqrt(n); } },
    "n": { label: "O(n)", f: function (n) { return n; } },
    "nlogn": { label: "O(n log n)", f: function (n) { return n * LOG(n); } },
    "n4/3": { label: "about O(n^1.3)", f: function (n) { return Math.pow(n, 4 / 3); } },
    "n2": { label: "O(n²)", f: function (n) { return n * n; } }
  };
  var THEORY = {
    "Bubble sort": { random: "n2", sorted: "n", reversed: "n2", slow: true, note: "Swaps neighbours until a pass makes no swap" },
    "Insertion sort": { random: "n2", sorted: "n", reversed: "n2", slow: true, note: "Slides each item back into the sorted part" },
    "Selection sort": { random: "n2", slow: true, note: "Picks the smallest remaining item each pass, whatever the input order" },
    "Shell sort": { random: "n4/3", sorted: "nlogn", note: "Insertion sort over shrinking gaps (Ciura's sequence)" },
    "Merge sort": { random: "nlogn", note: "Splits in halves and merges; needs extra memory" },
    "Quick sort": { random: "nlogn", note: "Partitions around a random pivot" },
    "Heap sort": { random: "nlogn", note: "Builds a max-heap, then removes the largest item repeatedly" },
    "Radix sort": { random: "n", note: "Four passes over the bytes of each number; no comparisons" },
    "Built-in sort": { random: "nlogn", sorted: "n", reversed: "n", note: "The browser's Array.prototype.sort (TimSort in Chrome, Edge and Firefox)" },
    "Linear search": { random: "n", note: "Checks items one by one" },
    "Jump search": { random: "sqrt", note: "Jumps √n items at a time, then scans back" },
    "Binary search": { random: "log", note: "Halves the search range each step" },
    "Exponential search": { random: "log", note: "Doubles a bound, then binary-searches inside it" },
    "Interpolation search": { random: "loglog", note: "Guesses the position from the value; fast on evenly spread data" }
  };
  function theoryFor(name, inputType) {
    var t = THEORY[name];
    if (!t) return null;
    var key = t[inputType] || t.random;
    return { key: key, label: CLASSES[key].label, f: CLASSES[key].f, note: t.note, slow: !!t.slow };
  }
  // The slope k that a perfect f(n) would give on a log-log fit over these sizes.
  function expectedK(f, sizes) {
    if (!sizes || sizes.length < 2) return null;
    var xs = sizes.map(LOG), ys = sizes.map(function (n) { return LOG(f(n)); });
    var mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length, my = ys.reduce(function (a, b) { return a + b; }, 0) / ys.length, sxy = 0, sxx = 0;
    for (var i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    return sxy / sxx;
  }
  // The listed class whose expected k over these sizes is closest to a measured k.
  function closestClass(k, sizes, keys) {
    var best = null, bd = Infinity;
    (keys || ["1", "log", "sqrt", "n", "nlogn", "n4/3", "n2"]).forEach(function (c) {
      var d = Math.abs(expectedK(CLASSES[c].f, sizes) - k);
      if (d < bd) { bd = d; best = CLASSES[c].label; }
    });
    return best;
  }
  var DEFAULTS = { repetitions: 30, warmups: 5, sameInput: true, inputType: "random", minWindowMs: 5, seed: 42 };

  function browserName(ua) {
    var m;
    if ((m = /Edg\/([\d.]+)/.exec(ua))) return "Microsoft Edge " + m[1].split(".")[0];
    if ((m = /OPR\/([\d.]+)/.exec(ua))) return "Opera " + m[1].split(".")[0];
    if ((m = /Firefox\/([\d.]+)/.exec(ua))) return "Firefox " + m[1].split(".")[0];
    if ((m = /Chrome\/([\d.]+)/.exec(ua))) return "Chrome " + m[1].split(".")[0];
    if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) return "Safari " + m[1].split(".")[0];
    return "Unknown browser";
  }
  // Chromium browsers can say whether Windows is 10 or 11 (platform version 13 or higher = Windows 11).
  var platformDetail = null;
  function detectPlatform() {
    var nav = root.navigator;
    if (nav && nav.userAgentData && nav.userAgentData.getHighEntropyValues) {
      nav.userAgentData.getHighEntropyValues(["platformVersion"]).then(function (v) {
        var major = parseInt(v.platformVersion, 10);
        if (nav.userAgentData.platform === "Windows" && major) platformDetail = major >= 13 ? "Windows 11" : "Windows 10";
        else if (nav.userAgentData.platform === "macOS" && v.platformVersion) platformDetail = "macOS " + v.platformVersion;
      }, function () { /* not available */ });
    }
  }
  function osName(ua, platform) {
    if (platformDetail) return platformDetail;
    if (/Windows NT 10/.test(ua)) return "Windows 10 or 11";
    if (/Windows/.test(ua)) return "Windows";
    if (/Mac OS X/.test(ua)) return "macOS";
    if (/Android/.test(ua)) return "Android";
    if (/Linux/.test(ua)) return "Linux";
    return platform || "Unknown";
  }

  function environment(cfg) {
    var nav = root.navigator || {}, ua = nav.userAgent || "";
    var platform = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || "";
    return {
      date: new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }),
      task: cfg.task === "searching" ? "Searching" : "Sorting",
      algorithms: cfg.algorithms.slice(), sizes: cfg.sizes.slice(), repetitions: cfg.repetitions, warmups: cfg.warmups,
      inputType: cfg.task === "searching" ? "Sorted arrays, random target" : ({ random: "Random", sorted: "Sorted", reversed: "Reversed" }[cfg.inputType] || cfg.inputType),
      inputTypeKey: cfg.task === "searching" ? "random" : cfg.inputType,
      sameInput: cfg.sameInput, order: "Sizes and algorithms shuffled in every trial", seed: cfg.seed, minWindowMs: cfg.minWindowMs,
      browser: browserName(ua), userAgent: ua, platform: osName(ua, platform),
      cores: nav.hardwareConcurrency || "Unknown", timer: "performance.now() in a Web Worker"
    };
  }

  // Starts a run. callbacks: onRow(row, done, total), onStatus(text), onDone(rows), onError(message).
  function start(config, callbacks) {
    var cfg = Object.assign({}, DEFAULTS, config), rows = [];
    var src = "(" + root.BS.workerMain.toString() + ")();";
    var url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    var worker = new Worker(url), stopped = false;
    worker.onmessage = function (ev) {
      var m = ev.data;
      if (m.type === "row") { rows.push(m.row); if (callbacks.onRow) callbacks.onRow(m.row, m.done, m.total); }
      else if (m.type === "status") { if (callbacks.onStatus) callbacks.onStatus(m.text); }
      else if (m.type === "done") { worker.terminate(); URL.revokeObjectURL(url); if (callbacks.onDone) callbacks.onDone(rows); }
    };
    worker.onerror = function (e) { worker.terminate(); if (callbacks.onError) callbacks.onError(e.message || "The benchmark stopped with an error."); };
    worker.postMessage(cfg);
    return {
      config: cfg, environment: environment(cfg), rows: rows,
      stop: function () { if (!stopped) { stopped = true; worker.terminate(); URL.revokeObjectURL(url); } }
    };
  }

  // Rows from a run as a Dataset (columns algorithm, input_size, trial, time_ms, loops).
  function toDataset(rows, env) {
    var D = root.BS.data;
    var sorted = rows.slice().sort(function (a, b) { return a.size - b.size || a.trial - b.trial || a.algorithm.localeCompare(b.algorithm); });
    var ds = new D.Dataset(["algorithm", "input_size", "trial", "time_ms", "loops"], sorted.map(function (r) {
      return [r.algorithm, String(r.size), String(r.trial), r.time.toFixed(6), String(r.loops)];
    }));
    ds.roles = { group: 0, size: 1, trial: 2, measure: 3 };
    ds.meta = { benchmarkEnvironment: env };
    return ds;
  }

  var api = { start: start, environment: environment, detectPlatform: detectPlatform, toDataset: toDataset, PRESETS: PRESETS, DEFAULTS: DEFAULTS,
              browserName: browserName, theoryFor: theoryFor, expectedK: expectedK, closestClass: closestClass, THEORY: THEORY };
  root.BS = root.BS || {};
  root.BS.runner = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
