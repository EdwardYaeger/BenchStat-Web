/*
 * BenchStat Web — stats.js
 * The 13 statistical formulas of Section 12, plus the probability distributions they need.
 * Pure functions only: no DOM, no UI. Works in the browser (as a plain script that adds
 * BS.stats to the page) and in Node.js (require), so the same code is unit-tested.
 *
 * Distributions: Student's t and F come from jStat (checked against SciPy to at least 6
 * significant digits). The studentized range distribution (Games-Howell) is computed here,
 * because jStat's version agrees with SciPy to only about 4 digits (see Section 18).
 */
(function (root) {
  "use strict";
  var J = root.jStat || (typeof require === "function" ? require("../libs/jstat.min.js") : null);
  if (!J) throw new Error("jStat must be loaded before stats.js");

  // ------------------------------------------------------------------ helpers
  function nums(x) {
    var out = [];
    for (var i = 0; i < x.length; i++) {
      var v = +x[i];
      if (isFinite(v)) out.push(v);
    }
    return out;
  }
  function sum(x) { var s = 0; for (var i = 0; i < x.length; i++) s += x[i]; return s; }
  function sortAsc(x) { return x.slice().sort(function (a, b) { return a - b; }); }
  function roundTo(v, d) { var f = Math.pow(10, d); return Math.round(v * f) / f; }

  // ------------------------------------------------------------------ 12.1 Mean
  function mean(x) { x = nums(x); return x.length ? sum(x) / x.length : NaN; }

  // ------------------------------------------------------------------ 12.2 Median
  function median(x) {
    var s = sortAsc(nums(x)), n = s.length;
    if (!n) return NaN;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }

  // ------------------------------------------------------------------ 12.3 Mode
  // Values are rounded to the chosen number of decimal places first, because timings
  // rarely repeat exactly. Returns {modes: [...], count}; modes is empty when no value repeats.
  function mode(x, decimals) {
    if (decimals === undefined) decimals = 3;
    var counts = {}, best = 0, keys = [];
    nums(x).forEach(function (v) {
      var k = roundTo(v, decimals).toFixed(decimals);
      counts[k] = (counts[k] || 0) + 1;
      if (counts[k] > best) best = counts[k];
    });
    if (best < 2) return { modes: [], count: best };
    for (var k in counts) if (counts[k] === best) keys.push(+k);
    return { modes: sortAsc(keys), count: best };
  }

  // ------------------------------------------------------------------ 12.4 Range
  function range(x) {
    x = nums(x);
    if (!x.length) return NaN;
    return Math.max.apply(null, x) - Math.min.apply(null, x);
  }

  // ------------------------------------------------------------------ 12.5 Variance and SD (n - 1)
  function variance(x) {
    x = nums(x);
    var n = x.length;
    if (n < 2) return NaN;
    var m = sum(x) / n, ss = 0;
    for (var i = 0; i < n; i++) ss += (x[i] - m) * (x[i] - m);
    return ss / (n - 1);
  }
  function sd(x) { return Math.sqrt(variance(x)); }

  // ------------------------------------------------------------------ 12.6 Quartiles, IQR, fences
  // Quartiles use linear interpolation between order statistics (the default in Excel's
  // QUARTILE.INC, NumPy and R type 7): position h = (n - 1) p.
  function quantile(x, p) {
    var s = sortAsc(nums(x)), n = s.length;
    if (!n) return NaN;
    var h = (n - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
    return s[lo] + (h - lo) * (s[hi] - s[lo]);
  }
  function quartiles(x) {
    var q1 = quantile(x, 0.25), q3 = quantile(x, 0.75), iqr = q3 - q1;
    return { q1: q1, q3: q3, iqr: iqr, lowFence: q1 - 1.5 * iqr, highFence: q3 + 1.5 * iqr };
  }
  // Indices (into the given array) of values outside the 1.5 x IQR fences.
  function outliers(x) {
    var q = quartiles(x), out = [];
    for (var i = 0; i < x.length; i++) {
      var v = +x[i];
      if (isFinite(v) && (v < q.lowFence || v > q.highFence)) out.push(i);
    }
    return out;
  }

  // ------------------------------------------------------------------ distributions
  // Two-sided p-value of a t statistic, from the lower tail (more accurate than 1 - cdf).
  function tTwoSided(t, df) { return Math.min(1, 2 * J.studentt.cdf(-Math.abs(t), df)); }
  function tCrit(confidence, df) { return J.studentt.inv(1 - (1 - confidence) / 2, df); }
  // Upper-tail probability of F(d1, d2), via the regularized incomplete beta function.
  function fSf(f, d1, d2) {
    if (!(f > 0)) return 1;
    return J.ibeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
  }

  // erfc(x), accurate in the tails: the Chebyshev expansion used by jStat's erf (from
  // Numerical Recipes, 3rd ed., erfccheb), returned before jStat's final "1 - erf" step,
  // which would lose the tail digits.
  var ERFC_COF = [-1.3026537197817094, 6.4196979235649026e-1, 1.9476473204185836e-2,
    -9.561514786808631e-3, -9.46595344482036e-4, 3.66839497852761e-4, 4.2523324806907e-5,
    -2.0278578112534e-5, -1.624290004647e-6, 1.303655835580e-6, 1.5626441722e-8,
    -8.5238095915e-8, 6.529054439e-9, 5.059343495e-9, -9.91364156e-10, -2.27365122e-10,
    9.6467911e-11, 2.394038e-12, -6.886027e-12, 8.94487e-13, 3.13092e-13, -1.12708e-13,
    3.81e-16, 7.106e-15, -1.523e-15, -9.4e-17, 1.21e-16, -2.8e-17];
  function erfcPos(x) {
    var t = 2 / (2 + x), ty = 4 * t - 2, d = 0, dd = 0, tmp;
    for (var j = ERFC_COF.length - 1; j > 0; j--) { tmp = d; d = ty * d - dd + ERFC_COF[j]; dd = tmp; }
    return t * Math.exp(-x * x + 0.5 * (ERFC_COF[0] + ty * d) - dd);
  }
  function erfc(x) { return x >= 0 ? erfcPos(x) : 2 - erfcPos(-x); }
  var SQRT2 = Math.SQRT2, INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
  function normCdf(z) { return 0.5 * erfc(-z / SQRT2); }
  function normSf(z) { return 0.5 * erfc(z / SQRT2); }
  function normPdf(z) { return INV_SQRT_2PI * Math.exp(-0.5 * z * z); }

  // Gauss-Legendre nodes and weights on [-1, 1] (computed once by Newton's method).
  function gaussLegendre(n) {
    var xs = [], ws = [];
    for (var i = 1; i <= n; i++) {
      var x = Math.cos(Math.PI * (i - 0.25) / (n + 0.5)), dp = 0;
      for (var it = 0; it < 100; it++) {
        var p0 = 1, p1 = x;
        for (var k = 2; k <= n; k++) { var p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
        dp = n * (x * p1 - p0) / (x * x - 1);
        var dx = p1 / dp; x -= dx;
        if (Math.abs(dx) < 1e-16) break;
      }
      xs.push(x); ws.push(2 / ((1 - x * x) * dp * dp));
    }
    return { x: xs, w: ws };
  }

  var GL24 = gaussLegendre(24), GL20 = gaussLegendre(20);

  // Upper tail of the range of k standard normal values, P(range > w), for every w in ws:
  //   1 - W(w) = k * integral of phi(z) [Phi(z)^(k-1) - (Phi(z) - Phi(z - w))^(k-1)] dz.
  // The bracket is written as b * sum_j a^j c^(k-2-j) with a = Phi(z), b = Phi(z - w), c = a - b,
  // so nothing is lost by subtracting two numbers close to 1. One z-grid serves every w.
  var Z_GRIDS = {};
  function zGrid(panels) {            // nodes on [-8.5, -8.5 + 2.5 * panels], cached
    if (Z_GRIDS[panels]) return Z_GRIDS[panels];
    var lo = -8.5, width = 2.5, zs = [], wz = [], j;
    for (var p = 0; p < panels; p++) {
      var mid = lo + (p + 0.5) * width;
      for (j = 0; j < GL20.x.length; j++) { zs.push(mid + width / 2 * GL20.x[j]); wz.push(GL20.w[j] * width / 2); }
    }
    Z_GRIDS[panels] = { zs: zs, wz: wz, A: zs.map(normCdf), Up: zs.map(normSf), Ph: zs.map(normPdf) };
    return Z_GRIDS[panels];
  }
  function rangeSfMany(ws, k) {
    var m = k - 1, wmax = 0, i;
    for (i = 0; i < ws.length; i++) if (ws[i] > wmax) wmax = ws[i];
    var G = zGrid(Math.ceil((Math.max(8.5, wmax / 2 + 9) + 8.5) / 2.5));
    var zs = G.zs, wz = G.wz, A = G.A, Up = G.Up, Ph = G.Ph;
    return ws.map(function (w) {
      if (w <= 0) return 1;
      if (k === 2) return 2 * normSf(w / SQRT2);          // exact for two means
      var total = 0;
      for (var n = 0; n < zs.length; n++) {
        var z = zs[n], a = A[n], b, c, zw = z - w;
        if (zw < -38.5) continue;                       // Phi(z - w) is 0 in double precision
        if (zw > 0) { var ub = normSf(zw); b = 1 - ub; c = ub - Up[n]; }
        else { b = normCdf(zw); c = a - b; }
        if (c < 0) c = 0;
        var s = 0, ap = 1;                              // s = sum_t a^t c^(m-1-t), by Horner
        for (var t = 0; t < m; t++) { s = s * c + ap; ap *= a; }
        total += wz[n] * Ph[n] * b * s;
      }
      return k * total;
    });
  }

  // Studentized range upper tail P(Q > q) for k means and df degrees of freedom (df may be
  // fractional, as in Games-Howell): the integral over s of f(s) P(range > q s), where s is
  // distributed as chi(df)/sqrt(df). It is done in u = ln s: the peak of the integrand is found
  // by golden-section search, the limits where it falls below e^-44 of the peak, and the
  // integral by 24-point Gauss-Legendre panels sized to the width of the peak.
  function srSf(q, k, df) {
    if (!(q > 0)) return 1;
    var lnC = Math.log(2) + (df / 2) * Math.log(df / 2) - J.gammaln(df / 2);
    function logDens(u) { return lnC + df * u - df * Math.exp(2 * u) / 2; }   // includes ds = s du
    function h(u) {
      var r = rangeSfMany([q * Math.exp(u)], k)[0];
      return r > 0 ? logDens(u) + Math.log(r) : -Infinity;
    }
    // golden-section search for the peak of h on [-12, 2]
    var a = -12, b = 2, g = (Math.sqrt(5) - 1) / 2;
    var x1 = b - g * (b - a), x2 = a + g * (b - a), f1 = h(x1), f2 = h(x2);
    while (b - a > 1e-3) {
      if (f1 < f2) { a = x1; x1 = x2; f1 = f2; x2 = a + g * (b - a); f2 = h(x2); }
      else { b = x2; x2 = x1; f2 = f1; x1 = b - g * (b - a); f1 = h(x1); }
    }
    var u0 = (a + b) / 2, h0 = h(u0);
    // width of the peak from the curvature, then step out to the limits
    var e = 1e-3, curv = (h(u0 + e) - 2 * h0 + h(u0 - e)) / (e * e);
    var sigma = curv < 0 ? 1 / Math.sqrt(-curv) : 0.5;
    sigma = Math.min(Math.max(sigma, 1e-3), 2);
    var lo = u0, hi = u0, step = sigma;
    while (h(lo - step) > h0 - 44 && lo > -40) lo -= step;
    lo -= step;
    while (h(hi + step) > h0 - 44 && hi < 6) hi += step;
    hi += step;
    var panels = Math.min(60, Math.max(2, Math.ceil((hi - lo) / (2 * sigma)))), width = (hi - lo) / panels;
    var us = [], wu = [];
    for (var p = 0; p < panels; p++) {
      var mid = lo + (p + 0.5) * width;
      for (var j = 0; j < GL24.x.length; j++) { us.push(mid + width / 2 * GL24.x[j]); wu.push(GL24.w[j] * width / 2); }
    }
    var r = rangeSfMany(us.map(function (u) { return q * Math.exp(u); }), k), total = 0;
    for (var i = 0; i < us.length; i++) total += wu[i] * Math.exp(logDens(us[i])) * r[i];
    return total;
  }
  function srCdf(q, k, df) { return 1 - srSf(q, k, df); }
  // Critical value q with P(Q <= q) = p. jStat's value (good to about 4 digits) is the start,
  // then a few secant steps on log P(Q > q) bring it to full precision.
  function srInv(p, k, df) {
    var target = Math.log(1 - p);
    var q0 = J.tukey.inv(p, k, Math.max(df, 2)), q1 = q0 * 1.001;
    var f0 = Math.log(srSf(q0, k, df)) - target, f1 = Math.log(srSf(q1, k, df)) - target;
    for (var it = 0; it < 30 && Math.abs(f1) > 1e-13; it++) {
      var q2 = q1 - f1 * (q1 - q0) / (f1 - f0);
      q0 = q1; f0 = f1; q1 = q2; f1 = Math.log(srSf(q1, k, df)) - target;
    }
    return q1;
  }

  // ------------------------------------------------------------------ 12.7 CI for the mean
  function ciMean(x, confidence) {
    x = nums(x);
    var n = x.length, m = mean(x), s = sd(x), se = s / Math.sqrt(n), tc = tCrit(confidence, n - 1);
    return { mean: m, se: se, df: n - 1, tCrit: tc, low: m - tc * se, high: m + tc * se };
  }

  // ------------------------------------------------------------------ 12.8 Welch's t-test
  function welchT(a, b, confidence) {
    a = nums(a); b = nums(b);
    var n1 = a.length, n2 = b.length, m1 = mean(a), m2 = mean(b);
    var v1 = variance(a) / n1, v2 = variance(b) / n2, se = Math.sqrt(v1 + v2);
    var t = (m1 - m2) / se;
    var df = (v1 + v2) * (v1 + v2) / (v1 * v1 / (n1 - 1) + v2 * v2 / (n2 - 1));
    var tc = tCrit(confidence, df), diff = m1 - m2;
    return { t: t, df: df, p: tTwoSided(t, df), diff: diff, se: se, low: diff - tc * se, high: diff + tc * se,
             n1: n1, n2: n2, mean1: m1, mean2: m2 };
  }

  // ------------------------------------------------------------------ 12.9 Paired t-test
  function pairedT(a, b, confidence) {
    var d = [];
    for (var i = 0; i < a.length; i++) d.push(a[i] - b[i]);
    var n = d.length, md = mean(d), sdd = sd(d), se = sdd / Math.sqrt(n), t = md / se, df = n - 1;
    var tc = tCrit(confidence, df);
    return { t: t, df: df, p: tTwoSided(t, df), diff: md, sdDiff: sdd, se: se,
             low: md - tc * se, high: md + tc * se, n: n, mean1: mean(a), mean2: mean(b) };
  }

  // ------------------------------------------------------------------ 12.10 Speedup and its CI
  // Speedup of B over A = G_A / G_B (ratio of geometric means), worked out on log run times:
  // the mean log difference gets a paired t-interval (paired runs) or a Welch interval, and the
  // ends are turned back into ratios with exp. A speedup above 1 means B is faster.
  function speedup(a, b, paired, confidence) {
    var la = nums(a).map(Math.log), lb = nums(b).map(Math.log), r;
    r = paired ? pairedT(la, lb, confidence) : welchT(la, lb, confidence);
    return { ratio: Math.exp(r.diff), low: Math.exp(r.low), high: Math.exp(r.high), df: r.df };
  }

  // ------------------------------------------------------------------ 12.11 Welch's ANOVA
  function welchAnova(groups) {
    var k = groups.length, w = [], m = [], n = [], W = 0, i;
    for (i = 0; i < k; i++) {
      var g = nums(groups[i]);
      n.push(g.length); m.push(mean(g)); w.push(g.length / variance(g)); W += w[i];
    }
    var mw = 0;
    for (i = 0; i < k; i++) mw += w[i] * m[i];
    mw /= W;
    var A = 0, lam = 0;
    for (i = 0; i < k; i++) {
      A += w[i] * (m[i] - mw) * (m[i] - mw);
      lam += (1 - w[i] / W) * (1 - w[i] / W) / (n[i] - 1);
    }
    A /= (k - 1);
    var B = 1 + 2 * (k - 2) * lam / (k * k - 1);
    var F = A / B, df1 = k - 1, df2 = (k * k - 1) / (3 * lam);
    return { F: F, df1: df1, df2: df2, p: fSf(F, df1, df2), weightedMean: mw, lambda: lam };
  }

  // ------------------------------------------------------------------ 12.12 Games-Howell
  // For each pair: diff = mean_i - mean_j, SE = sqrt((s_i^2/n_i + s_j^2/n_j) / 2), q = |diff| / SE,
  // Welch-Satterthwaite df, p = P(Q > q) for k means, CI = diff +/- q_crit * SE.
  function gamesHowell(names, groups, confidence) {
    var k = groups.length, st = groups.map(function (g) {
      g = nums(g); return { n: g.length, m: mean(g), v: variance(g) };
    });
    var rows = [];
    for (var i = 0; i < k; i++) for (var j = i + 1; j < k; j++) {
      var vi = st[i].v / st[i].n, vj = st[j].v / st[j].n;
      var se = Math.sqrt((vi + vj) / 2), diff = st[i].m - st[j].m, q = Math.abs(diff) / se;
      var df = (vi + vj) * (vi + vj) / (vi * vi / (st[i].n - 1) + vj * vj / (st[j].n - 1));
      var qc = srInv(confidence, k, df);
      rows.push({ a: names[i], b: names[j], diff: diff, se: se, q: q, df: df, p: Math.min(1, srSf(q, k, df)),
                  low: diff - qc * se, high: diff + qc * se });
    }
    return rows;
  }

  // ------------------------------------------------------------------ 12.13 Log-log regression
  // ln T = ln a + k ln n, fitted by least squares to every timed run (df = N - 2).
  function logLog(sizes, times, confidence) {
    var x = [], y = [], i;
    for (i = 0; i < sizes.length; i++) {
      if (sizes[i] > 0 && times[i] > 0) { x.push(Math.log(sizes[i])); y.push(Math.log(times[i])); }
    }
    var N = x.length, mx = mean(x), my = mean(y), sxx = 0, sxy = 0, syy = 0;
    for (i = 0; i < N; i++) {
      sxx += (x[i] - mx) * (x[i] - mx); sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) * (y[i] - my);
    }
    var k = sxy / sxx, lnA = my - k * mx, sse = 0;
    for (i = 0; i < N; i++) { var r = y[i] - (lnA + k * x[i]); sse += r * r; }
    var df = N - 2, se = Math.sqrt(sse / df / sxx), tc = tCrit(confidence, df);
    return { k: k, lnA: lnA, a: Math.exp(lnA), se: se, low: k - tc * se, high: k + tc * se,
             r2: 1 - sse / syy, df: df, N: N, sizes: new Set(sizes).size };
  }

  var api = {
    nums: nums, mean: mean, median: median, mode: mode, range: range, variance: variance, sd: sd,
    quantile: quantile, quartiles: quartiles, outliers: outliers, ciMean: ciMean,
    welchT: welchT, pairedT: pairedT, speedup: speedup, welchAnova: welchAnova,
    gamesHowell: gamesHowell, logLog: logLog,
    tTwoSided: tTwoSided, tCrit: tCrit, fSf: fSf, erfc: erfc, normCdf: normCdf,
    srSf: srSf, srCdf: srCdf, srInv: srInv, roundTo: roundTo
  };
  root.BS = root.BS || {};
  root.BS.stats = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
