/*
 * BenchStat Web — worker.js
 * The benchmark code that runs inside a Web Worker, so the page never freezes and Stop can end
 * it at once (worker.terminate()). runner.js starts the worker from this function's source text
 * (a Blob URL), which also works when index.html is opened straight from a folder.
 *
 * Fairness rules (Section 6, FR-05):
 *  - warm-up runs before timing are discarded (they let the JavaScript engine compile the code);
 *  - by default every algorithm gets the same input array in a trial;
 *  - for searching, the target is chosen once per trial, so both searches look for the same value;
 *  - the order of input sizes and algorithms is shuffled in every trial with a seeded generator;
 *  - inputs are copied before the clock starts;
 *  - very fast runs are repeated until one measurement lasts at least minWindowMs, then divided.
 * Browsers cannot pause garbage collection, so a collection can still fall inside a timed run.
 */
(function (root) {
  "use strict";

  function workerMain() {
    // ---------------------------------------------------------------- algorithms
    function bubbleSort(a) {
      var n = a.length, swapped, t;
      for (var i = 0; i < n - 1; i++) {
        swapped = false;
        for (var j = 0; j < n - 1 - i; j++) if (a[j] > a[j + 1]) { t = a[j]; a[j] = a[j + 1]; a[j + 1] = t; swapped = true; }
        if (!swapped) break;
      }
      return a;
    }
    function insertionSort(a) {
      for (var i = 1; i < a.length; i++) {
        var v = a[i], j = i - 1;
        while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
        a[j + 1] = v;
      }
      return a;
    }
    function mergeSort(a) {
      var aux = new Array(a.length);
      (function sort(lo, hi) {
        if (hi - lo < 1) return;
        var mid = (lo + hi) >> 1;
        sort(lo, mid); sort(mid + 1, hi);
        var i = lo, j = mid + 1, k;
        for (k = lo; k <= hi; k++) aux[k] = a[k];
        for (k = lo; k <= hi; k++) {
          if (i > mid) a[k] = aux[j++];
          else if (j > hi) a[k] = aux[i++];
          else if (aux[j] < aux[i]) a[k] = aux[j++];
          else a[k] = aux[i++];
        }
      })(0, a.length - 1);
      return a;
    }
    var pivotRand = rng(0);
    function quickSort(a) {
      (function sort(lo, hi) {
        while (lo < hi) {
          var p = lo + Math.floor(pivotRand() * (hi - lo + 1)), pv = a[p], i = lo, j = hi, t;
          while (i <= j) {
            while (a[i] < pv) i++;
            while (a[j] > pv) j--;
            if (i <= j) { t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
          }
          if (j - lo < hi - i) { sort(lo, j); lo = i; } else { sort(i, hi); hi = j; }
        }
      })(0, a.length - 1);
      return a;
    }
    function linearSearch(a, target) { for (var i = 0; i < a.length; i++) if (a[i] === target) return i; return -1; }
    function binarySearch(a, target) {
      var lo = 0, hi = a.length - 1;
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (a[mid] === target) return mid; if (a[mid] < target) lo = mid + 1; else hi = mid - 1; }
      return -1;
    }
    function selectionSort(a) {
      for (var i = 0; i < a.length - 1; i++) {
        var m = i;
        for (var j = i + 1; j < a.length; j++) if (a[j] < a[m]) m = j;
        if (m !== i) { var t = a[i]; a[i] = a[m]; a[m] = t; }
      }
      return a;
    }
    var CIURA = [1, 4, 10, 23, 57, 132, 301, 701];
    function shellSort(a) {                   // Ciura's gaps, extended by × 2.25
      var n = a.length, gaps = CIURA.slice();
      while (gaps[gaps.length - 1] * 2.25 < n) gaps.push(Math.floor(gaps[gaps.length - 1] * 2.25));
      for (var g = gaps.length - 1; g >= 0; g--) {
        var gap = gaps[g];
        if (gap >= n) continue;
        for (var i = gap; i < n; i++) {
          var v = a[i], j = i;
          while (j >= gap && a[j - gap] > v) { a[j] = a[j - gap]; j -= gap; }
          a[j] = v;
        }
      }
      return a;
    }
    function heapSort(a) {
      var n = a.length, t;
      function sift(i, size) {
        for (;;) {
          var l = 2 * i + 1, r = l + 1, m = i;
          if (l < size && a[l] > a[m]) m = l;
          if (r < size && a[r] > a[m]) m = r;
          if (m === i) return;
          t = a[i]; a[i] = a[m]; a[m] = t; i = m;
        }
      }
      for (var i = (n >> 1) - 1; i >= 0; i--) sift(i, n);
      for (var end = n - 1; end > 0; end--) { t = a[0]; a[0] = a[end]; a[end] = t; sift(0, end); }
      return a;
    }
    function radixSort(a) {                   // LSD, base 256, for non-negative whole numbers below 2^32
      var n = a.length, buf = new Array(n), src = a, dst = buf, count = new Int32Array(256);
      for (var shift = 0; shift < 32; shift += 8) {
        count.fill(0);
        var i;
        for (i = 0; i < n; i++) count[(src[i] >>> shift) & 255]++;
        for (i = 1; i < 256; i++) count[i] += count[i - 1];
        for (i = n - 1; i >= 0; i--) dst[--count[(src[i] >>> shift) & 255]] = src[i];
        var t = src; src = dst; dst = t;
      }
      return a;                               // four passes, so the result is back in a
    }
    function builtinSort(a) { return a.sort(function (x, y) { return x - y; }); }
    function jumpSearch(a, target) {
      var n = a.length, step = Math.floor(Math.sqrt(n)) || 1, prev = 0, next = step;
      while (next < n && a[next - 1] < target) { prev = next; next += step; }
      for (var i = prev; i < Math.min(next, n); i++) if (a[i] === target) return i;
      return -1;
    }
    function interpolationSearch(a, target) {
      var lo = 0, hi = a.length - 1;
      while (lo <= hi && target >= a[lo] && target <= a[hi]) {
        if (a[hi] === a[lo]) return a[lo] === target ? lo : -1;
        var pos = lo + Math.floor((target - a[lo]) * (hi - lo) / (a[hi] - a[lo]));
        if (a[pos] === target) return pos;
        if (a[pos] < target) lo = pos + 1; else hi = pos - 1;
      }
      return -1;
    }
    function exponentialSearch(a, target) {
      var n = a.length;
      if (!n) return -1;
      if (a[0] === target) return 0;
      var b = 1;
      while (b < n && a[b] <= target) b *= 2;
      var lo = b >> 1, hi = Math.min(b, n - 1);
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (a[mid] === target) return mid; if (a[mid] < target) lo = mid + 1; else hi = mid - 1; }
      return -1;
    }
    var ALGS = {
      "Bubble sort": { run: bubbleSort, sorts: true }, "Insertion sort": { run: insertionSort, sorts: true },
      "Selection sort": { run: selectionSort, sorts: true }, "Shell sort": { run: shellSort, sorts: true },
      "Merge sort": { run: mergeSort, sorts: true }, "Quick sort": { run: quickSort, sorts: true },
      "Heap sort": { run: heapSort, sorts: true }, "Radix sort": { run: radixSort, sorts: true },
      "Built-in sort": { run: builtinSort, sorts: true },
      "Linear search": { run: linearSearch, sorts: false }, "Jump search": { run: jumpSearch, sorts: false },
      "Binary search": { run: binarySearch, sorts: false }, "Exponential search": { run: exponentialSearch, sorts: false },
      "Interpolation search": { run: interpolationSearch, sorts: false }
    };
    if (typeof self === "undefined" || !self.postMessage) return ALGS;   // lets the tests reach the algorithms

    // ---------------------------------------------------------------- helpers
    function rng(seed) {                      // Mulberry32
      var a = seed >>> 0;
      return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    function shuffle(arr, rand) {
      for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
      return arr;
    }
    function makeInput(n, type, rand, sorted) {
      var a = new Array(n);
      for (var i = 0; i < n; i++) a[i] = Math.floor(rand() * 1e9);
      if (sorted || type === "sorted") a.sort(function (x, y) { return x - y; });
      else if (type === "reversed") a.sort(function (x, y) { return y - x; });
      return a;
    }
    var sink = 0;                             // results are added here so no call is optimized away
    function timeRun(alg, input, target, minWindow) {
      var copies = 1, t0, t1, i, list;
      if (alg.sorts) {
        // first measurement decides how many repetitions are needed to reach the window
        var one = input.slice(); t0 = performance.now(); alg.run(one); t1 = performance.now(); sink += one[0];
        var single = t1 - t0;
        if (single >= minWindow) return { ms: single, loops: 1 };
        copies = Math.min(Math.ceil(minWindow / Math.max(single, 0.001)) * 2, Math.max(1, Math.floor(4e6 / input.length)), 100000);
        list = []; for (i = 0; i < copies; i++) list.push(input.slice());          // copied before timing
        t0 = performance.now(); for (i = 0; i < copies; i++) alg.run(list[i]); t1 = performance.now();
        sink += list[copies - 1][0];
        return { ms: (t1 - t0) / copies, loops: copies };
      }
      var loops = 1;
      for (;;) {
        t0 = performance.now(); for (i = 0; i < loops; i++) sink += alg.run(input, target); t1 = performance.now();
        if (t1 - t0 >= minWindow || loops >= 1e7) return { ms: (t1 - t0) / loops, loops: loops };
        loops *= Math.max(2, Math.ceil(minWindow / Math.max(t1 - t0, 0.001)));
      }
    }

    self.onmessage = function (ev) {
      var c = ev.data, orderRand = rng(c.seed), dataRand = rng(c.seed ^ 0x9E3779B9), names = c.algorithms.slice();
      var searching = c.task === "searching", total = c.sizes.length * names.length * c.repetitions, done = 0;
      pivotRand = rng(c.seed + 1);
      // warm-up runs (discarded): every algorithm at every size
      c.sizes.forEach(function (n) {
        var input = makeInput(n, c.inputType, dataRand, searching);
        names.forEach(function (name) {
          for (var w = 0; w < c.warmups; w++) {
            var tgt = input[Math.floor(dataRand() * n)];
            if (ALGS[name].sorts) ALGS[name].run(input.slice()); else sink += ALGS[name].run(input, tgt);
          }
        });
        self.postMessage({ type: "status", text: "Warm-up done for n = " + n.toLocaleString("en-US") });
      });
      for (var trial = 1; trial <= c.repetitions; trial++) {
        var sizes = shuffle(c.sizes.slice(), orderRand);
        for (var s = 0; s < sizes.length; s++) {
          var n = sizes[s], shared = c.sameInput ? makeInput(n, c.inputType, dataRand, searching) : null;
          // one target per trial, chosen outside the algorithm loop, so every search looks for the same value
          var target = searching ? (shared ? shared[Math.floor(dataRand() * n)] : null) : null;
          var order = shuffle(names.slice(), orderRand);
          for (var a = 0; a < order.length; a++) {
            var input = shared || makeInput(n, c.inputType, dataRand, searching);
            var tg = searching ? (target !== null ? target : input[Math.floor(dataRand() * n)]) : null;
            var r = timeRun(ALGS[order[a]], input, tg, c.minWindowMs);
            done++;
            self.postMessage({ type: "row", row: { algorithm: order[a], size: n, trial: trial, time: r.ms, loops: r.loops, target: tg },
                               done: done, total: total });
          }
        }
      }
      self.postMessage({ type: "done", sink: sink });
    };
  }

  root.BS = root.BS || {};
  root.BS.workerMain = workerMain;
  if (typeof module === "object" && module.exports) module.exports = { workerMain: workerMain };
})(typeof globalThis !== "undefined" ? globalThis : this);
