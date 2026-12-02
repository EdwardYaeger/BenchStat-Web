/*
 * BenchStat Web — runner.js
 * Starts and stops the benchmark Web Worker and records the benchmark environment.
 */
(function (root) {
  "use strict";

  var PRESETS = {
    sorting: { algorithms: ["Bubble sort", "Insertion sort", "Merge sort", "Quick sort"], sizes: [500, 1000, 2000, 4000] },
    searching: { algorithms: ["Linear search", "Binary search"], sizes: [10000, 20000, 40000, 80000, 160000] }
  };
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

  var api = { start: start, environment: environment, detectPlatform: detectPlatform, toDataset: toDataset, PRESETS: PRESETS, DEFAULTS: DEFAULTS, browserName: browserName };
  root.BS = root.BS || {};
  root.BS.runner = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
