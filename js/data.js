/*
 * BenchStat Web — data.js
 * The in-memory Dataset: rows, column roles, validation, excluded rows, pairing,
 * CSV reading and writing, .bstat project serialization and the built-in sample datasets.
 * No DOM code, so it is unit-tested in Node.js.
 */
(function (root) {
  "use strict";

  var ROLES = ["group", "size", "trial", "measure"];
  var ROLE_LABELS = { group: "Algorithm (group)", size: "Input size", trial: "Trial", measure: "Run time (ms)" };

  // ------------------------------------------------------------------ seeded random numbers
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rand) {          // Box-Muller
    var u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // ------------------------------------------------------------------ CSV
  function splitLine(line, delim) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(function (s) { return s.trim(); });
  }
  // Picks the separator (comma, semicolon or tab) that splits the first lines into the same,
  // largest number of columns.
  function detectDelimiter(lines) {
    var best = ",", bestScore = -1;
    [",", ";", "\t"].forEach(function (d) {
      var counts = lines.slice(0, 6).map(function (l) { return splitLine(l, d).length; });
      var same = counts.every(function (c) { return c === counts[0]; });
      var score = counts[0] > 1 ? counts[0] + (same ? 100 : 0) : 0;
      if (score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, "");
    var lines = text.split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ""; });
    if (!lines.length) return { columns: [], rows: [], delimiter: "," };
    var delim = detectDelimiter(lines);
    var columns = splitLine(lines[0], delim);
    var rows = lines.slice(1).map(function (l) {
      var r = splitLine(l, delim);
      while (r.length < columns.length) r.push("");
      return r.slice(0, columns.length);
    });
    return { columns: columns, rows: rows, delimiter: delim };
  }
  function csvCell(s) {
    s = String(s == null ? "" : s);
    return /[",\n;\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // ------------------------------------------------------------------ Dataset
  function Dataset(columns, rows) {
    this.columns = (columns || []).slice();
    this.rows = (rows || []).map(function (r) { return r.map(function (v) { return v == null ? "" : String(v); }); });
    this.roles = { group: null, size: null, trial: null, measure: null };
    this.excluded = new Set();
    this.meta = {};
  }

  // Assigns roles from the column names; a column never gets two roles. The run-time column
  // is matched first, so a name such as "runtime" becomes the measure, never the trial.
  Dataset.prototype.guessRoles = function () {
    var self = this, used = {}, roles = { group: null, size: null, trial: null, measure: null };
    var names = this.columns.map(function (c) { return c.toLowerCase(); });
    var rules = [
      ["measure", /(time|ms\b|_ms|millis|runtime|duration|elapsed|seconds|\bsec\b|measure)/],
      ["size", /(size|^n$|\bn\b|input|length|elements|count)/],
      ["trial", /(trial|^rep|repetition|iteration|^run$|run_?no|run_?id|^i$)/],
      ["group", /(algo|group|method|version|name|impl|label|variant|program)/]
    ];
    rules.forEach(function (rule) {
      for (var i = 0; i < names.length; i++) {
        if (!used[i] && rule[1].test(names[i])) { roles[rule[0]] = i; used[i] = true; break; }
      }
    });
    // fall-backs: a text column for the group, the last numeric column for the measure
    var isNumericCol = function (i) {
      var vals = self.rows.slice(0, 50).map(function (r) { return r[i]; }).filter(function (v) { return v !== ""; });
      return vals.length > 0 && vals.every(function (v) { return isFinite(+v); });
    };
    if (roles.group === null) {
      for (var i = 0; i < names.length; i++) if (!used[i] && !isNumericCol(i)) { roles.group = i; used[i] = true; break; }
    }
    if (roles.measure === null) {
      for (var j = names.length - 1; j >= 0; j--) if (!used[j] && isNumericCol(j)) { roles.measure = j; used[j] = true; break; }
    }
    this.roles = roles;
    return roles;
  };

  Dataset.prototype.setRole = function (role, col) {
    var r = this.roles;
    if (col !== null) ROLES.forEach(function (k) { if (k !== role && r[k] === col) r[k] = null; });
    r[role] = col;
  };

  // Every problem in the data, as {row, col, msg}; row is null for problems with a whole group.
  Dataset.prototype.validate = function () {
    var issues = [], bad = new Set(), r = this.roles, self = this;
    if (r.group === null) issues.push({ row: null, col: null, msg: "Choose the column that names the algorithm (group)." });
    if (r.measure === null) issues.push({ row: null, col: null, msg: "Choose the column that holds the run time (measure)." });
    this.rows.forEach(function (row, i) {
      var flag = function (col, msg) { issues.push({ row: i, col: col, msg: msg }); bad.add(i); };
      if (r.group !== null && row[r.group] === "") flag(r.group, "Algorithm name is empty.");
      if (r.measure !== null) {
        var v = row[r.measure];
        if (v === "") flag(r.measure, "Run time is empty.");
        else if (/^-?\d+,\d+$/.test(v)) flag(r.measure, "Decimal comma in “" + v + "”; use a point (" + v.replace(",", ".") + ").");
        else if (!isFinite(+v)) flag(r.measure, "“" + v + "” is not a number.");
        else if (+v <= 0) flag(r.measure, "Run time must be greater than 0.");
      }
      [["size", "Input size"], ["trial", "Trial"]].forEach(function (pair) {
        var c = r[pair[0]];
        if (c === null) return;
        var s = row[c];
        if (s === "") flag(c, pair[1] + " is empty.");
        else if (!/^\d+$/.test(s) || +s <= 0) flag(c, pair[1] + " must be a whole number above 0 (“" + s + "”).");
      });
    });
    // groups with fewer than 3 valid runs at an input size
    if (r.group !== null && r.measure !== null) {
      var counts = {};
      this.rows.forEach(function (row, i) {
        if (bad.has(i) || self.excluded.has(i)) return;
        var key = (r.size !== null ? row[r.size] : "all") + "\u0000" + row[r.group];
        counts[key] = (counts[key] || 0) + 1;
      });
      Object.keys(counts).forEach(function (key) {
        if (counts[key] < 3) {
          var parts = key.split("\u0000");
          issues.push({ row: null, col: null, msg: parts[1] + (r.size !== null ? " at n = " + (+parts[0]).toLocaleString("en-US") : "") +
                        " has only " + counts[key] + " valid run" + (counts[key] === 1 ? "" : "s") + "; at least 3 are needed." });
        }
      });
    }
    this._bad = bad;
    return issues;
  };
  Dataset.prototype.rowOK = function (i) {
    if (!this._bad) this.validate();
    return !this._bad.has(i);
  };

  Dataset.prototype.sizes = function () {
    if (this.roles.size === null) return [null];
    var self = this, set = new Set();
    this.rows.forEach(function (row, i) { if (self.rowOK(i)) set.add(+row[self.roles.size]); });
    return Array.from(set).sort(function (a, b) { return a - b; });
  };
  Dataset.prototype.groups = function (size) {
    var self = this, seen = [], r = this.roles;
    this.rows.forEach(function (row, i) {
      if (!self.rowOK(i)) return;
      if (size != null && r.size !== null && +row[r.size] !== size) return;
      if (seen.indexOf(row[r.group]) < 0) seen.push(row[r.group]);
    });
    return seen;
  };
  // Valid records at one input size (size = null means every size), skipping excluded rows.
  Dataset.prototype.records = function (size, includeExcluded) {
    var self = this, r = this.roles, out = [];
    this.rows.forEach(function (row, i) {
      if (!self.rowOK(i) || (!includeExcluded && self.excluded.has(i))) return;
      var n = r.size !== null ? +row[r.size] : null;
      if (size != null && n !== size) return;
      out.push({ row: i, group: row[r.group], size: n, trial: r.trial !== null ? +row[r.trial] : null, time: +row[r.measure] });
    });
    return out;
  };
  Dataset.prototype.values = function (size, includeExcluded) {
    var out = {};
    this.records(size, includeExcluded).forEach(function (rec) { (out[rec.group] = out[rec.group] || []).push(rec.time); });
    return out;
  };
  // Pairs runs of algorithms a and b by (input size, trial). If one run of a pair is excluded
  // or invalid, its partner is left out too.
  Dataset.prototype.paired = function (a, b, size) {
    var ka = {}, kb = {};
    this.records(size).forEach(function (rec) {
      if (rec.trial === null) return;
      var key = rec.size + "|" + rec.trial;
      if (rec.group === a) ka[key] = rec.time;
      if (rec.group === b) kb[key] = rec.time;
    });
    var keys = Object.keys(ka).filter(function (k) { return k in kb; }).sort(function (x, y) {
      var px = x.split("|").map(Number), py = y.split("|").map(Number);
      return px[0] - py[0] || px[1] - py[1];
    });
    return { a: keys.map(function (k) { return ka[k]; }), b: keys.map(function (k) { return kb[k]; }),
             keys: keys, unmatched: Object.keys(ka).length + Object.keys(kb).length - 2 * keys.length };
  };

  // ------------------------------------------------------------------ editing
  Dataset.prototype.setCell = function (i, j, v) { this.rows[i][j] = String(v); this._bad = null; };
  Dataset.prototype.addRow = function () { this.rows.push(this.columns.map(function () { return ""; })); this._bad = null; };
  // Deleting rows keeps the exclusions of the rows that remain (their indices are shifted).
  Dataset.prototype.deleteRows = function (indices) {
    var del = new Set(indices), keep = [], map = {}, k = 0;
    for (var i = 0; i < this.rows.length; i++) {
      if (!del.has(i)) { map[i] = k++; keep.push(this.rows[i]); }
    }
    var ex = new Set();
    this.excluded.forEach(function (i) { if (i in map) ex.add(map[i]); });
    this.rows = keep; this.excluded = ex; this._bad = null;
  };
  Dataset.prototype.addColumn = function (name) {
    this.columns.push(name); this.rows.forEach(function (r) { r.push(""); }); this._bad = null;
  };
  Dataset.prototype.deleteColumn = function (j) {
    var r = this.roles;
    this.columns.splice(j, 1); this.rows.forEach(function (row) { row.splice(j, 1); });
    ROLES.forEach(function (k) { if (r[k] === j) r[k] = null; else if (r[k] !== null && r[k] > j) r[k]--; });
    this._bad = null;
  };
  Dataset.prototype.renameColumn = function (j, name) { this.columns[j] = name; };

  // ------------------------------------------------------------------ files
  Dataset.prototype.toCSV = function () {
    return [this.columns.map(csvCell).join(",")].concat(this.rows.map(function (r) { return r.map(csvCell).join(","); })).join("\r\n") + "\r\n";
  };
  Dataset.prototype.toJSON = function () {
    return { columns: this.columns, rows: this.rows, roles: this.roles, excluded: Array.from(this.excluded).sort(function (a, b) { return a - b; }), meta: this.meta };
  };
  Dataset.fromJSON = function (o) {
    var ds = new Dataset(o.columns, o.rows);
    if (o.roles) ds.roles = Object.assign({ group: null, size: null, trial: null, measure: null }, o.roles);
    ds.excluded = new Set(o.excluded || []);
    ds.meta = o.meta || {};
    return ds;
  };
  Dataset.fromCSV = function (text) {
    var p = parseCSV(text), ds = new Dataset(p.columns, p.rows);
    ds.delimiter = p.delimiter;
    ds.guessRoles();
    return ds;
  };

  // ------------------------------------------------------------------ sample datasets
  // Simulated timings (generated numbers, not real measurements), with a fixed seed so the
  // screenshots and test cases always show the same values.
  function simulated(spec, seed) {
    var rand = mulberry32(seed), rows = [];
    spec.sizes.forEach(function (n) {
      for (var t = 1; t <= spec.trials; t++) {
        var machine = Math.exp(0.02 * gaussian(rand));            // shared by every algorithm in a trial
        spec.algorithms.forEach(function (alg) {
          var base = alg.cost(n), noise = Math.exp(alg.cv * gaussian(rand));
          if (rand() < 0.02) noise *= 1.25 + 0.3 * rand();          // an occasional slow run
          rows.push([alg.name, String(n), String(t), (base * machine * noise).toFixed(3)]);
        });
      }
    });
    return rows;
  }
  var SAMPLES = {
    sorting: {
      label: "Sorting algorithms (simulated)",
      make: function () {
        var lg = function (n) { return n * Math.log2(n); };
        return new Dataset(["algorithm", "input_size", "trial", "time_ms"], simulated({
          sizes: [500, 1000, 2000, 4000], trials: 30,
          algorithms: [
            { name: "Bubble sort", cost: function (n) { return 20.0 * Math.pow(n / 500, 2.03); }, cv: 0.03 },
            { name: "Insertion sort", cost: function (n) { return 10.9 * Math.pow(n / 500, 1.98); }, cv: 0.06 },
            { name: "Merge sort", cost: function (n) { return 2.09 * lg(n) / lg(500); }, cv: 0.04 },
            { name: "Quick sort", cost: function (n) { return 1.72 * lg(n) / lg(500); }, cv: 0.08 }
          ] }, 2026));
      }
    },
    searching: {
      label: "Searching algorithms (simulated)",
      make: function () {
        return new Dataset(["algorithm", "input_size", "trial", "time_ms"], simulated({
          sizes: [10000, 20000, 40000, 80000, 160000], trials: 30,
          algorithms: [
            { name: "Linear search", cost: function (n) { return 0.0042 * n / 1000; }, cv: 0.10 },
            { name: "Binary search", cost: function (n) { return 0.00031 * Math.log2(n) / Math.log2(10000); }, cv: 0.12 }
          ] }, 99));
      }
    },
    versions: {
      label: "Two versions of one program (sample_input.csv)",
      make: function () {
        var a = [42.1, 41.8, 43.0, 42.5, 41.9, 42.7, 43.3, 42.0, 41.6, 42.4];
        var b = [36.4, 36.9, 37.2, 36.1, 36.8, 37.5, 36.6, 36.3, 37.0, 36.7];
        var rows = [];
        a.forEach(function (v, i) { rows.push(["version_a", "10000", String(i + 1), v.toFixed(1)]); });
        b.forEach(function (v, i) { rows.push(["version_b", "10000", String(i + 1), v.toFixed(1)]); });
        return new Dataset(["algorithm", "input_size", "trial", "time_ms"], rows);
      }
    }
  };
  function sample(name) {
    var ds = SAMPLES[name].make();
    ds.guessRoles();
    ds.sampleName = name;
    return ds;
  }

  var api = { Dataset: Dataset, parseCSV: parseCSV, detectDelimiter: detectDelimiter, sample: sample,
              SAMPLES: SAMPLES, ROLES: ROLES, ROLE_LABELS: ROLE_LABELS, mulberry32: mulberry32, gaussian: gaussian };
  root.BS = root.BS || {};
  root.BS.data = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
