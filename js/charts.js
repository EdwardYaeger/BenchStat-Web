/*
 * BenchStat Web — charts.js
 * Builds Plotly.js figures ({data, layout}) from the chart blocks made by analyses.js.
 * Box plots, bar charts and the runner chart switch to a log scale when the largest mean is
 * more than 20 times the smallest, so fast algorithms stay visible next to slow ones.
 */
(function (root) {
  "use strict";
  var S = root.BS && root.BS.stats ? root.BS.stats : (typeof require === "function" ? require("./stats.js") : null);

  var COLORS = ["#5D4E8C", "#3E8E7E", "#C47A3A", "#B0577F", "#4C78A8", "#8A8F3C", "#2F4858", "#A05A4A", "#6FA8C9", "#C9A227"];   // 10, one per built-in sort or search
  var FONT = { family: "'Segoe UI', system-ui, Roboto, Arial, sans-serif", size: 12, color: "#2E2A3A" };
  var LOG_RATIO = 20;

  function base(title, extra) {
    var l = { font: FONT, paper_bgcolor: "#FFFFFF", plot_bgcolor: "#FFFFFF", margin: { l: 64, r: 18, t: 30, b: 52 },
              showlegend: false, hoverlabel: { font: FONT }, title: { text: "" } };
    return Object.assign(l, extra || {});
  }
  function axis(title, extra) {
    return Object.assign({ title: { text: title, standoff: 8 }, gridcolor: "#ECE9F3", zerolinecolor: "#D9D3E8",
                           linecolor: "#B9B1CF", ticks: "outside", tickcolor: "#B9B1CF", automargin: true }, extra || {});
  }
  // Readable log-scale ticks: 1, 2, 5, 10, 20, 50, ... between the smallest and largest value.
  function logTicks(vals) {
    var pos = vals.filter(function (v) { return v > 0 && isFinite(v); });
    if (!pos.length) return {};
    var lo = Math.min.apply(null, pos), hi = Math.max.apply(null, pos), tv = [], tt = [];
    for (var e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)) + 1; e++) {
      [1, 2, 5].forEach(function (m) {
        var v = m * Math.pow(10, e);
        if (v >= lo / 1.6 && v <= hi * 1.6) { tv.push(v); tt.push(Number(v.toPrecision(3)).toLocaleString("en-US", { maximumFractionDigits: 6 })); }
      });
    }
    if (tv.length > 9) {                     // too many: keep the 1s and 5s only
      var keep = tv.map(function (v, i) { return /^(1|5)/.test(String(tt[i]).replace(/[0.,]/g, "")) ? i : -1; }).filter(function (i) { return i >= 0; });
      tv = keep.map(function (i) { return tv[i]; }); tt = keep.map(function (i) { return tt[i]; });
    }
    return { type: "log", tickmode: "array", tickvals: tv, ticktext: tt };
  }
  // The input sizes themselves as ticks when there are few of them
  function sizeTicks(sizes) {
    var u = Array.from(new Set(sizes)).sort(function (a, b) { return a - b; });
    if (u.length > 8) return logTicks(sizes);
    return { type: "log", tickmode: "array", tickvals: u, ticktext: u.map(function (v) { return v.toLocaleString("en-US"); }) };
  }
  function allValues(names, values) { var out = []; names.forEach(function (n) { out = out.concat(values[n]); }); return out; }
  function needsLog(names, values) {
    var means = names.map(function (n) { return S.mean(values[n]); }).filter(function (m) { return m > 0; });
    return means.length > 1 && Math.max.apply(null, means) / Math.min.apply(null, means) > LOG_RATIO;
  }

  // Rice rule: about 2 * n^(1/3) equal-width bins, so small samples get a few wide bars
  function bins(v) {
    var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), k = Math.max(3, Math.ceil(2 * Math.cbrt(v.length)));
    if (!(hi > lo)) return { start: lo - 0.5, end: hi + 0.5, size: 1 };
    var size = (hi - lo) / k;
    return { start: lo - size * 1e-6, end: hi + size * 1e-6, size: size * (1 + 2e-6) };
  }

  function histogram(d) {
    var names = d.names, k = names.length, cols = k > 1 ? 2 : 1, rows = Math.ceil(k / cols), data = [];
    var layout = base("", { grid: { rows: rows, columns: cols, pattern: "independent", xgap: 0.12, ygap: 0.32 },
                            height: Math.max(300, 230 * rows), annotations: [] });
    names.forEach(function (n, i) {
      var ax = i === 0 ? "" : String(i + 1);
      data.push({ type: "histogram", x: d.values[n], name: n, xaxis: "x" + ax, yaxis: "y" + ax,
                  marker: { color: COLORS[i % COLORS.length], line: { color: "#FFFFFF", width: 1 } }, opacity: 0.85, xbins: bins(d.values[n]) });
      layout["xaxis" + ax] = axis("Run time (ms)", { title: { text: "Run time (ms)", font: { size: 11 } } });
      layout["yaxis" + ax] = axis("Runs", { title: { text: i % cols === 0 ? "Runs" : "", font: { size: 11 } } });
      layout.annotations.push({ text: "<b>" + n + "</b>", xref: "x" + ax + " domain", yref: "y" + ax + " domain", x: 0.5, y: 1.13,
                                showarrow: false, font: { size: 12, color: "#2E2A3A" } });
    });
    return { data: data, layout: layout };
  }

  function box(d) {
    var log = needsLog(d.names, d.values);
    var data = d.names.map(function (n, i) {
      return { type: "box", y: d.values[n], name: n, boxpoints: "outliers", marker: { color: COLORS[i % COLORS.length], size: 5 },
               line: { width: 1.5 }, fillcolor: hexA(COLORS[i % COLORS.length], 0.22), boxmean: true };
    });
    return { data: data, layout: base("", { height: 360, yaxis: axis("Run time (ms)" + (log ? ", log scale" : ""), log ? logTicks(allValues(d.names, d.values)) : {}),
                                            xaxis: axis("", { ticks: "" }) }), log: log };
  }

  function bar(d) {
    var log = needsLog(d.names, d.values), stats = d.names.map(function (n) { return S.ciMean(d.values[n], d.confidence || 0.95); });
    var data = [{ type: "bar", x: d.names, y: stats.map(function (s) { return s.mean; }),
                  marker: { color: d.names.map(function (n, i) { return COLORS[i % COLORS.length]; }) },
                  error_y: { type: "data", symmetric: false, array: stats.map(function (s) { return s.high - s.mean; }),
                             arrayminus: stats.map(function (s) { return s.mean - s.low; }), color: "#2E2A3A", thickness: 1.4, width: 6 } }];
    return { data: data, layout: base("", { height: 360, bargap: 0.45,
      yaxis: axis("Mean run time (ms)" + (log ? ", log scale" : ""), log ? logTicks(stats.map(function (s) { return s.low; }).concat(stats.map(function (s) { return s.high; }))) : {}), xaxis: axis("", { ticks: "" }) }), log: log };
  }

  function loglog(d) {
    var data = [];
    d.series.forEach(function (s, i) {
      var c = COLORS[i % COLORS.length];
      data.push({ type: "scatter", mode: "markers", x: s.sizes, y: s.times, name: s.name, legendgroup: s.name,
                  marker: { color: hexA(c, 0.45), size: 5 }, showlegend: false, hovertemplate: s.name + "<br>n = %{x}<br>%{y:.3f} ms<extra></extra>" });
      var lo = Math.min.apply(null, s.sizes), hi = Math.max.apply(null, s.sizes), xs = [], ys = [];
      for (var j = 0; j <= 30; j++) { var x = lo * Math.pow(hi / lo, j / 30); xs.push(x); ys.push(s.fit.a * Math.pow(x, s.fit.k)); }
      data.push({ type: "scatter", mode: "lines", x: xs, y: ys, name: s.name + " (k = " + s.fit.k.toFixed(2) + ")", legendgroup: s.name,
                  line: { color: c, width: 2.2 } });
    });
    var allS = [], allT = [];
    d.series.forEach(function (s) { allS = allS.concat(s.sizes); allT = allT.concat(s.times); });
    return { data: data, layout: base("", { height: 400, showlegend: true, legend: { orientation: "h", y: -0.22, font: { size: 11 } },
      xaxis: axis("Input size n (log scale)", sizeTicks(allS)), yaxis: axis("Run time (ms, log scale)", logTicks(allT)) }) };
  }

  function runner(d) {
    var data = [], means = [], lows = [], highs = [];
    d.series.forEach(function (s, i) {
      var c = COLORS[i % COLORS.length];
      s.points.forEach(function (p) { means.push(p.mean); lows.push(p.low); highs.push(p.high); });
      data.push({ type: "scatter", mode: "lines+markers", name: s.name, x: s.points.map(function (p) { return p.size; }),
                  y: s.points.map(function (p) { return p.mean; }), line: { color: c, width: 2 }, marker: { color: c, size: 7 },
                  error_y: { type: "data", symmetric: false, array: s.points.map(function (p) { return p.high - p.mean; }),
                             arrayminus: s.points.map(function (p) { return p.mean - p.low; }), color: c, thickness: 1.2, width: 4 } });
    });
    var pos = means.filter(function (m) { return m > 0; }), log = pos.length > 1 && Math.max.apply(null, pos) / Math.min.apply(null, pos) > LOG_RATIO;
    return { data: data, layout: base("", { height: 360, showlegend: true, legend: { orientation: "h", y: -0.25, font: { size: 11 } },
      xaxis: axis("Input size n"), yaxis: axis("Mean run time (ms)" + (log ? ", log scale" : ""), log ? logTicks(lows.concat(highs)) : {}) }), log: log };
  }

  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
  }

  function figure(block) {
    var f = { histogram: histogram, box: box, bar: bar, loglog: loglog, runner: runner }[block.chart];
    return f ? f(block.data) : null;
  }

  var api = { figure: figure, COLORS: COLORS, LOG_RATIO: LOG_RATIO, needsLog: needsLog };
  root.BS = root.BS || {};
  root.BS.charts = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
